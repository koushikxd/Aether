import type { ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { PlaceSide } from "../../lib/pageTree";
import { cn } from "../../lib/utils";
import { ChevronRightIcon, PageIcon } from "../icons";

// Each level of sub-pages sits this much further in
const INDENT_PX = 20;

interface PageRowProps {
  title: string;
  /** A muted second line: the parent pages, or a search match. */
  detail?: string;
  onOpen: () => void;
  /** Set for a row in the page tree: how many levels down it sits. */
  depth?: number;
  /** Set for a tree row with sub-pages: whether they show, and the chevron's tap. */
  subPages?: { expanded: boolean; onToggle: () => void };
  /** Set for a tree row the finger can hold and drag to reorder: its page, and the line showing where a drop goes. */
  drag?: { id: string; dropLine?: PlaceSide };
  /** The sub-pages' rows, shown under this one. */
  children?: ReactNode;
}

/** A row that a held finger drags, and that a dragged row drops next to. */
function DragRow({ id, children }: { id: string; children: ReactNode }) {
  const drag = useDraggable({ id, data: { id } });
  const drop = useDroppable({ id, data: { placeId: id } });
  return (
    <div
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      {...drag.listeners}
      className={cn("relative select-none", drag.isDragging && "opacity-40")}
    >
      {children}
    </div>
  );
}

/**
 * A page in a phone list: a full-width row, 48 px at least, so a tree stays compact.
 * In the tree, a chevron before the icon shows the page's sub-pages in place.
 */
export function PageRow({
  title,
  detail,
  onOpen,
  depth,
  subPages,
  drag,
  children,
}: PageRowProps) {
  const inTree = depth !== undefined;
  // The chevron's 32 px column comes first in the tree, so leaves line up with
  // pages that have one
  const indent = inTree ? 12 + depth * INDENT_PX : 0;

  const row = (
    <>
      <button
        type="button"
        onClick={onOpen}
        style={inTree ? { paddingLeft: indent + 32 } : undefined}
        className="w-full min-h-12 flex items-center gap-3 px-5 py-2 text-left cursor-pointer"
      >
        <PageIcon className="shrink-0 w-5 h-5 stroke-[1.5] text-text-muted" />
        <span className="flex-1 min-w-0">
          <span dir="auto" className="block truncate text-base text-text">
            {title}
          </span>
          {detail && (
            <span className="block truncate text-sm text-text-muted">
              {detail}
            </span>
          )}
        </span>
      </button>
      {subPages && (
        <button
          type="button"
          aria-label={`Sub-pages of ${title}`}
          aria-expanded={subPages.expanded}
          onClick={subPages.onToggle}
          style={{ left: indent }}
          // A 44 px wide tap target, over the row's left edge
          className="absolute inset-y-0 w-8 flex items-center justify-center text-text-muted cursor-pointer after:absolute after:-inset-x-1.5 after:inset-y-0 after:content-['']"
        >
          <ChevronRightIcon
            className={cn(
              "w-4.5 h-4.5 stroke-[1.6] transition-transform duration-150 ease-out motion-reduce:transition-none",
              subPages.expanded && "rotate-90",
            )}
          />
        </button>
      )}
      {drag?.dropLine && (
        <span
          data-drop-line={drag.dropLine}
          style={{ left: indent + 32 }}
          className={cn(
            "pointer-events-none absolute right-3 h-0.5 rounded-full bg-accent",
            drag.dropLine === "before" ? "-top-px" : "-bottom-px",
          )}
        />
      )}
    </>
  );

  return (
    <li>
      {drag ? (
        <DragRow id={drag.id}>{row}</DragRow>
      ) : (
        <div className="relative">{row}</div>
      )}
      {children}
    </li>
  );
}
