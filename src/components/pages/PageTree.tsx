import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  memo,
} from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { useDroppable, useDraggable, useDndMonitor } from "@dnd-kit/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import { usePages } from "../../context/PagesContext";
import { useSettings } from "../../context/SettingsContext";
import {
  buildPageTree,
  sameRows,
  sortPinned,
  visibleRows,
  type PlaceSide,
} from "../../lib/pageTree";
import {
  savedStrings,
  usePersisted,
  usePersistedPageIds,
} from "../../context/usePersisted";
import { SectionHeader } from "./SectionHeader";
import {
  PAGE_SORTS,
  PINNED_SORTS,
  parsePageSort,
  parsePinnedSort,
} from "./sidebarSort";
import { parentOf } from "../../lib/pageIds";
import { placeTarget } from "./placeTarget";
import { usePlacePages } from "./usePlacePages";
import { shortcutHint } from "../../lib/shortcuts";
import { contextMenuKit, menuContentClass } from "../ui/menu";
import { useProvideHandle } from "../../lib/handle";
import { pageList, type RevealHow } from "./pageList";
import {
  ChevronRightIcon,
  ChevronDownIcon,
  PageIcon,
  PinIcon,
  PlusIcon,
  LockIcon,
  MoreHorizontalIcon,
} from "../icons";
import { usePageRowClick, type SetPageIds } from "./usePageRowClick";
import { useVault } from "../../context/VaultContext";
import { PageMenuItems } from "./PageMenuItems";
import type { PageMetadata } from "../../types/page";

interface FileItemProps {
  page: PageMetadata;
  section: "pinned" | "tree";
  depth: number;
  isSelected: boolean;
  isMultiSelected?: boolean;
  isPinned: boolean;
  isPrivate: boolean;
  onPageClick: (id: string, event: React.MouseEvent) => void;
  onSelectMultiple: (id: string) => void;
  onNewSubPage: (id: string) => void;
  subPagesExpanded?: boolean;
  onToggleSubPages: (id: string) => void;
  dropLine?: PlaceSide;
  canPlace: boolean;
  flash: boolean;
  onFlashed: () => void;
}

const FileItem = memo(function FileItem({
  page,
  section,
  depth,
  isSelected,
  isMultiSelected,
  isPinned,
  isPrivate,
  onPageClick,
  onSelectMultiple,
  onNewSubPage,
  subPagesExpanded,
  onToggleSubPages,
  dropLine,
  canPlace,
  flash,
  onFlashed,
}: FileItemProps) {
  const itemRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!flash || !itemRef.current) return;
    flashRow(itemRef.current);
    onFlashed();
  }, [flash, onFlashed]);
  const handleClick = useCallback(
    (e: React.MouseEvent) => onPageClick(page.id, e),
    [onPageClick, page.id],
  );

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: `${section}:${page.id}`,
    data: { type: "page", id: page.id, title: page.title },
  });

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `drop-${section}:${page.id}`,
    data: {
      path: page.id,
      placeId: canPlace ? page.id : undefined,
    },
  });

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- tabIndex -1 row; keyboard navigation is handled by the tree container, so per-row Enter/Space would double-handle */}
        <div
          ref={(el) => {
            setDragRef(el);
            setDropRef(el);
            itemRef.current = el;
          }}
          {...attributes}
          {...listeners}
          className={`group/row relative flex items-center gap-2 py-[7px] cursor-pointer rounded-md select-none transition-colors data-[state=open]:bg-bg-muted ${
            isDragging
              ? "opacity-40"
              : isOver && !dropLine
                ? "bg-accent/10 ring-1 ring-accent"
                : isSelected
                  ? "bg-bg-muted group-focus/pagelist:ring-1 group-focus/pagelist:ring-text-muted"
                  : isMultiSelected
                    ? "bg-bg-muted"
                    : "hover:bg-bg-muted"
          }`}
          data-tree-row={section === "tree" ? page.id : undefined}
          data-pinned-row={section === "pinned" ? page.id : undefined}
          style={{ paddingLeft: `${depth * 12 + 8}px`, paddingRight: "8px" }}
          onClick={handleClick}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a native button changes click focus (WebKit focuses the tree container instead, showing its focus ring) and makes Space activate the row
          role="button"
          aria-pressed={isMultiSelected}
          aria-expanded={subPagesExpanded}
          tabIndex={-1}
        >
          {dropLine && (
            <span
              data-drop-line={dropLine}
              aria-hidden="true"
              className={`pointer-events-none absolute right-1 h-0.5 rounded-full bg-accent ${
                dropLine === "before" ? "-top-0.5" : "-bottom-0.5"
              }`}
              style={{ left: `${depth * 12 + 8}px` }}
            />
          )}
          {subPagesExpanded !== undefined && (
            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- mouse shortcut inside the row; the row itself carries aria-expanded
            <span
              data-sub-pages-toggle
              aria-hidden="true"
              className="shrink-0 rounded-sm hover:bg-bg-emphasis"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSubPages(page.id);
              }}
            >
              {subPagesExpanded ? (
                <ChevronDownIcon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted/60" />
              ) : (
                <ChevronRightIcon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted/60" />
              )}
            </span>
          )}
          {isPinned ? (
            <PinIcon className="w-4.5 h-4.5 stroke-[1.6] fill-current text-text-muted shrink-0" />
          ) : (
            subPagesExpanded === undefined && (
              <PageIcon className="w-4.5 h-4.5 stroke-[1.6] opacity-50 shrink-0" />
            )
          )}
          <span
            dir="auto"
            title={page.title}
            className="flex-1 min-w-0 text-left text-sm text-text truncate"
          >
            {page.title}
          </span>
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- mouse shortcut for the row menu's New sub-page; hidden from the row's accessible name */}
          <span
            data-new-sub-page
            aria-hidden="true"
            title="New sub-page"
            className="hidden group-hover/row:flex group-data-[state=open]/row:flex shrink-0 rounded-sm hover:bg-bg-emphasis"
            onClick={(e) => {
              e.stopPropagation();
              onNewSubPage(page.id);
            }}
          >
            <PlusIcon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted" />
          </span>
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- mouse shortcut for the row menu, which the keyboard opens with the context menu key */}
          <span
            data-row-menu
            aria-hidden="true"
            title="More"
            className="hidden group-hover/row:flex group-data-[state=open]/row:flex shrink-0 rounded-sm hover:bg-bg-emphasis"
            onClick={(e) => {
              e.stopPropagation();
              const box = e.currentTarget.getBoundingClientRect();
              itemRef.current?.dispatchEvent(
                new MouseEvent("contextmenu", {
                  bubbles: true,
                  clientX: box.left,
                  clientY: box.bottom,
                }),
              );
            }}
          >
            <MoreHorizontalIcon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted" />
          </span>
          {isPrivate && (
            <span data-private-icon className="shrink-0">
              <LockIcon className="w-3.5 h-3.5 stroke-[1.8] text-text-muted" />
            </span>
          )}
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={menuContentClass}>
          <PageMenuItems
            kit={contextMenuKit}
            pageId={page.id}
            title={page.title}
            onNewSubPage={() => onNewSubPage(page.id)}
            onSelectMultiple={() => onSelectMultiple(page.id)}
          />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
});

interface TreeProps {
  onToggleExpand: (id: string) => void;
  selectedPageId: string | null;
  pinnedIds: Set<string>;
  privateIds: Set<string>;
  multiSelectedPageIds: Set<string>;
  onPageClick: (id: string, event: React.MouseEvent) => void;
  onSelectMultiple: (id: string) => void;
  onNewSubPage: (id: string) => void;
  dropLine: { id: string; side: PlaceSide } | null;
  manual: boolean;
  flashing: string | null;
  onFlashed: () => void;
}

interface RowProps extends TreeProps {
  page: PageMetadata;
  section: FileItemProps["section"];
  depth: number;
  subPagesExpanded?: boolean;
}

function Row({ page, section, depth, subPagesExpanded, ...tree }: RowProps) {
  const selecting = tree.multiSelectedPageIds.size > 0;
  const inTree = section === "tree";
  return (
    <FileItem
      page={page}
      section={section}
      depth={depth}
      isSelected={!selecting && tree.selectedPageId === page.id}
      isMultiSelected={
        selecting ? tree.multiSelectedPageIds.has(page.id) : undefined
      }
      isPinned={tree.pinnedIds.has(page.id)}
      isPrivate={tree.privateIds.has(page.id)}
      onPageClick={tree.onPageClick}
      onSelectMultiple={tree.onSelectMultiple}
      onNewSubPage={tree.onNewSubPage}
      subPagesExpanded={subPagesExpanded}
      onToggleSubPages={tree.onToggleExpand}
      dropLine={
        inTree && tree.dropLine?.id === page.id ? tree.dropLine.side : undefined
      }
      canPlace={inTree && (tree.manual || depth > 0)}
      flash={inTree && tree.flashing === page.id}
      onFlashed={tree.onFlashed}
    />
  );
}

function TopLevelDropZone() {
  const { setNodeRef, isOver } = useDroppable({
    id: "drop-top-level",
    data: { path: "" },
  });
  return (
    <div
      ref={setNodeRef}
      className={`flex-1 min-h-12 rounded-md ${isOver ? "bg-accent/10 ring-1 ring-accent" : ""}`}
    />
  );
}

function flashRow(row: HTMLElement) {
  const accent = getComputedStyle(row).getPropertyValue("--color-accent");
  const ring = (amount: number) =>
    `inset 0 0 0 1.5px color-mix(in srgb, ${accent} ${amount}%, transparent)`;
  row.animate([{ boxShadow: ring(70) }, { boxShadow: ring(0) }], {
    duration: 1600,
    easing: "ease-out",
  });
}

const ROW_HEIGHT = 36;

interface PageTreeProps {
  multiSelectedPageIds: Set<string>;
  setMultiSelectedPageIds: SetPageIds;
}

export function PageTree({
  multiSelectedPageIds,
  setMultiSelectedPageIds,
}: PageTreeProps) {
  const {
    pages,
    pinnedIds,
    isLoading,
    selectedPageId,
    selectPage,
    createSubPage,
  } = usePages();
  const { privateIds } = useVault();
  const { pageOrder, pinnedPageIds, pinnedAt } = useSettings().settings;
  const [pageSort, setPageSort] = usePersisted("pageSort", parsePageSort);
  const [pinnedSort, setPinnedSort] = usePersisted(
    "pinnedSort",
    parsePinnedSort,
  );
  const [collapsed, setCollapsed] = usePersisted(
    "collapsedSections",
    savedStrings,
  );
  const pinnedOpen = !collapsed.includes("pinned");
  const pagesOpen = !collapsed.includes("pages");
  const toggleSection = useCallback(
    (section: string) =>
      setCollapsed((prev) =>
        prev.includes(section)
          ? prev.filter((s) => s !== section)
          : [...prev, section],
      ),
    [setCollapsed],
  );

  const [expandedIds, setExpandedIds] = usePersistedPageIds("expandedPages");
  const expanded = useMemo(() => new Set(expandedIds), [expandedIds]);
  const containerRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLElement>(null);

  const built = useMemo(
    () => buildPageTree(pages, pageOrder, pageSort),
    [pages, pageOrder, pageSort],
  );
  const [tree, setTree] = useState(built);
  if (built !== tree && !sameRows(tree, built)) setTree(built);

  const [dropLine, setDropLine] = useState<TreeProps["dropLine"]>(null);
  useDndMonitor({
    onDragMove: (event) => {
      const next = placeTarget(event);
      setDropLine((prev) =>
        prev?.id === next?.id && prev?.side === next?.side ? prev : next,
      );
    },
    onDragEnd: () => setDropLine(null),
    onDragCancel: () => setDropLine(null),
  });

  const place = usePlacePages(tree);

  const pinnedPages = useMemo(
    () => sortPinned(pages, pinnedPageIds, pinnedAt, pinnedSort),
    [pages, pinnedPageIds, pinnedAt, pinnedSort],
  );

  const rows = useMemo(
    () => (pagesOpen ? visibleRows(tree, expanded) : []),
    [tree, expanded, pagesOpen],
  );
  const visibleIds = useMemo(() => rows.map((row) => row.page.id), [rows]);

  const [scrollMargin, setScrollMargin] = useState(0);
  const showsPinned = pinnedPages.length > 0;
  useLayoutEffect(() => {
    const top = treeRef.current?.offsetTop;
    if (top !== undefined) setScrollMargin(top);
  }, [showsPinned, pinnedOpen, pinnedPages.length, pagesOpen, isLoading]);

  // oxlint-disable-next-line react/incompatible-library -- Aether does not run React Compiler, and the virtualizer is only read during render and in callbacks, never passed to memoized children
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => containerRef.current?.parentElement ?? null,
    estimateSize: () => ROW_HEIGHT,
    overscan: 6,
    scrollMargin,
    getItemKey: (index) => rows[index].page.id,
  });

  const handleToggleExpand = useCallback(
    (id: string) => {
      setExpandedIds((prev) =>
        prev.includes(id) ? prev.filter((open) => open !== id) : [...prev, id],
      );
    },
    [setExpandedIds],
  );

  const expand = useCallback(
    (id: string) =>
      setExpandedIds((prev) => {
        const next = new Set(prev);
        for (let page = id; page; page = parentOf(page)) next.add(page);
        return next.size === prev.length ? prev : [...next];
      }),
    [setExpandedIds],
  );

  const [revealing, setRevealing] = useState<
    (RevealHow & { id: string; opened: boolean }) | null
  >(null);
  const [flashing, setFlashing] = useState<string | null>(null);
  const flashed = useCallback(() => setFlashing(null), []);

  const reveal = useCallback(
    (id: string, how: RevealHow) => {
      const parent = parentOf(id);
      let opened = !pagesOpen;
      for (let page = parent; page; page = parentOf(page)) {
        if (!expanded.has(page)) opened = true;
      }
      if (opened) expand(parent);
      if (!pagesOpen) toggleSection("pages");
      setRevealing({ ...how, id, opened });
    },
    [expanded, expand, pagesOpen, toggleSection],
  );

  useLayoutEffect(() => {
    if (!revealing) return;
    setRevealing(null);
    const index = visibleIds.indexOf(revealing.id);
    if (!revealing.scroll || index < 0) return;
    const target = virtualizer.getOffsetForIndex(index, "auto");
    const scrolled = !!target && target[1] !== "auto";
    if (scrolled) virtualizer.scrollToIndex(index, { align: "center" });
    if (revealing.flash === "always" || revealing.opened || scrolled) {
      setFlashing(revealing.id);
    }
  }, [revealing, visibleIds, virtualizer]);

  const handleNewSubPage = useCallback(
    (id: string) => {
      expand(id);
      void createSubPage(id);
    },
    [expand, createSubPage],
  );

  const selectOnly = useCallback(
    (id: string) => setMultiSelectedPageIds(new Set([id])),
    [setMultiSelectedPageIds],
  );

  const handlePageClick = usePageRowClick(
    visibleIds,
    multiSelectedPageIds.size > 0,
    setMultiSelectedPageIds,
  );

  const step = useCallback(
    (delta: 1 | -1) => {
      if (visibleIds.length === 0) return;
      const at = selectedPageId ? visibleIds.indexOf(selectedPageId) : -1;
      const next =
        at < 0 && delta < 0
          ? visibleIds.length - 1
          : (at + delta + visibleIds.length) % visibleIds.length;
      void selectPage(visibleIds[next]);
      virtualizer.scrollToIndex(next, { align: "auto" });
    },
    [visibleIds, selectedPageId, selectPage, virtualizer],
  );

  const listHandle = useMemo(
    () => ({
      step: (delta: 1 | -1) => {
        step(delta);
        containerRef.current?.focus();
      },
      focus: () => containerRef.current?.focus(),
      blur: () => containerRef.current?.blur(),
      hasFocus: () => !!containerRef.current?.contains(document.activeElement),
      contains: (node: Node) => !!containerRef.current?.contains(node),
      expand,
      reveal,
      place,
    }),
    [step, expand, reveal, place],
  );
  useProvideHandle(pageList, listHandle);

  const treeProps: TreeProps = {
    onToggleExpand: handleToggleExpand,
    selectedPageId,
    pinnedIds,
    privateIds,
    multiSelectedPageIds,
    onPageClick: handlePageClick,
    onSelectMultiple: selectOnly,
    onNewSubPage: handleNewSubPage,
    dropLine,
    manual: pageSort.by === "manual",
    flashing,
    onFlashed: flashed,
  };

  if (isLoading && pages.length === 0) {
    return (
      <div className="p-4 text-center text-text-muted select-none">
        Loading...
      </div>
    );
  }

  if (pages.length === 0) {
    return (
      <div className="p-4 text-center text-sm text-text-muted select-none">
        No pages yet. Press {shortcutHint("newPage")} or click + to create one.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard focus target for tree navigation: the app's stepPages, focusEditor, and leavePageList actions take its keys
      tabIndex={0}
      data-page-list
      className="group/pagelist relative flex flex-col min-h-full p-1.5 outline-none"
    >
      {showsPinned && (
        <div className="flex flex-col gap-0.5 pb-3">
          <SectionHeader
            label="Pinned"
            open={pinnedOpen}
            onToggle={() => toggleSection("pinned")}
            sortLabel="Sort pinned pages"
            options={PINNED_SORTS}
            sort={pinnedSort}
            onSort={setPinnedSort}
          />
          {pinnedOpen && (
            <section aria-label="Pinned" className="flex flex-col gap-0.5">
              {pinnedPages.map((page) => (
                <Row
                  key={page.id}
                  page={page}
                  section="pinned"
                  depth={0}
                  {...treeProps}
                />
              ))}
            </section>
          )}
        </div>
      )}
      <div className="flex flex-col">
        <SectionHeader
          label="Pages"
          open={pagesOpen}
          onToggle={() => toggleSection("pages")}
          sortLabel="Sort pages"
          options={PAGE_SORTS}
          sort={pageSort}
          onSort={setPageSort}
        />
        <section
          ref={treeRef}
          aria-label="Pages"
          data-page-tree
          className="relative"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const { page, depth, open } = rows[item.index];
            return (
              <div
                key={item.key}
                className="absolute top-0 left-0 w-full pb-0.5"
                style={{
                  height: ROW_HEIGHT,
                  transform: `translateY(${item.start - scrollMargin}px)`,
                }}
              >
                <Row
                  page={page}
                  section="tree"
                  depth={depth}
                  subPagesExpanded={open}
                  {...treeProps}
                />
              </div>
            );
          })}
        </section>
      </div>
      <TopLevelDropZone />
    </div>
  );
}
