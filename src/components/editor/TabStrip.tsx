import { memo, useEffect, useMemo, useRef } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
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
import {
  contextMenuKit,
  menuContentClass,
  menuItemClass,
  menuSeparatorClass,
} from "../ui/menu";
import { PageMenuItems } from "../pages/PageMenuItems";
import { PlusIcon, XIcon } from "../icons";

const horizontalOnly: Modifier = ({ transform }) => ({ ...transform, y: 0 });

interface SortableTabProps {
  id: string;
  pageId: string;
  title: string;
  active: boolean;
  hasOthers: boolean;
  hasRight: boolean;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseRight: (id: string) => void;
}

const SortableTab = memo(function SortableTab({
  id,
  pageId,
  title,
  active,
  hasOthers,
  hasRight,
  onActivate,
  onClose,
  onCloseOthers,
  onCloseRight,
}: SortableTabProps) {
  const { setNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id });
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div
          ref={(el) => {
            ref.current = el;
            setNodeRef(el);
          }}
          {...listeners}
          style={{ transform: CSS.Translate.toString(transform), transition }}
          className={cn(
            "titlebar-no-drag group relative flex items-center h-full min-w-25 max-w-50 flex-1 basis-0 border-r border-border",
            active
              ? "bg-bg text-text"
              : "text-text-muted hover:text-text hover:bg-bg-muted data-[state=open]:bg-bg-muted",
            isDragging && "z-10 opacity-80",
          )}
        >
          <Tooltip content={title}>
            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onActivate(id)}
              dir="auto"
              className="flex-1 min-w-0 h-full pl-3 pr-7 text-start text-[13px] font-medium truncate outline-none"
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
              "absolute right-1.5 w-5 h-5 flex items-center justify-center rounded text-text-muted hover:bg-bg-emphasis hover:text-text group-hover:opacity-100 focus-visible:opacity-100",
              active ? "opacity-100" : "opacity-0",
            )}
          >
            <XIcon className="w-3.5 h-3.5 stroke-[1.8]" />
          </button>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={menuContentClass}>
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => onClose(id)}
          >
            Close tab
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItemClass}
            disabled={!hasOthers}
            onSelect={() => onCloseOthers(id)}
          >
            Close other tabs
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItemClass}
            disabled={!hasRight}
            onSelect={() => onCloseRight(id)}
          >
            Close tabs to the right
          </ContextMenu.Item>
          <ContextMenu.Separator className={menuSeparatorClass} />
          <PageMenuItems
            kit={contextMenuKit}
            pageId={pageId}
            title={title}
            reveal
          />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
});

export function TabStrip({ onNewTab }: { onNewTab: () => void }) {
  const { tabs, activeTabId, activateTab, closeTab, closeTabs, moveTab } =
    useTabs();
  const { pages, currentPage } = usePages();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const titles = useMemo(() => {
    const byId = new Map(pages.map((n) => [n.id, n.title]));
    if (currentPage) byId.set(currentPage.id, currentPage.title);
    return new Map(
      tabs.map((t) => {
        const pageId = tabPageId(t);
        const title = byId.get(pageId) ?? leafOf(pageId);
        return [t.id, title];
      }),
    );
  }, [tabs, pages, currentPage]);

  const closeOthers = (tabId: string) =>
    closeTabs(tabs.filter((t) => t.id !== tabId).map((t) => t.id));
  const closeRight = (tabId: string) =>
    closeTabs(
      tabs.slice(tabs.findIndex((t) => t.id === tabId) + 1).map((t) => t.id),
    );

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
          className="flex-1 min-w-0 h-full flex items-center overflow-x-auto scrollbar-none border-l border-border"
        >
          {tabs.map((t, i) => (
            <SortableTab
              key={t.id}
              id={t.id}
              pageId={tabPageId(t)}
              title={titles.get(t.id) ?? ""}
              active={t.id === activeTabId}
              hasOthers={tabs.length > 1}
              hasRight={i < tabs.length - 1}
              onActivate={activateTab}
              onClose={closeTab}
              onCloseOthers={closeOthers}
              onCloseRight={closeRight}
            />
          ))}
          <IconButton
            title="New tab"
            shortcut={shortcutHint("newTab")}
            onClick={onNewTab}
            className="titlebar-no-drag shrink-0 mx-1"
          >
            <PlusIcon className="w-4 h-4 stroke-[1.6]" />
          </IconButton>
        </div>
      </SortableContext>
    </DndContext>
  );
}
