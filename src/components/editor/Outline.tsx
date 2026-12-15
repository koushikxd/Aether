import { useCallback, useEffect, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { cn } from "../../lib/utils";
import { menuContentClass } from "../ui/menu";
import {
  MIN_HEADINGS,
  type OutlineReader,
  type PageOutline,
} from "./pageOutline";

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

function scrollToCurrent(list: HTMLUListElement | null) {
  const current = list?.querySelector<HTMLElement>("[aria-current]");
  if (!list || !current) return;
  list.scrollTop =
    current.offsetTop - (list.clientHeight - current.offsetHeight) / 2;
}

function OutlineNav({
  headings,
  current,
  onPick,
}: PageOutline & { onPick: (index: number) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <nav aria-label="Outline" className="sticky top-1/2 z-10 h-0">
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
          className="absolute right-0 -translate-y-1/2 max-h-[60vh] flex flex-col items-end px-1.5 py-2 overflow-hidden"
        >
          {headings.map(({ depth }, i) => (
            <span key={i} className="h-3 min-h-0 flex items-center">
              <span
                className={cn(
                  "h-0.5 rounded-full transition-colors duration-150",
                  i === current ? "bg-text" : "bg-text-muted/40",
                )}
                style={{ width: Math.max(16 - depth * 4, 4) }}
              />
            </span>
          ))}
        </button>
        {open && (
          <ul
            ref={scrollToCurrent}
            className={cn(
              menuContentClass,
              "absolute right-1.5 -translate-y-1/2 w-64 max-h-[60vh] overflow-y-auto overscroll-contain animate-in fade-in duration-150",
            )}
          >
            {headings.map(({ text, depth }, i) => (
              <li key={i}>
                <button
                  type="button"
                  aria-current={i === current ? "location" : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(i)}
                  className={cn(
                    "w-full py-1 pr-3 text-sm text-left cursor-pointer hover:bg-bg-muted focus-visible:bg-bg-muted outline-none",
                    i === current ? "text-text font-medium" : "text-text-muted",
                  )}
                  style={{ paddingLeft: 12 + depth * 12 }}
                >
                  <span dir="auto" className="block truncate">
                    {text}
                  </span>
                </button>
              </li>
            ))}
          </ul>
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
