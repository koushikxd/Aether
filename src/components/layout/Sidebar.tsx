import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { pageList } from "../pages/pageList";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { usePagesActions } from "../../context/PagesContext";
import { useVault } from "../../context/VaultContext";
import { PageTree } from "../pages/PageTree";
import { placeTarget } from "../pages/placeTarget";
import { useMovePages } from "../pages/MovePageDialog";
import { Footer } from "./Footer";
import { SelectionBar } from "./SelectionBar";
import { outermostIds } from "../../lib/pageIds";
import { Button, IconButton } from "../ui";
import { PlusIcon, PageIcon, LockIcon, SearchIcon } from "../icons";
import { shortcutHint } from "../../lib/shortcuts";

interface SidebarProps {
  onOpenSettings?: () => void;
  onOpenSearch?: () => void;
}

// Outside the component: dnd-kit memoizes on this object, and a new one each
// render would re-render every page row in the tree
const POINTER = { activationConstraint: { distance: 5 } };

// The dragged label hangs just below the pointer, so the drop line it points
// at stays in view
const BELOW_POINTER: Modifier = ({
  transform,
  activatorEvent,
  activeNodeRect,
}) =>
  activatorEvent instanceof MouseEvent && activeNodeRect
    ? {
        ...transform,
        y: transform.y + activatorEvent.clientY - activeNodeRect.top + 8,
      }
    : transform;

export function Sidebar({ onOpenSettings, onOpenSearch }: SidebarProps) {
  const { createPage } = usePagesActions();
  const movePages = useMovePages();
  const { status: vault, enterKey } = useVault();
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const [dragCount, setDragCount] = useState(1);
  const [multiSelectedPageIds, setMultiSelectedPageIds] = useState<Set<string>>(
    new Set(),
  );
  const multiSelectedRef = useRef<Set<string>>(multiSelectedPageIds);
  useLayoutEffect(() => {
    multiSelectedRef.current = multiSelectedPageIds;
  }, [multiSelectedPageIds]);
  const selecting = multiSelectedPageIds.size > 0;
  const exitSelection = useCallback(
    () => setMultiSelectedPageIds(new Set()),
    [],
  );

  const sensors = useSensors(useSensor(PointerSensor, POINTER));

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const data = event.active.data.current;
    if (
      data?.type === "page" &&
      typeof data.id === "string" &&
      typeof data.title === "string"
    ) {
      const pageId = data.id;
      setDragLabel(data.title);

      // A page in the selection drags the whole selection
      const selected = multiSelectedRef.current;
      setDragCount(selected.has(pageId) ? selected.size : 1);
    }
  }, []);

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      setDragLabel(null);
      setDragCount(1);
      const { active, over } = event;
      if (!over) return;

      const activeData = active.data.current;
      const overData = over.data.current;
      if (activeData?.type !== "page" || typeof activeData.id !== "string") {
        return;
      }
      if (typeof overData?.path !== "string") return;
      // A page id, or "" for the top level
      const parentId = overData.path;
      const pageId = activeData.id;
      const selected = multiSelectedRef.current;
      // A page in the selection drags the whole selection. A page moves its
      // sub-pages along, so only the outermost move.
      const dragged = selected.has(pageId) ? outermostIds(selected) : [pageId];
      const place = placeTarget(event);
      if (place) {
        const list = pageList.current;
        if (!list || !(await list.place(dragged, place.id, place.side))) {
          return;
        }
        if (selected.has(pageId)) exitSelection();
        return;
      }
      if (!(await movePages(dragged, parentId))) return;
      // The target shows what was dropped on it
      if (parentId) pageList.current?.expand(parentId);
      if (selected.has(pageId)) exitSelection();
    },
    [movePages, exitSelection],
  );

  return (
    <DndContext
      sensors={sensors}
      // The row under the pointer, so the drop line follows the pointer
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setDragLabel(null)}
    >
      <div className="relative w-full h-full bg-bg-secondary border-r border-border flex flex-col select-none">
        {/* Title bar row: the window controls sit on its left */}
        <div
          className="h-11 shrink-0 flex items-center justify-end gap-px px-2"
          data-tauri-drag-region
        >
          {onOpenSearch && (
            <IconButton
              variant="ghost"
              onClick={onOpenSearch}
              title="Search pages"
              shortcut={shortcutHint("searchPages")}
              className="titlebar-no-drag"
            >
              <SearchIcon className="w-4.5 h-4.5 stroke-[1.5]" />
            </IconButton>
          )}
          <IconButton
            variant="ghost"
            onClick={() => createPage()}
            title="New page"
            shortcut={shortcutHint("newPage")}
            className="titlebar-no-drag"
          >
            <PlusIcon className="w-5.25 h-5.25 stroke-[1.4]" />
          </IconButton>
        </div>
        {vault?.hasVault && !vault.unlocked && vault.lockedCount > 0 && (
          <output className="flex items-center gap-2 mx-1.5 mt-1.5 pl-2.5 pr-1.5 py-1.5 rounded-md bg-bg-muted text-sm text-text shrink-0">
            <LockIcon className="w-3.5 h-3.5 stroke-[1.8] text-text-muted shrink-0" />
            <span className="flex-1 truncate">Private pages locked</span>
            <Button size="xs" variant="outline" onClick={enterKey}>
              Enter key
            </Button>
          </output>
        )}
        <div className="flex-1 overflow-y-auto">
          <PageTree
            multiSelectedPageIds={multiSelectedPageIds}
            setMultiSelectedPageIds={setMultiSelectedPageIds}
          />
        </div>

        {selecting && (
          <SelectionBar ids={multiSelectedPageIds} onExit={exitSelection} />
        )}

        <Footer onOpenSettings={onOpenSettings} />
      </div>

      <DragOverlay modifiers={[BELOW_POINTER]}>
        {dragLabel && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-bg border border-border rounded-md shadow-lg text-sm text-text">
            <PageIcon className="w-3.5 h-3.5 stroke-[1.6] opacity-50 shrink-0" />
            {/* One line at the dragged row's width, so it hides no drop target */}
            <span className="truncate">{dragLabel}</span>
            {dragCount > 1 && (
              <span className="ml-1 shrink-0 px-1.5 py-0.5 bg-accent text-text-inverse text-xs rounded-full leading-none">
                +{dragCount - 1}
              </span>
            )}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
