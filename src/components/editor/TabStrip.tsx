import { memo, useEffect, useMemo, useRef } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { usePages } from "../../context/PagesContext";
import { tabPageId, useTabs } from "../../context/TabsContext";
import { leafOf } from "../../lib/pageIds";
import { cn } from "../../lib/utils";
import { shortcutHint } from "../../lib/shortcuts";
import { IconButton, Tooltip } from "../ui";
import { PlusIcon, XIcon } from "../icons";

const horizontalOnly: Modifier = ({ transform }) => ({ ...transform, y: 0 });

interface SortableTabProps {
  id: string;
  title: string;
  active: boolean;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
}

const SortableTab = memo(function SortableTab({
  id,
  title,
  active,
  onActivate,
  onClose,
}: SortableTabProps) {
  const { setNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id });
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div
      ref={(el) => {
        ref.current = el;
        setNodeRef(el);
      }}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "titlebar-no-drag group relative flex items-center h-7 min-w-25 max-w-50 flex-1 basis-0 rounded-md",
        active
          ? "bg-bg-muted text-text"
          : "text-text-muted hover:bg-bg-muted/60 hover:text-text",
        isDragging && "z-10 opacity-80",
      )}
    >
      <Tooltip content={title}>
        <button
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onActivate(id)}
          // An Arabic or Hebrew title reads, and truncates, from the right
          dir="auto"
          className="flex-1 min-w-0 h-full pl-2.5 pr-6 text-start text-xs font-medium truncate outline-none"
        >
          {title}
        </button>
      </Tooltip>
      <button
        type="button"
        aria-label={`Close ${title}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onClose(id)}
        className={cn(
          "absolute right-1 w-5 h-5 flex items-center justify-center rounded text-text-muted hover:bg-bg-emphasis hover:text-text group-hover:opacity-100 focus-visible:opacity-100",
          active ? "opacity-100" : "opacity-0",
        )}
      >
        <XIcon className="w-3.5 h-3.5 stroke-[1.8]" />
      </button>
    </div>
  );
});

/**
 * The open tabs, in the editor header, then a + that opens a page in a new
 * tab. Tabs shrink to a minimum width, then the strip scrolls. Empty strip
 * space still drags the window.
 */
export function TabStrip({ onNewTab }: { onNewTab: () => void }) {
  const { tabs, activeTabId, activateTab, closeTab, moveTab } = useTabs();
  const { pages, currentPage } = usePages();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const titles = useMemo(() => {
    const byId = new Map(pages.map((n) => [n.id, n.title]));
    // A just-created or just-renamed page may not be in the list yet
    if (currentPage) byId.set(currentPage.id, currentPage.title);
    return new Map(
      tabs.map((t) => {
        const pageId = tabPageId(t);
        const title = byId.get(pageId) ?? leafOf(pageId);
        return [t.id, title];
      }),
    );
  }, [tabs, pages, currentPage]);

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) return;
    const to = tabs.findIndex((t) => t.id === over.id);
    if (to >= 0) moveTab(String(active.id), to);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[horizontalOnly]}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={tabs.map((t) => t.id)}
        strategy={horizontalListSortingStrategy}
      >
        <div
          role="tablist"
          aria-label="Open pages"
          data-tauri-drag-region
          className="flex-1 min-w-0 h-full flex items-center gap-0.5 overflow-x-auto scrollbar-none"
        >
          {tabs.map((t) => (
            <SortableTab
              key={t.id}
              id={t.id}
              title={titles.get(t.id) ?? ""}
              active={t.id === activeTabId}
              onActivate={activateTab}
              onClose={closeTab}
            />
          ))}
          <IconButton
            title="New tab"
            shortcut={shortcutHint("newTab")}
            onClick={onNewTab}
            className="titlebar-no-drag shrink-0"
          >
            <PlusIcon className="w-4 h-4 stroke-[1.6]" />
          </IconButton>
        </div>
      </SortableContext>
    </DndContext>
  );
}
