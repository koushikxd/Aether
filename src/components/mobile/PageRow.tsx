import type { ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { PlaceSide } from "../../lib/pageTree";
import { cn } from "../../lib/utils";
import { ChevronRightIcon, PageIcon } from "../icons";

const INDENT_PX = 20;

interface PageRowProps {
  title: string;
  detail?: string;
  onOpen: () => void;
  depth?: number;
  subPages?: { expanded: boolean; onToggle: () => void };
  drag?: { id: string; dropLine?: PlaceSide };
  children?: ReactNode;
}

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
