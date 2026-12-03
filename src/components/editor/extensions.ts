import { useState } from "react";
import type { Extensions } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Link } from "@tiptap/extension-link";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import { TableKit } from "@tiptap/extension-table";
import { Markdown } from "@tiptap/markdown";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Color } from "@tiptap/extension-text-style";
import { lowlight } from "./lowlight";
import { CodeBlockView } from "./CodeBlockView";
import { Title } from "./Title";
import { Frontmatter } from "./Frontmatter";
import { SlashCommand, type SlashCommandOptions } from "./SlashCommand";
import { BlockShortcuts } from "./blocks";
import { Callout } from "./Callout";
import { Toggle, ToggleContent, ToggleSummary } from "./Toggle";
import { FileCard } from "./FileCard";
import { ResizableImage } from "./ResizableImage";
import { ColorTextStyle, MarkHighlight } from "./marks";
import { Wikilink } from "./Wikilink";
import {
  WikilinkSuggestion,
  type WikilinkSuggestionOptions,
} from "./WikilinkSuggestion";
import {
  AetherBlockMath,
  AetherInlineMath,
  EscapedDollar,
} from "./MathExtensions";
import { SearchHighlight } from "./findReplace";
import { MarkdownLinkInputRule, PageLinkBlocks } from "./links";

// Standard number-field shortcuts for KaTeX, in inline and block math
const katexMacros: Record<string, string> = {
  "\\R": "\\mathbb{R}",
  "\\N": "\\mathbb{N}",
  "\\Z": "\\mathbb{Z}",
  "\\Q": "\\mathbb{Q}",
  "\\C": "\\mathbb{C}",
};

function codeBlock(isLoading: () => boolean) {
  return CodeBlockLowlight.extend({
    addNodeView() {
      return ReactNodeViewRenderer(CodeBlockView, {
        // ProseMirror reuses node views across setContent. Refusing reuse
        // while a page loads makes Preview/Edit start from the new content.
        update: ({ oldNode, newNode, updateProps }) => {
          if (isLoading()) return false;
          if (oldNode !== newNode) updateProps();
          return true;
        },
      });
    },
    // The default fence is always ```, which a ``` line in the code ends
    renderMarkdown(node, h) {
      const language: unknown = node.attrs?.language;
      const code = node.content ? h.renderChildren(node.content) : "";
      const longest = (code.match(/`+/g) ?? []).reduce(
        (max, run) => Math.max(max, run.length),
        0,
      );
      const fence = "`".repeat(Math.max(3, longest + 1));
      const info = typeof language === "string" ? language : "";
      return `${fence}${info}\n${code}\n${fence}`;
    },
  }).configure({
    lowlight,
    defaultLanguage: null,
  });
}

export interface EditorExtensionOptions {
  slash: SlashCommandOptions;
  pages: WikilinkSuggestionOptions["pages"];
  /** A click on a math node, at `pos`. */
  onEditMath: (pos: number) => void;
  /** True while the editor swaps in a page's content. */
  isLoading: () => boolean;
}

/**
 * Every extension of the page editor, made on the first render. They read
 * `options` only then, so its callbacks must find what they need through refs.
 */
export function useEditorExtensions(options: EditorExtensionOptions) {
  const [extensions] = useState(() => editorExtensions(options));
  return extensions;
}

function editorExtensions({
  slash,
  pages,
  onEditMath,
  isLoading,
}: EditorExtensionOptions): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      codeBlock: false,
      // Link is configured below; StarterKit's own copy opens every clicked
      // link with window.open, including links to pages.
      link: false,
    }),
    codeBlock(isLoading),
    Title,
    Placeholder.configure({ placeholder: "Start writing..." }),
    Link.configure({
      openOnClick: false,
      HTMLAttributes: { class: "underline cursor-pointer" },
    }),
    MarkdownLinkInputRule,
    PageLinkBlocks,
    ResizableImage,
    FileCard,
    Callout,
    Toggle,
    ToggleSummary,
    ToggleContent,
    MarkHighlight,
    ColorTextStyle,
    Color,
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({
      table: { resizable: false, HTMLAttributes: { class: "not-prose" } },
    }),
    Frontmatter,
    Markdown.configure({}),
    SearchHighlight,
    SlashCommand.configure(slash),
    BlockShortcuts,
    Wikilink,
    WikilinkSuggestion.configure({ pages }),
    AetherBlockMath.configure({
      katexOptions: {
        throwOnError: false,
        displayMode: true,
        macros: katexMacros,
      },
      onClick: (_node, pos) => onEditMath(pos),
    }),
    AetherInlineMath.configure({
      katexOptions: { throwOnError: false, macros: katexMacros },
      onClick: (_node, pos) => onEditMath(pos),
    }),
    EscapedDollar,
  ];
}
