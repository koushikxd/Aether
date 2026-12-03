import { useState } from "react";
import type { Extensions, JSONContent } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Link } from "@tiptap/extension-link";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import {
  renderTableToMarkdown,
  Table,
  TableKit,
} from "@tiptap/extension-table";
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
import { escapeMarkdownText, isAutolink } from "./markdown";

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

type TextEncoder = (
  text: string,
  node: JSONContent,
  parent?: JSONContent,
) => string;

function hasTextEncoder(
  value: unknown,
): value is { encodeTextForMarkdown: TextEncoder } {
  return (
    typeof value === "object" &&
    value !== null &&
    "encodeTextForMarkdown" in value &&
    typeof value.encodeTextForMarkdown === "function"
  );
}

const AetherMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event);
    // TipTap escapes every _ * [ ] ~ and &, which rewrites hand-written
    // snake_case, Q&A and bare URLs on every save. It has no option for
    // this, so swap in a writer that escapes only what would read as markup.
    const manager: unknown = this.storage.manager;
    if (!hasTextEncoder(manager)) return;
    const encode = manager.encodeTextForMarkdown.bind(manager);
    manager.encodeTextForMarkdown = (text, node, parent) => {
      // TipTap's writer returns code as it is; ours must too
      if (encode(text, node, parent) === text) return text;
      const bareUrl = node.marks?.some((mark) => {
        const href: unknown = mark.attrs?.href;
        return (
          mark.type === "link" &&
          typeof href === "string" &&
          isAutolink(text, href)
        );
      });
      return bareUrl ? text : escapeMarkdownText(text);
    };
  },
});

// A URL written bare reads back as a link, so it saves bare, not as [url](url)
const AetherLink = Link.extend({
  renderMarkdown(node, h, ctx) {
    const href: unknown = node.attrs?.href;
    const text: unknown = ctx.meta?.markText;
    if (
      typeof href === "string" &&
      typeof text === "string" &&
      isAutolink(text, href)
    ) {
      return h.renderChildren(node);
    }
    return this.parent?.(node, h, ctx) ?? "";
  },
});

// TipTap's table writer adds a blank line above and below the table
const AetherTable = Table.extend({
  renderMarkdown(node, h) {
    return renderTableToMarkdown(node, h).replace(/^\n|\n$/g, "");
  },
});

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
    AetherLink.configure({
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
    AetherTable.configure({
      resizable: false,
      HTMLAttributes: { class: "not-prose" },
    }),
    TableKit.configure({ table: false }),
    Frontmatter,
    AetherMarkdown,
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
