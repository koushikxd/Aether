import { useMemo, useRef, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { blockText } from "./clipboard";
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

export function usePageOutline(
  editor: Editor | null,
  containerRef: RefObject<HTMLElement | null>,
): OutlineReader | null {
  const pickedRef = useRef<{ element: HTMLElement; scrollTop: number }>(null);

  return useMemo(() => {
    if (!editor) return null;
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
        const container = containerRef.current;
        const section: Section | undefined = sectionsIn(editor.state.doc)[
          index
        ];
        const element = section && elementAt(editor, section.pos);
        if (!container || !element) return;
        openTogglesAround(element);
        element.scrollIntoView({ block: "start" });
        pickedRef.current = { element, scrollTop: container.scrollTop };
      },
    };
  }, [editor, containerRef]);
}
