import { useState } from "react";
import type { Extensions, JSONContent } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extension-placeholder";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { Link } from "@tiptap/extension-link";
import { OrderedList } from "@tiptap/extension-ordered-list";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import {
  renderTableToMarkdown,
  Table,
  TableKit,
} from "@tiptap/extension-table";
import { Markdown, type MarkdownManager } from "@tiptap/markdown";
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
  PageLinkSuggestion,
  type PageLinkSuggestionOptions,
} from "./PageLinkSuggestion";
import {
  AetherBlockMath,
  AetherInlineMath,
  EscapedDollar,
  KATEX_MACROS,
} from "./MathExtensions";
import { SearchHighlight } from "./findReplace";
import { MarkdownLinkInputRule, PageLinkBlocks } from "./links";
import { escapeMarkdownText, isAutolink } from "./markdown";

function codeBlock(isLoading: () => boolean) {
  return CodeBlockLowlight.extend({
    addNodeView() {
      return ReactNodeViewRenderer(CodeBlockView, {
        update: ({ oldNode, newNode, updateProps }) => {
          if (isLoading()) return false;
          if (oldNode !== newNode) updateProps();
          return true;
        },
      });
    },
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

const EMPTY_FIRST_ITEM = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))([ \t]+)(?=\n|$)/;

function readEmptyFirstItems({ instance }: MarkdownManager) {
  instance.use({
    tokenizer: {
      list(src) {
        const [line, marker, spaces] = EMPTY_FIRST_ITEM.exec(src) ?? [];
        if (!line || !marker || !spaces) return false;
        const token = instance.Tokenizer.prototype.list.call(
          this,
          marker + src.slice(line.length),
        );
        if (token) token.raw = src.slice(0, token.raw.length + spaces.length);
        return token;
      },
    },
  });
}

const AetherMarkdown = Markdown.extend({
  onBeforeCreate(event) {
    this.parent?.(event);
    readEmptyFirstItems(this.storage.manager);
    const manager: unknown = this.storage.manager;
    if (!hasTextEncoder(manager)) return;
    const encode = manager.encodeTextForMarkdown.bind(manager);
    manager.encodeTextForMarkdown = (text, node, parent) => {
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

const Divider = HorizontalRule.extend({
  renderMarkdown(_node, _h, ctx) {
    const inList =
      ctx.parentType === "listItem" || ctx.parentType === "taskItem";
    return inList ? "***" : "---";
  },
});

const NUMBER_MARKER = /^\d{1,9}[.)](?: {1,4}(?=\S)|[ \t]*$)/;
const NUMBERED_HASH = /^\d{1,9}[.)] +#{1,6}\s/;

function isIndentedToItsNumbers(src: string): boolean {
  let width = 0;
  let blankLines = 0;
  for (const line of src.split("\n")) {
    if (!line.trim()) {
      blankLines += 1;
      continue;
    }
    const marker = NUMBER_MARKER.exec(line)?.[0];
    if (marker !== undefined) {
      if (blankLines > 1 || NUMBERED_HASH.test(line)) return false;
      width = marker === line ? marker.trimEnd().length + 1 : marker.length;
    } else if (width === 0) {
      return false;
    } else if (!line.startsWith(" ".repeat(width))) {
      if (/^\s/.test(line)) return false;
      if (blankLines > 0) return true;
    }
    blankLines = 0;
  }
  return width > 0;
}

const numberedListTokenizer = OrderedList.config.markdownTokenizer;

const NumberedList = OrderedList.extend({
  markdownTokenizer: numberedListTokenizer && {
    ...numberedListTokenizer,
    tokenize: (src, tokens, lexer) =>
      isIndentedToItsNumbers(src)
        ? undefined
        : numberedListTokenizer.tokenize(src, tokens, lexer),
  },
  parseMarkdown(token, h) {
    const list = this.parent?.(token, h) ?? [];
    if (Array.isArray(list)) return list;
    return { ...list, content: h.parseChildren(token.items ?? []) };
  },
});

const toDoListTokenizer = TaskList.config.markdownTokenizer;

const ToDoList = TaskList.extend({
  markdownTokenizer: toDoListTokenizer && {
    ...toDoListTokenizer,
    tokenize: (src, tokens, lexer) =>
      toDoListTokenizer.tokenize(src, tokens, {
        ...lexer,
        isParagraphContinuation: (line) =>
          !line.startsWith("|") &&
          lexer.isParagraphContinuation?.(line) === true,
      }),
  },
});

const AetherTable = Table.extend({
  renderMarkdown(node, h) {
    return renderTableToMarkdown(node, h).replace(/^\n|\n$/g, "");
  },
});

export interface EditorExtensionOptions {
  slash: SlashCommandOptions;
  pages: PageLinkSuggestionOptions["pages"];
  hrefTo: PageLinkSuggestionOptions["hrefTo"];
  onNewPage: PageLinkSuggestionOptions["onNewPage"];
  onEditMath: (pos: number) => void;
  isLoading: () => boolean;
  isFileAsset: (href: string) => boolean;
}

export function useEditorExtensions(options: EditorExtensionOptions) {
  const [extensions] = useState(() => editorExtensions(options));
  return extensions;
}

function editorExtensions({
  slash,
  pages,
  hrefTo,
  onNewPage,
  onEditMath,
  isLoading,
  isFileAsset,
}: EditorExtensionOptions): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      codeBlock: false,
      horizontalRule: false,
      link: false,
      orderedList: false,
    }),
    Divider,
    NumberedList,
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
    FileCard.configure({ isFileAsset }),
    Callout,
    Toggle,
    ToggleSummary,
    ToggleContent,
    MarkHighlight,
    ColorTextStyle,
    Color,
    ToDoList,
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
    PageLinkSuggestion.configure({ pages, hrefTo, onNewPage }),
    AetherBlockMath.configure({
      katexOptions: {
        throwOnError: false,
        displayMode: true,
        macros: KATEX_MACROS,
      },
      onClick: (_node, pos) => onEditMath(pos),
    }),
    AetherInlineMath.configure({
      katexOptions: { throwOnError: false, macros: KATEX_MACROS },
      onClick: (_node, pos) => onEditMath(pos),
    }),
    EscapedDollar,
  ];
}
