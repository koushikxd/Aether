import { useMemo, useRef, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { blockText } from "./clipboard";
import { headingPos } from "./headingLinks";
import { titleAt } from "./Title";

export interface OutlineHeading {
  text: string;
  depth: number;
}

export interface PageOutline {
  headings: OutlineHeading[];
  current: number;
}

export interface OutlineReader {
  read: () => PageOutline;
  show: (index: number) => void;
  showHeading: (slug: string) => boolean;
}

export const MIN_HEADINGS = 2;

const READING_LINE = 80;

interface Section {
  pos: number;
  level: number;
  text: string;
}

function sectionsIn(doc: PMNode): Section[] {
  const titlePos = titleAt(doc).pos;
  const sections: Section[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.name === "heading" && pos !== titlePos) {
      const text = blockText(node).trim();
      const level: unknown = node.attrs.level;
      if (text && typeof level === "number")
        sections.push({ pos, level, text });
    }
    return false;
  });
  return sections;
}

function elementAt(editor: Editor, pos: number): HTMLElement | null {
  const dom = editor.view.nodeDOM(pos);
  return dom instanceof HTMLElement ? dom : null;
}

function sectionInView(
  container: HTMLElement,
  elements: (HTMLElement | null)[],
): number {
  const view = container.getBoundingClientRect();
  const tops = elements.map((element) =>
    element?.getClientRects().length
      ? element.getBoundingClientRect().top
      : Infinity,
  );
  const { scrollTop, clientHeight, scrollHeight } = container;
  const atEnd = scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1;
  const line = atEnd ? view.bottom : view.top + READING_LINE;
  const passed = tops.map((top) => top < line).lastIndexOf(true);
  return passed === -1 ? tops.findIndex((top) => top < view.bottom) : passed;
}

function openTogglesAround(element: HTMLElement) {
  const closed = '[data-type="details"]:not(.is-open)';
  for (
    let toggle = element.closest(closed);
    toggle;
    toggle = toggle.parentElement?.closest(closed) ?? null
  ) {
    toggle.querySelector<HTMLElement>(":scope > button")?.click();
  }
}

export function scrollToHeading(editor: Editor, slug: string): boolean {
  const pos = headingPos(editor.state.doc, slug);
  const element = pos === null ? null : elementAt(editor, pos);
  if (!element) return false;
  openTogglesAround(element);
  element.scrollIntoView({ block: "start" });
  return true;
}

export function usePageOutline(
  editor: Editor | null,
  containerRef: RefObject<HTMLElement | null>,
): OutlineReader | null {
  const pickedRef = useRef<{ element: HTMLElement; scrollTop: number }>(null);

  return useMemo(() => {
    if (!editor) return null;
    const showAt = (pos: number) => {
      const container = containerRef.current;
      const element = elementAt(editor, pos);
      if (!container || !element) return;
      openTogglesAround(element);
      if (pos === titleAt(editor.state.doc).pos) container.scrollTo(0, 0);
      else element.scrollIntoView({ block: "start" });
      pickedRef.current = { element, scrollTop: container.scrollTop };
    };
    return {
      read: () => {
        const container = containerRef.current;
        const sections = sectionsIn(editor.state.doc);
        const topLevel = Math.min(...sections.map(({ level }) => level));
        const elements = sections.map(({ pos }) => elementAt(editor, pos));
        const picked = pickedRef.current;
        const pickedIndex =
          picked && picked.scrollTop === container?.scrollTop
            ? elements.indexOf(picked.element)
            : -1;
        return {
          headings: sections.map(({ text, level }) => ({
            text,
            depth: level - topLevel,
          })),
          current:
            pickedIndex === -1 && container
              ? sectionInView(container, elements)
              : pickedIndex,
        };
      },
      show: (index) => {
        const section: Section | undefined = sectionsIn(editor.state.doc)[
          index
        ];
        if (section) showAt(section.pos);
      },
      showHeading: (slug) => {
        const pos = headingPos(editor.state.doc, slug);
        if (pos === null) return false;
        showAt(pos);
        const shown = pickedRef.current;
        for (const image of editor.view.dom.querySelectorAll("img")) {
          if (image.complete) continue;
          image.addEventListener(
            "load",
            () => {
              const isUntouched =
                pickedRef.current === shown &&
                containerRef.current?.scrollTop === shown?.scrollTop;
              if (!isUntouched || !shown?.element.isConnected) return;
              shown.element.scrollIntoView({ block: "start" });
              shown.scrollTop = containerRef.current?.scrollTop ?? 0;
            },
            { once: true },
          );
        }
        return true;
      },
    };
  }, [editor, containerRef]);
}
