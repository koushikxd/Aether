import { useCallback, useEffect, useRef, useState } from "react";
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { SearchToolbarProps } from "./SearchToolbar";

interface Match {
  from: number;
  to: number;
}

const searchHighlightKey = new PluginKey<DecorationSet>("searchHighlight");

/** Highlights find matches; useFindReplace sets them through transaction meta. */
export const SearchHighlight = Extension.create({
  name: "searchHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: searchHighlightKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, set): DecorationSet => {
            const next: unknown = tr.getMeta(searchHighlightKey);
            return next instanceof DecorationSet
              ? next
              : set.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => searchHighlightKey.getState(state),
        },
      }),
    ];
  },
});

/** Matches highlighted and stepped through; more show as "500+". */
const SHOWN = 500;

/** Case-insensitive matches of `query` in the page's text, at most `limit`. */
function findMatches(editor: Editor, query: string, limit: number): Match[] {
  if (!query.trim()) return [];
  const lowerQuery = query.toLowerCase();
  const matches: Match[] = [];
  editor.state.doc.descendants((node, nodePos) => {
    if (!node.isText || !node.text) return;
    const lowerText = node.text.toLowerCase();
    let searchPos = 0;
    while (searchPos < lowerText.length && matches.length < limit) {
      const index = lowerText.indexOf(lowerQuery, searchPos);
      if (index === -1) break;
      const from = nodePos + index;
      const to = from + query.length;
      if (to <= editor.state.doc.content.size) matches.push({ from, to });
      searchPos = index + 1;
    }
  });
  return matches;
}

/** Highlights `matches`, the `current` one apart, and scrolls to it. */
function highlight(editor: Editor, matches: Match[], current: number) {
  try {
    const { state } = editor;
    const decorations = matches.map((match, index) =>
      Decoration.inline(match.from, match.to, {
        class: index === current ? "search-match-active" : "search-match",
      }),
    );
    editor.view.dispatch(
      state.tr.setMeta(
        searchHighlightKey,
        DecorationSet.create(state.doc, decorations),
      ),
    );
    const match = matches[current];
    if (match) {
      const { node } = editor.view.domAtPos(match.from);
      const element = node instanceof Element ? node : node.parentElement;
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  } catch (error) {
    console.error("Failed to update search decorations:", error);
  }
}

/**
 * Find and replace in the open page. `open` shows the find bar (the
 * findInPage and replaceInPage shortcuts call it); `toolbar` is null while
 * closed. Another page closes it.
 */
export function useFindReplace(editor: Editor | null, pageId: string | null) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [isReplaceOpen, setIsReplaceOpen] = useState(false);
  const [matches, setMatches] = useState<Match[]>([]);
  const [current, setCurrent] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setIsOpen(false);
    setQuery("");
    setReplaceQuery("");
    setIsReplaceOpen(false);
    setMatches([]);
    setCurrent(0);
  };

  const [findPageId, setFindPageId] = useState(pageId);
  if (pageId !== findPageId) {
    setFindPageId(pageId);
    reset();
  }

  useEffect(() => {
    if (editor) highlight(editor, matches.slice(0, SHOWN), current);
  }, [editor, matches, current]);

  useEffect(() => {
    if (!editor || !query.trim()) return undefined;
    const timer = setTimeout(() => {
      setMatches(findMatches(editor, query, SHOWN + 1));
      setCurrent(0);
    }, 150);
    return () => clearTimeout(timer);
  }, [query, editor]);

  // A mounted toolbar takes focus here; a new one focuses its input itself
  const open = useCallback((replace: boolean) => {
    setIsOpen(true);
    if (replace) setIsReplaceOpen(true);
    inputRef.current?.focus();
  }, []);

  const replaceCurrent = () => {
    if (!editor || !query.trim()) return;
    // From the document as it is now: the debounced matches can be stale
    const now = findMatches(editor, query, SHOWN + 1);
    const match = now[Math.min(current, now.length - 1)];
    if (!match) return;
    editor.view.dispatch(
      editor.state.tr.insertText(replaceQuery, match.from, match.to),
    );
    const next = findMatches(editor, query, SHOWN + 1);
    const after = match.from + replaceQuery.length;
    const index = next.findIndex((m) => m.from >= after);
    setMatches(next);
    setCurrent(index === -1 || index >= SHOWN ? 0 : index);
  };

  const replaceAll = () => {
    if (!editor || !query) return;
    const now = findMatches(editor, query, Infinity);
    if (now.length === 0) return;
    const { tr } = editor.state;
    // Last first, so earlier positions stay valid
    for (let i = now.length - 1; i >= 0; i--) {
      tr.insertText(replaceQuery, now[i].from, now[i].to);
    }
    editor.view.dispatch(tr);
    setMatches(findMatches(editor, query, SHOWN + 1));
    setCurrent(0);
  };

  const shown = Math.min(matches.length, SHOWN);
  const step = (by: 1 | -1) => {
    if (shown > 0) setCurrent((current + by + shown) % shown);
  };

  const toolbar: SearchToolbarProps | null = isOpen
    ? {
        inputRef,
        query,
        onChange: (next) => {
          setQuery(next);
          if (!next.trim()) {
            setMatches([]);
            setCurrent(0);
          }
        },
        onNext: () => step(1),
        onPrevious: () => step(-1),
        onClose: () => {
          reset();
          editor?.commands.focus();
        },
        currentMatch: shown === 0 ? 0 : current + 1,
        totalMatches: shown,
        moreMatches: matches.length > SHOWN,
        replaceQuery,
        onReplaceChange: setReplaceQuery,
        onReplace: replaceCurrent,
        onReplaceAll: replaceAll,
        isReplaceOpen,
        onToggleReplace: () => setIsReplaceOpen((was) => !was),
      }
    : null;

  return { open, toolbar };
}
