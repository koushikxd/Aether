import { Extension, type JSONContent, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import type { PageMetadata } from "../../types/page";
import { suggestionPopup } from "./popups";
import { PageLinkSuggestionList } from "./PageLinkSuggestionList";
import { inCodeBlock } from "./inCodeBlock";

export interface NewPage {
  newTitle: string;
}

export interface PageLinkSuggestionOptions {
  pages: () => PageMetadata[] | null;
  hrefTo: (id: string) => string | null;
  onNewPage: (title: string, range: Range) => void;
}

export function pageLink(text: string, href: string): JSONContent {
  return { type: "text", text, marks: [{ type: "link", attrs: { href } }] };
}

export function pagesTitled(pages: PageMetadata[], query: string) {
  const q = query.trim().toLowerCase();
  const isNamed = (page: PageMetadata) => page.title.toLowerCase() === q;
  const matches = pages.filter((page) => page.title.toLowerCase().includes(q));
  return [
    ...matches.filter(isNamed),
    ...matches.filter((page) => !isNamed(page)),
  ].slice(0, 10);
}

export function newPageNamed(
  matches: PageMetadata[],
  query: string,
): NewPage | null {
  const newTitle = query.trim();
  const isTaken = matches.some((page) => page.title === newTitle);
  if (!newTitle || newTitle.includes("]]") || isTaken) return null;
  return { newTitle };
}

export const pageLinkSuggestionPluginKey = new PluginKey("pageLinkSuggestion");

export const PageLinkSuggestion = Extension.create<PageLinkSuggestionOptions>({
  name: "pageLinkSuggestion",

  addOptions() {
    return { pages: () => null, hrefTo: () => null, onNewPage: () => {} };
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<PageMetadata | NewPage>({
        editor: this.editor,
        char: "[[",
        pluginKey: pageLinkSuggestionPluginKey,
        allowSpaces: true,
        startOfLine: false,

        allow: ({ editor }) => {
          return !inCodeBlock(editor) && !editor.isActive("code");
        },

        items: ({ query }) => {
          const pages = this.options.pages();
          if (!pages) return [];
          const matches = pagesTitled(pages, query);
          const newPage = newPageNamed(matches, query);
          return newPage ? [...matches, newPage] : matches;
        },

        command: ({ editor, range, props: page }) => {
          if ("newTitle" in page) {
            this.options.onNewPage(page.newTitle, range);
            return;
          }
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
