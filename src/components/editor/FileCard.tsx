import { memo, useEffect, useState } from "react";
import { Node, type JSONContent } from "@tiptap/core";
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { toast } from "sonner";
import { PaperclipIcon } from "../icons";
import { TruncateMiddle } from "../ui";
import { assetFilePath } from "../../lib/assetPaths";
import { getAssetSize, openAsset } from "../../services/assets";

// Sizes by absolute path. Asset names are never reused, so a size stays right.
const sizes = new Map<string, Promise<number | null>>();

function assetSize(path: string): Promise<number | null> {
  let size = sizes.get(path);
  if (!size) {
    size = getAssetSize(path).catch(() => null);
    sizes.set(path, size);
  }
  return size;
}

// Kept in view when the name is truncated: names often differ only there,
// as in "report-v11.pdf" and "report-v12.pdf"
const NAME_END = 12;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const FileCardView = memo(function FileCardView({ node }: ReactNodeViewProps) {
  const href: unknown = node.attrs.href;
  const name: unknown = node.attrs.name;
  const label = typeof name === "string" ? name : "";
  const path = typeof href === "string" ? assetFilePath(href) : null;
  const [bytes, setBytes] = useState<number | null>(null);

  useEffect(() => {
    if (!path) return undefined;
    let current = true;
    void assetSize(path).then((size) => {
      if (current) setBytes(size);
    });
    return () => {
      current = false;
    };
  }, [path]);

  const open = () => {
    if (!path) return;
    openAsset(path).catch((error: unknown) => {
      console.error("Failed to open file:", error);
      // The backend says why, such as refusing to run an executable
      toast.error(
        typeof error === "string"
          ? error
          : "Could not open the file. Try again.",
      );
    });
  };

  const size = bytes === null ? null : formatSize(bytes);

  return (
    <NodeViewWrapper data-file-card="" className="file-card">
      <button
        type="button"
        contentEditable={false}
        onClick={open}
        title={label}
        // The name is split in two below, which a screen reader would read
        // as two words
        aria-label={size ? `${label} ${size}` : label}
      >
        <PaperclipIcon className="w-5 h-5 stroke-[1.6] text-text-muted shrink-0" />
        <TruncateMiddle
          text={label}
          tail={label.slice(-NAME_END)}
          className="file-card-name"
        />
        {size && (
          <span className="file-card-size shrink-0 whitespace-nowrap">
            {size}
          </span>
        )}
      </button>
    </NodeViewWrapper>
  );
});

/**
 * A file in `assets/`, stored as a paragraph holding only a link to it.
 * `href` is the display URL; assetPaths maps it to and from the stored path.
 * Cards come only from such links (assetPaths checks they point into
 * `assets/`), never from HTML, whose `data-href` could open any file.
 */
export const FileCard = Node.create({
  name: "fileCard",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      href: { default: null, rendered: false },
      name: { default: "", rendered: false },
    };
  },

  renderHTML({ node }) {
    return [
      "div",
      {
        "data-file-card": "",
        "data-href": node.attrs.href,
        "data-name": node.attrs.name,
      },
      node.attrs.name,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FileCardView);
  },

  renderMarkdown(node: JSONContent, h) {
    const { href, name } = node.attrs ?? {};
    return h.renderChildren([
      { type: "text", text: name, marks: [{ type: "link", attrs: { href } }] },
    ]);
  },
});
