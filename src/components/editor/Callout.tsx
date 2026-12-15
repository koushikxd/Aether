import { memo } from "react";
import { Node, type JSONContent } from "@tiptap/core";
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from "@tiptap/react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

const DEFAULT_ICON = "💡";
const ICONS = [
  "💡",
  "⚠️",
  "❗",
  "❓",
  "ℹ️",
  "✅",
  "❌",
  "📌",
  "📝",
  "🔥",
  "⭐",
  "🚀",
  "💬",
  "📎",
  "🔒",
  "🎯",
  "🧪",
  "🐛",
  "📅",
  "❤️",
];

const HEADER =
  /^ {0,3}> ?\[!([^\]\s]+)\]([+-]?)(?:[ \t]+([^\n]*?))?[ \t]*(?:\n|$)/;
const QUOTED = /^ {0,3}> ?/;
const ICON_TITLE =
  /^(\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?: (\S.*))?$/u;

const CalloutView = memo(function CalloutView({
  node,
  updateAttributes,
  editor,
}: ReactNodeViewProps) {
  const icon: unknown = node.attrs.icon;
  const title: unknown = node.attrs.title;
  return (
    <NodeViewWrapper data-callout="" className="callout">
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          contentEditable={false}
          disabled={!editor.isEditable}
          aria-label="Change icon"
          className="callout-icon"
        >
          {typeof icon === "string" && icon ? icon : DEFAULT_ICON}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          className="grid grid-cols-5 gap-0.5 p-1 bg-bg border border-border rounded-md shadow-lg z-50"
          align="start"
          sideOffset={4}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          {ICONS.map((emoji) => (
            <DropdownMenu.Item
              key={emoji}
              className="w-8 h-8 flex items-center justify-center text-lg rounded cursor-pointer outline-none hover:bg-bg-muted focus:bg-bg-muted"
              onSelect={() => updateAttributes({ icon: emoji })}
            >
              {emoji}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <div className="flex-1 min-w-0">
        {typeof title === "string" && title && (
          <div contentEditable={false} className="font-semibold leading-[1.75]">
            {title}
          </div>
        )}
        <NodeViewContent className="callout-body" />
      </div>
    </NodeViewWrapper>
  );
});

const dataAttribute = (name: string, fallback: string) => ({
  default: fallback,
  rendered: false,
  parseHTML: (element: HTMLElement) => element.getAttribute(`data-${name}`),
});

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      kind: dataAttribute("kind", "note"),
      fold: dataAttribute("fold", ""),
      icon: dataAttribute("icon", DEFAULT_ICON),
      title: dataAttribute("title", ""),
    };
  },

  parseHTML() {
    return [
      {
        tag: "div[data-callout]",
        contentElement: (element) =>
          element.querySelector<HTMLElement>(
            ":scope > div[data-callout-body]",
          ) ?? element,
      },
    ];
  },

  renderHTML({ node }) {
    const { kind, fold, icon, title } = node.attrs;
    const attrs = {
      "data-callout": "",
      "data-kind": kind,
      "data-fold": fold,
      "data-icon": icon,
      "data-title": title,
    };
    return title
      ? [
          "div",
          attrs,
          ["p", ["strong", title]],
          ["div", { "data-callout-body": "" }, 0],
        ]
      : ["div", attrs, 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },

  markdownTokenizer: {
    name: "callout",
    level: "block",
    start: (src) => src.search(/^ {0,3}> ?\[!/m),
    tokenize(src, _tokens, lexer) {
      const header = HEADER.exec(src);
      if (!header) return undefined;
      const [, kind, fold, title] = header;
      let body = "";
      let end = header[0].length;
      while (end < src.length) {
        const next = src.indexOf("\n", end);
        const line = src.slice(end, next === -1 ? src.length : next + 1);
        if (QUOTED.test(line)) {
          body += line.replace(QUOTED, "");
        } else {
          const blocks = body ? lexer.blockTokens(body) : [];
          const inParagraph =
            !body || blocks[blocks.length - 1]?.type === "paragraph";
          if (
            !line.trim() ||
            !inParagraph ||
            !lexer.isParagraphContinuation?.(line.trimEnd())
          ) {
            break;
          }
          body += line;
        }
        end += line.length;
      }
      return {
        type: "callout",
        raw: src.slice(0, end),
        kind,
        fold,
        title: title ?? "",
        tokens: lexer.blockTokens(body),
      };
    },
  },

  parseMarkdown(token, h) {
    const content = h.parseChildren(token.tokens ?? []);
    const title: unknown = token.title;
    const [, icon = "", text = ""] =
      typeof title === "string"
        ? (ICON_TITLE.exec(title) ?? ["", "", title])
        : [];
    return h.createNode(
      "callout",
      { kind: token.kind, fold: token.fold, icon, title: text },
      content.length ? content : [{ type: "paragraph" }],
    );
  },

  renderMarkdown(node: JSONContent, h) {
    const { kind, fold, icon, title } = node.attrs ?? {};
    const heading = [icon, title].filter(Boolean).join(" ");
    const header = `> [!${kind}]${fold}${heading ? ` ${heading}` : ""}`;
    const body = h.renderChildren(node.content ?? [], "\n\n");
    if (!body) return header;
    const lines = body.split("\n").map((line) => (line ? `> ${line}` : ">"));
    return [header, ...lines].join("\n");
  },
});
