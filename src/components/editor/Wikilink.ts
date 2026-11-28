import { Node, type JSONContent, type MarkdownToken } from "@tiptap/core";

export const Wikilink = Node.create({
  name: "wikilink",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      pageTitle: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-page-title"),
        renderHTML: (attributes) => ({
          "data-page-title": attributes.pageTitle,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-wikilink]" }];
  },

  renderHTML({ node }) {
    return [
      "span",
      {
        "data-wikilink": "",
        "data-page-title": node.attrs.pageTitle,
      },
      node.attrs.pageTitle ?? "",
    ];
  },

  markdownTokenName: "wikilink",

  markdownTokenizer: {
    name: "wikilink",
    level: "inline" as const,
    start: "[[",
    tokenize(src: string, _tokens: MarkdownToken[]) {
      // Note: titles containing ']' are not supported (e.g. [[Page [v2]]])
      const match = src.match(/^\[\[([^\]]+?)\]\]/);
      if (!match) return undefined;
      return {
        type: "wikilink",
        raw: match[0],
        text: match[1],
      };
    },
  },

  parseMarkdown(token: MarkdownToken, helpers) {
    return helpers.createNode("wikilink", { pageTitle: token.text });
  },

  renderMarkdown(node: JSONContent) {
    return `[[${node.attrs?.pageTitle ?? ""}]]`;
  },
});
