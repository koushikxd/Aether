import { useEffect } from "react";
import { Extension, InputRule, type Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { toast } from "sonner";
import { isPageHref, linkedHeading, linkedPageId } from "../../lib/assetPaths";
import { errorMessage } from "../../lib/errors";
import { openUrl } from "../../services/system";
import type { PageMetadata } from "../../types/page";

export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  if (/^(?:\.{0,2}\/|#)/.test(trimmed)) return trimmed;
  if (/\.md$/i.test(trimmed.split(/[?#]/)[0])) return trimmed;
  return `https://${trimmed}`;
}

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

function pageLinkBlocks(doc: PmNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "paragraph") return true;
    const only = node.childCount === 1 ? node.firstChild : null;
    const link = only?.isText
      ? only.marks.find((m) => m.type.name === "link")
      : undefined;
    const href: unknown = link?.attrs.href;
    if (typeof href === "string" && isPageHref(href)) {
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          "data-page-link-block": "",
        }),
      );
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

export const PageLinkBlocks = Extension.create({
  name: "pageLinkBlocks",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        state: {
          init: (_, state) => pageLinkBlocks(state.doc),
          apply: (tr, set) => (tr.docChanged ? pageLinkBlocks(tr.doc) : set),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});

export interface LinkTargets {
  pages: PageMetadata[];
  fromId: string | null;
  open: (id: string, inNewTab: boolean, heading?: string | null) => void;
}

export function useLinkClicks(
  editor: Editor | null,
  targets: () => LinkTargets | null,
  showHeading: (slug: string) => boolean,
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

      const link =
        target.closest("a") ??
        target.closest("[data-page-link-block]")?.querySelector("a");
      if (!link) return;
      e.preventDefault();
      const href = link.getAttribute("href") ?? "";
      const heading = linkedHeading(href);
      const linkedId = pages?.fromId && linkedPageId(href, pages.fromId);
      if (href.startsWith("#") || (heading && linkedId === pages?.fromId)) {
        if (heading && !showHeading(heading)) {
          toast.info(
            `No heading at "#${heading}" in this page. Fix the link or add the heading.`,
          );
        }
        return;
      }
      if (pages && linkedId) {
        if (pages.pages.some((p) => p.id === linkedId)) {
          pages.open(linkedId, withModifier, heading);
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
  }, [editor, targets, showHeading]);
}
