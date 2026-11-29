import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import type { PageMetadata } from "../../types/page";
import { suggestionPopup } from "./popups";
import { WikilinkSuggestionList } from "./WikilinkSuggestionList";

export interface WikilinkSuggestionOptions {
  /** The pages `[[` can link to, read each time the query changes. */
  pages: () => PageMetadata[];
}

const wikilinkSuggestionPluginKey = new PluginKey("wikilinkSuggestion");

export const WikilinkSuggestion = Extension.create<WikilinkSuggestionOptions>({
  name: "wikilinkSuggestion",

  addOptions() {
    return { pages: () => [] };
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<PageMetadata>({
        editor: this.editor,
        char: "[[",
        pluginKey: wikilinkSuggestionPluginKey,
        allowSpaces: true,
        startOfLine: false,

        allow: ({ editor }) => {
          return (
            !editor.isActive("codeBlock") &&
            !editor.isActive("frontmatter") &&
            !editor.isActive("code")
          );
        },

        items: ({ query }) => {
          const q = query.toLowerCase();
          return this.options
            .pages()
            .filter((page) => page.title.toLowerCase().includes(q))
            .slice(0, 10);
        },

        command: ({ editor, range, props: page }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertContent({
              type: "wikilink",
              attrs: { pageTitle: page.title },
            })
            .run();
        },

        render: suggestionPopup(WikilinkSuggestionList),
      }),
    ];
  },
});
