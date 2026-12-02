import { useEffect } from "react";
import { Extension, InputRule, type Editor } from "@tiptap/core";
import { toast } from "sonner";
import { linkedPageId } from "../../lib/assetPaths";
import { errorMessage } from "../../lib/errors";
import { openUrl } from "../../services/system";
import type { PageMetadata } from "../../types/page";

/**
 * Prepends https:// when there is no scheme, except to relative links:
 * paths, anchors, and links to .md pages.
 */
export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  if (/^(?:\.{0,2}\/|#)/.test(trimmed)) return trimmed;
  if (/\.md$/i.test(trimmed.split(/[?#]/)[0])) return trimmed;
  return `https://${trimmed}`;
}

/** Opens `url` in the browser, toasting why if it cannot. The backend opens only http, https, and mailto links. */
export function openInBrowser(url: string) {
  openUrl(url).catch((error: unknown) =>
    toast.error(
      errorMessage(
        error,
        "Could not open the link. Copy it into your browser instead.",
      ),
    ),
  );
}

/** Turns typed `[text](url)` into a link. */
export const MarkdownLinkInputRule = Extension.create({
  name: "markdownLinkInputRule",
  addInputRules() {
    return [
      new InputRule({
        find: /\[([^\]]+)\]\(([^)]+)\)$/,
        handler: ({ state, range, match, commands }) => {
          const [, text, rawUrl] = match;
          const url = normalizeUrl(rawUrl);
          commands.command(({ tr }) => {
            const linkMark = state.schema.marks.link.create({ href: url });
            tr.replaceWith(
              range.from,
              range.to,
              state.schema.text(text, [linkMark]),
            );
            return true;
          });
        },
      }),
    ];
  },
});

/** The pages a click can open; there are none for a file outside the workspace. */
export interface LinkTargets {
  pages: PageMetadata[];
  /** The page the links are in. */
  fromId: string | null;
  open: (id: string, inNewTab: boolean) => void;
}

/**
 * Clicks on wikilinks and links to pages open the page (Cmd/Ctrl+click in a
 * new tab). Other links open in the browser on Cmd/Ctrl+click only.
 */
export function useLinkClicks(
  editor: Editor | null,
  targets: () => LinkTargets | null,
) {
  useEffect(() => {
    if (!editor) return undefined;

    const handleClick = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const withModifier = e.metaKey || e.ctrlKey;
      const pages = targets();

      const wikilink = target.closest("[data-wikilink]");
      if (wikilink) {
        e.preventDefault();
        const title = wikilink.getAttribute("data-page-title");
        if (!title || !pages) return;
        const page = pages.pages.find(
          (p) => p.title.toLowerCase() === title.toLowerCase(),
        );
        if (page) {
          pages.open(page.id, withModifier);
        } else {
          toast.info(
            `No page named "${title}". Create one with that title to follow this link.`,
          );
        }
        return;
      }

      const link = target.closest("a");
      if (!link) return;
      e.preventDefault();
      const href = link.getAttribute("href") ?? "";
      const linkedId = pages?.fromId && linkedPageId(href, pages.fromId);
      if (pages && linkedId) {
        if (pages.pages.some((p) => p.id === linkedId)) {
          pages.open(linkedId, withModifier);
        } else {
          toast.info(
            `No page at "${linkedId}". Fix the link or create the page.`,
          );
        }
        return;
      }
      if (withModifier && link.href) openInBrowser(normalizeUrl(href));
    };

    const dom = editor.view.dom;
    dom.addEventListener("click", handleClick);
    return () => dom.removeEventListener("click", handleClick);
  }, [editor, targets]);
}
