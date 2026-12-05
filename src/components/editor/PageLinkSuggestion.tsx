import { Extension, type JSONContent } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import type { PageMetadata } from "../../types/page";
import { suggestionPopup } from "./popups";
import { PageLinkSuggestionList } from "./PageLinkSuggestionList";
import { inCodeBlock } from "./inCodeBlock";

export interface PageLinkSuggestionOptions {
  pages: () => PageMetadata[];
  hrefTo: (id: string) => string | null;
}

export function pageLink(text: string, href: string): JSONContent {
  return { type: "text", text, marks: [{ type: "link", attrs: { href } }] };
}

const pageLinkSuggestionPluginKey = new PluginKey("pageLinkSuggestion");

export const PageLinkSuggestion = Extension.create<PageLinkSuggestionOptions>({
  name: "pageLinkSuggestion",

  addOptions() {
    return { pages: () => [], hrefTo: () => null };
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<PageMetadata>({
        editor: this.editor,
        char: "[[",
        pluginKey: pageLinkSuggestionPluginKey,
        allowSpaces: true,
        startOfLine: false,

        allow: ({ editor }) => {
          return !inCodeBlock(editor) && !editor.isActive("code");
        },

        items: ({ query }) => {
          const q = query.toLowerCase();
          return this.options
            .pages()
            .filter((page) => page.title.toLowerCase().includes(q))
            .slice(0, 10);
        },

        command: ({ editor, range, props: page }) => {
          const href = this.options.hrefTo(page.id);
          if (!href) return;
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertContent(pageLink(page.title, href))
            .unsetMark("link")
            .run();
        },

        render: suggestionPopup(PageLinkSuggestionList),
      }),
    ];
  },
});
