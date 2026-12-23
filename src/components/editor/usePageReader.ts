import { useEditor } from "@tiptap/react";
import { usePagesData } from "../../context/PagesContext";
import { useTheme } from "../../context/ThemeContext";
import { isFileAsset, withDisplaySrcs } from "../../lib/assetPaths";
import { clipboardText } from "./clipboard";
import { useEditorExtensions } from "./extensions";

const nothing = () => undefined;

interface PageText {
  pageId: string;
  markdown: string;
  label: string;
  className: string;
}

export function usePageReader({
  pageId,
  markdown,
  label,
  className,
}: PageText) {
  const { workspace } = usePagesData();
  const { textDirection } = useTheme();
  const location = workspace ? { workspace, pageId } : null;

  const extensions = useEditorExtensions({
    slash: {
      onBlockMath: nothing,
      onInlineMath: nothing,
      onFile: nothing,
      onImage: nothing,
      onSubPage: nothing,
    },
    pages: () => [],
    hrefTo: () => null,
    onNewPage: nothing,
    onEditMath: nothing,
    isLoading: () => false,
    isFileAsset: (href) => !!location && isFileAsset(href, location),
  });
  return useEditor({
    editable: false,
    textDirection,
    extensions,
    editorProps: {
      attributes: {
        role: "document",
        "aria-label": label,
        class: `prose prose-lg dark:prose-invert max-w-3xl mx-auto focus:outline-none ${className}`,
      },
      clipboardTextSerializer: clipboardText,
    },
    onCreate: ({ editor: created }) => {
      const manager = created.storage.markdown?.manager;
      created.commands.setContent(
        manager ? withDisplaySrcs(manager.parse(markdown), location) : markdown,
      );
    },
    immediatelyRender: false,
  });
}
