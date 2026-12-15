import { useCallback, useEffect, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { cn } from "../../lib/utils";
import {
  MIN_HEADINGS,
  type OutlineReader,
  type PageOutline,
} from "./pageOutline";

const MARK_ROW = 12;
const LIST_ROW = 28;

function isSameOutline(a: PageOutline, b: PageOutline): boolean {
  return (
    a.current === b.current &&
    a.headings.length === b.headings.length &&
    a.headings.every(
      ({ text, depth }, i) =>
        text === b.headings[i].text && depth === b.headings[i].depth,
    )
  );
}

export function scrollToCurrent(list: HTMLUListElement | null) {
  const current = list?.querySelector<HTMLElement>("[aria-current]");
  if (!list || !current) return;
  list.scrollTop =
    current.offsetTop - (list.clientHeight - current.offsetHeight) / 2;
}

function showList(list: HTMLUListElement | null) {
  if (!list) return;
  if (list.scrollHeight > list.clientHeight) {
    scrollToCurrent(list);
    return;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const rows = [...list.children];
  rows.forEach((row, i) => {
    const fromMark = ((rows.length - 1) / 2 - i) * (LIST_ROW - MARK_ROW);
    row.animate(
      { transform: [`translateY(${fromMark}px)`, "none"] },
      { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  });
}

function Mark({ depth, className }: { depth: number; className: string }) {
  return (
    <span
      className={cn(
        "h-0.5 rounded-full transition-colors duration-150",
        className,
      )}
      style={{ width: Math.max(16 - depth * 4, 4) }}
    />
  );
}

function OutlineNav({
  headings,
  current,
  onPick,
}: PageOutline & { onPick: (index: number) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <nav aria-label="Outline" dir="ltr" className="sticky top-1/2 z-10 h-0">
      <div
        onMouseEnter={(e) => {
          if (e.buttons === 0) setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
      >
        <button
          type="button"
          aria-label="Show outline"
          aria-expanded={open}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen(!open)}
          className={cn(
            "absolute right-0 -translate-y-1/2 max-h-[60vh] flex flex-col items-end px-1.5 py-2 overflow-hidden",
            open && "opacity-0",
          )}
        >
          {headings.map(({ depth }, i) => (
            <span
              key={i}
              className="min-h-0 flex items-center"
              style={{ height: MARK_ROW }}
            >
              <Mark
                depth={depth}
                className={i === current ? "bg-text" : "bg-text-muted/40"}
              />
            </span>
          ))}
        </button>
        {open && (
          <div className="absolute right-0 -translate-y-1/2 w-84">
            <div className="animate-fade-in absolute inset-x-0 -inset-y-8 bg-bg mask-l-from-[calc(100%-4.5rem)] mask-y-from-[calc(100%-2rem)]" />
            <ul
              ref={showList}
              className="relative max-h-[60vh] py-6 pl-20 overflow-y-auto overscroll-contain scrollbar-none mask-y-from-[calc(100%-1.5rem)]"
            >
              {headings.map(({ text, depth }, i) => (
                <li key={i}>
                  <button
                    type="button"
                    aria-current={i === current ? "location" : undefined}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onPick(i)}
                    style={{ height: LIST_ROW }}
                    className={cn(
                      "group w-full flex items-center justify-end gap-3 pr-1.5 text-xs cursor-pointer outline-none",
                      i === current
                        ? "text-text font-medium"
                        : "text-text-muted hover:text-text focus-visible:text-text",
                    )}
                  >
                    <span
                      dir="auto"
                      className="animate-fade-in min-w-0 truncate"
                    >
                      {text}
                    </span>
                    <span className="w-4 shrink-0 flex justify-end">
                      <Mark
                        depth={depth}
                        className={
                          i === current
                            ? "bg-text"
                            : "bg-text-muted/40 group-hover:bg-text-muted"
                        }
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </nav>
  );
}

interface OutlineProps {
  editor: Editor;
  outline: OutlineReader;
  containerRef: RefObject<HTMLElement | null>;
}

export function Outline({ editor, outline, containerRef }: OutlineProps) {
  const [shown, setShown] = useState<PageOutline>({
    headings: [],
    current: -1,
  });
  const refresh = useCallback(() => {
    const next = outline.read();
    setShown((prev) => (isSameOutline(prev, next) ? prev : next));
  }, [outline]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    };
    const resizes = new ResizeObserver(schedule);
    resizes.observe(container);
    resizes.observe(editor.view.dom);
    container.addEventListener("scroll", schedule);
    editor.on("update", schedule);
    return () => {
      cancelAnimationFrame(frame);
      resizes.disconnect();
      container.removeEventListener("scroll", schedule);
      editor.off("update", schedule);
    };
  }, [editor, containerRef, refresh]);

  if (shown.headings.length < MIN_HEADINGS) return null;
  return (
    <OutlineNav
      {...shown}
      onPick={(index) => {
        outline.show(index);
        refresh();
      }}
    />
  );
}
