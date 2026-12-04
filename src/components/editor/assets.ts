import { useCallback, useEffect, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { errorMessage } from "../../lib/errors";
import { assetUrl, IMAGE_EXTENSIONS, isImagePath } from "../../lib/assetPaths";
import {
  copyFileToAssets,
  copyImageToAssets,
  saveClipboardImage,
} from "../../services/assets";

export function useAssets(
  editorRef: RefObject<Editor | null>,
  workspace: () => Promise<string | null>,
) {
  const displayUrl = useCallback(
    async (path: string) => {
      const root = await workspace();
      if (!root) throw new Error("Open a workspace first.");
      return assetUrl(root, path);
    },
    [workspace],
  );

  const insertImage = useCallback(
    async (path: string) => {
      const src = await displayUrl(path);
      editorRef.current?.chain().focus().setImage({ src }).run();
    },
    [editorRef, displayUrl],
  );

  const insertFiles = useCallback(
    async (sourcePaths: string[]) => {
      for (const sourcePath of sourcePaths) {
        const image = isImagePath(sourcePath);
        try {
          const path = await (image ? copyImageToAssets : copyFileToAssets)(
            sourcePath,
          );
          const src = await displayUrl(path);
          const editor = editorRef.current;
          editor
            ?.chain()
            .focus()
            .insertContentAt(
              editor.state.selection.to,
              image
                ? { type: "image", attrs: { src } }
                : {
                    type: "fileCard",
                    attrs: { href: src, name: path.split("/").pop() },
                  },
            )
            .run();
        } catch (error) {
          toast.error(
            errorMessage(
              error,
              image
                ? "Could not add the image. Try again."
                : "Could not attach the file. Try again.",
            ),
          );
        }
      }
    },
    [editorRef, displayUrl],
  );

  const pasteImage = useCallback(
    (blob: Blob) => {
      const reader = new FileReader();
      reader.addEventListener("load", async () => {
        if (typeof reader.result !== "string") return;
        const base64Data = reader.result.split(",")[1];
        try {
          const path = await saveClipboardImage(base64Data);
          await insertImage(path);
        } catch (error) {
          toast.error(
            errorMessage(error, "Could not paste the image. Try again."),
          );
        }
      });
      reader.addEventListener("error", () => {
        toast.error(
          errorMessage(
            reader.error,
            "Could not read the pasted image. Copy it again, then paste.",
          ),
        );
      });
      reader.readAsDataURL(blob);
    },
    [insertImage],
  );

  const pickImage = useCallback(async () => {
    const selected = await openDialog({
      multiple: false,
      filters: [{ name: "Images", extensions: IMAGE_EXTENSIONS }],
    });
    if (!selected) return;
    try {
      const path = await copyImageToAssets(selected);
      await insertImage(path);
    } catch (error) {
      toast.error(errorMessage(error, "Could not add the image. Try again."));
    }
  }, [insertImage]);

  const pickFile = useCallback(async () => {
    const selected = await openDialog({ multiple: false });
    if (selected) await insertFiles([selected]);
  }, [insertFiles]);

  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      const editor = editorRef.current;
      if (payload.type !== "drop" || !editor) return;
      const files = payload.paths.filter(
        (path) => !/\.(?:md|markdown)$/i.test(path),
      );
      const { x, y } = payload.position.toLogical(window.devicePixelRatio);
      const pos = editor.view.posAtCoords({ left: x, top: y })?.pos;
      if (files.length === 0 || pos === undefined) return;
      editor.commands.setTextSelection(pos);
      void insertFiles(files);
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [editorRef, insertFiles]);

  return { pasteImage, pickImage, pickFile };
}
