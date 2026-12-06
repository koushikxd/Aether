import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { toast } from "sonner";
import { Editor } from "../editor/Editor";
import type { PreviewModeData } from "../editor/pageSource";
import * as filesService from "../../services/files";
import { errorMessage } from "../../lib/errors";
import type { AppAction } from "../actions/actions";
import { editorActions } from "../actions/useAppActions";
import { useShortcutKeys } from "../actions/useShortcutKeys";
import { FolderPlusIcon, SpinnerIcon } from "../icons";
import { IconButton, Tooltip } from "../ui";

interface PreviewAppProps {
  filePath: string;
}

export function PreviewApp({ filePath }: PreviewAppProps) {
  const [content, setContent] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [modified, setModified] = useState(0);
  const [hasExternalChanges, setHasExternalChanges] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [focusMode, setFocusMode] = useState(false);
  const onDiskRef = useRef<string | null>(null);

  useEffect(() => {
    filesService
      .readFileDirect(filePath)
      .then((result) => {
        onDiskRef.current = result.content;
        setContent(result.content);
        setTitle(result.title);
        setModified(result.modified);
      })
      .catch((error) => {
        toast.error(
          errorMessage(
            error,
            "Could not open the file. Check that it still exists.",
          ),
        );
      });
  }, [filePath]);

  useEffect(() => {
    const handleFocus = async () => {
      try {
        const result = await filesService.readFileDirect(filePath);
        if (
          onDiskRef.current !== null &&
          result.content !== onDiskRef.current
        ) {
          setHasExternalChanges(true);
        }
      } catch (error) {
        toast.error(
          errorMessage(
            error,
            "Could not read the file. Check that it still exists.",
          ),
          { id: "preview-read" },
        );
      }
    };

    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [filePath]);

  const save = useCallback(
    async (newContent: string) => {
      try {
        const result = await filesService.saveFileDirect(filePath, newContent);
        onDiskRef.current = result.content;
        setModified(result.modified);
        setTitle(result.title);
        setHasExternalChanges(false);
      } catch (error) {
        toast.error(errorMessage(error, "Could not save the file. Try again."));
      }
    },
    [filePath],
  );

  const reload = useCallback(async () => {
    try {
      const result = await filesService.readFileDirect(filePath);
      onDiskRef.current = result.content;
      setContent(result.content);
      setTitle(result.title);
      setModified(result.modified);
      setHasExternalChanges(false);
      setReloadVersion((v) => v + 1);
    } catch (error) {
      toast.error(errorMessage(error, "Could not reload the file. Try again."));
    }
  }, [filePath]);

  const hasPage = content !== null;
  const actions = useMemo(
    (): Record<string, AppAction> => ({
      closeTab: {
        shortcut: "closeTab",
        run: () => {
          getCurrentWindow()
            .close()
            .catch((error: unknown) =>
              toast.error(
                errorMessage(
                  error,
                  "Could not close the window. Close it from its title bar.",
                ),
              ),
            );
        },
      },
      focusMode: {
        shortcut: "focusMode",
        run: () => setFocusMode((on) => !on),
      },
      exitFocusMode: {
        shortcut: "exitFocusMode",
        takesKey: () => focusMode,
        run: () => setFocusMode(false),
      },
      ...editorActions(hasPage),
      windowPrint: { shortcut: "windowPrint", run: () => undefined },
      reloadPage: { shortcut: "reloadPage", run: () => void reload() },
      tab: {
        shortcut: "tab",
        takesKey: (at) => at.inEditor,
        run: () => undefined,
      },
    }),
    [focusMode, hasPage, reload],
  );
  useShortcutKeys(actions, { inSettings: false });

  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  const handleAddToWorkspace = useCallback(async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      await filesService.importFileToWorkspace(filePath);
      await getCurrentWindow().close();
    } catch (error) {
      toast.error(
        errorMessage(
          error,
          "Could not add the file to the workspace. Try again.",
        ),
      );
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [filePath]);

  const previewData: PreviewModeData = {
    content,
    title,
    filePath,
    modified,
    hasExternalChanges,
    reloadVersion,
    save,
    reload,
  };

  return (
    <div className="h-full min-h-0 flex flex-col bg-bg text-text">
      <Editor
        focusMode={focusMode}
        previewMode={previewData}
        headerEnd={
          <Tooltip content="Add to workspace">
            <IconButton
              onClick={handleAddToWorkspace}
              aria-label="Add to workspace"
              disabled={isSaving}
            >
              {isSaving ? (
                <SpinnerIcon className="w-4.25 h-4.25 animate-spin" />
              ) : (
                <FolderPlusIcon className="w-4.25 h-4.25 stroke-[1.6]" />
              )}
            </IconButton>
          </Tooltip>
        }
      />
    </div>
  );
}
