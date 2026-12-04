import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  memo,
} from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { useDroppable, useDraggable, useDndMonitor } from "@dnd-kit/core";
import { usePages } from "../../context/PagesContext";
import { useSettings } from "../../context/SettingsContext";
import {
  buildPageTree,
  sameRows,
  visiblePageIds,
  type PageNode,
  type PlaceSide,
} from "../../lib/pageTree";
import { savedStrings, usePersisted } from "../../context/usePersisted";
import { parentOf } from "../../lib/pageIds";
import { placeTarget } from "./placeTarget";
import { usePlacePages } from "./usePlacePages";
import { onPageEvent } from "../../lib/pageEvents";
import { shortcutHint } from "../../lib/shortcuts";
import { menuItemClass, menuSeparatorClass } from "../ui/menu";
import { useProvideHandle } from "../../lib/handle";
import { pageList } from "./pageList";
import { confirmDeletePages } from "./DeletePagesDialog";
import { openMovePicker } from "./MovePageDialog";
import {
  ChevronRightIcon,
  ChevronDownIcon,
  AddPageIcon,
  TrashIcon,
  PageIcon,
  PinIcon,
  PlusIcon,
  CopyIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  LockIcon,
  CheckSquareIcon,
  MoreHorizontalIcon,
} from "../icons";
import { usePageRowClick, type SetPageIds } from "./usePageRowClick";
import { useVault } from "../../context/VaultContext";
import { PrivacyMenuItem } from "../vault/PrivacyMenuItem";
import { copyPagePath } from "./copyPagePath";
import type { PageMetadata } from "../../types/page";

const parseExpanded = (saved: unknown) => new Set(savedStrings(saved));
const savedExpanded = (expanded: Set<string>) => [...expanded];

interface FileItemProps {
  page: PageMetadata;
  /** Pinned rows repeat tree rows, so drag and drop ids need their own scope. */
  section: "pinned" | "tree";
  depth: number;
  isSelected: boolean;
  /** Set only in selection mode: whether the row is selected. */
  isMultiSelected?: boolean;
  isPinned: boolean;
  isPrivate: boolean;
  onPageClick: (id: string, event: React.MouseEvent) => void;
  onSelectMultiple: (id: string) => void;
  onPin: (id: string) => Promise<boolean>;
  onUnpin: (id: string) => Promise<boolean>;
  onDuplicate: (id: string) => Promise<boolean>;
  onMoveToParent: (id: string, parentId: string) => Promise<boolean>;
  onNewSubPage: (id: string) => void;
  /** Set only for a page with sub-pages: whether they are shown. */
  subPagesExpanded?: boolean;
  onToggleSubPages: (id: string) => void;
  /** Set while a dragged page would be placed on this side of the row. */
  dropLine?: PlaceSide;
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
  onPin,
  onUnpin,
  onDuplicate,
  onMoveToParent,
  onNewSubPage,
  subPagesExpanded,
  onToggleSubPages,
  dropLine,
}: FileItemProps) {
  const itemRef = useRef<HTMLDivElement>(null);
  const handleClick = useCallback(
    (e: React.MouseEvent) => onPageClick(page.id, e),
    [onPageClick, page.id],
  );

  const parentId = parentOf(page.id);

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: `${section}:${page.id}`,
    data: { type: "page", id: page.id, title: page.title },
  });

  // Dropping onto a page makes the dropped page its sub-page. Near the
  // edges of a tree row it goes next to the page instead (`placeId`).
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `drop-${section}:${page.id}`,
    data: {
      path: page.id,
      placeId: section === "tree" ? page.id : undefined,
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
          style={{ paddingLeft: `${depth * 12 + 8}px`, paddingRight: "8px" }}
          onClick={handleClick}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a native button changes click focus (WebKit focuses the tree container instead, showing its focus ring) and makes Space activate the row
          role="button"
          aria-pressed={isMultiSelected}
          aria-expanded={subPagesExpanded}
          tabIndex={-1}
        >
          {dropLine && (
            // In the 2px gap between rows, from where this row's icon starts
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
          {/* dir="auto" keeps the start of a right-to-left title in view when it truncates */}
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
              // Radix opens its context menu only from a contextmenu event, so
              // the ... sends one from its own bottom-left corner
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
        <ContextMenu.Content className="min-w-44 bg-bg border border-border rounded-md shadow-lg py-1 z-50">
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => onNewSubPage(page.id)}
          >
            <AddPageIcon className="w-4 h-4 stroke-[1.6]" />
            New sub-page
          </ContextMenu.Item>
          <ContextMenu.Separator className={menuSeparatorClass} />
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => void (isPinned ? onUnpin : onPin)(page.id)}
          >
            <PinIcon className="w-4 h-4 stroke-[1.6]" />
            {isPinned ? "Unpin" : "Pin"}
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => void onDuplicate(page.id)}
          >
            <CopyIcon className="w-4 h-4 stroke-[1.6]" />
            Duplicate
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => void copyPagePath(page.id)}
          >
            <CopyIcon className="w-4 h-4 stroke-[1.6]" />
            Copy file path
          </ContextMenu.Item>
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => onSelectMultiple(page.id)}
          >
            <CheckSquareIcon className="w-4 h-4 stroke-[1.6]" />
            Select multiple
          </ContextMenu.Item>
          <ContextMenu.Separator className={menuSeparatorClass} />
          <PrivacyMenuItem
            id={page.id}
            title={page.title}
            className={menuItemClass}
          />
          <ContextMenu.Separator className={menuSeparatorClass} />
          <ContextMenu.Item
            className={menuItemClass}
            onSelect={() => openMovePicker([page.id])}
          >
            <ArrowRightIcon className="w-4 h-4 stroke-[1.6]" />
            Move to...
          </ContextMenu.Item>
          {parentId && (
            <ContextMenu.Item
              className={menuItemClass}
              onSelect={() => void onMoveToParent(page.id, parentOf(parentId))}
            >
              <ArrowUpIcon className="w-4 h-4 stroke-[1.6]" />
              Move to parent page
            </ContextMenu.Item>
          )}
          <ContextMenu.Separator className={menuSeparatorClass} />
          <ContextMenu.Item
            className={
              menuItemClass +
              " text-red-500 hover:text-red-500 focus:text-red-500"
            }
            onSelect={() => void confirmDeletePages([page.id])}
          >
            <TrashIcon className="w-4 h-4 stroke-[1.6]" />
            Delete
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
});

/** What every row of the tree, and of Pinned, needs. */
interface TreeProps {
  onToggleExpand: (id: string) => void;
  selectedPageId: string | null;
  pinnedIds: Set<string>;
  privateIds: Set<string>;
  multiSelectedPageIds: Set<string>;
  onPageClick: (id: string, event: React.MouseEvent) => void;
  onSelectMultiple: (id: string) => void;
  onNewSubPage: (id: string) => void;
  onPinPage: (id: string) => Promise<boolean>;
  onUnpinPage: (id: string) => Promise<boolean>;
  onDuplicatePage: (id: string) => Promise<boolean>;
  onMovePageToParent: (id: string, parentId: string) => Promise<boolean>;
  /** The tree row a dragged page would be placed next to, if any. */
  dropLine: { id: string; side: PlaceSide } | null;
}

interface RowProps extends TreeProps {
  page: PageMetadata;
  section: FileItemProps["section"];
  depth: number;
  subPagesExpanded?: boolean;
}

function Row({ page, section, depth, subPagesExpanded, ...tree }: RowProps) {
  const selecting = tree.multiSelectedPageIds.size > 0;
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
      onPin={tree.onPinPage}
      onUnpin={tree.onUnpinPage}
      onDuplicate={tree.onDuplicatePage}
      onMoveToParent={tree.onMovePageToParent}
      onNewSubPage={tree.onNewSubPage}
      subPagesExpanded={subPagesExpanded}
      onToggleSubPages={tree.onToggleExpand}
      dropLine={
        section === "tree" && tree.dropLine?.id === page.id
          ? tree.dropLine.side
          : undefined
      }
    />
  );
}

/** Whether every page `nodes` shows, down through expanded ones, is expanded in both sets or in neither. */
function sameExpansion(
  nodes: PageNode[],
  a: Set<string>,
  b: Set<string>,
): boolean {
  return nodes.every(({ page, children }) => {
    if (children.length === 0) return true;
    const open = a.has(page.id);
    return open === b.has(page.id) && (!open || sameExpansion(children, a, b));
  });
}

type PageRowsProps = TreeProps & {
  nodes: PageNode[];
  depth: number;
  /** Pages whose sub-pages show. */
  expanded: Set<string>;
};

/** Page rows at `depth`, each followed by its sub-pages while expanded. */
function PageLevel({ nodes, depth, expanded, ...tree }: PageRowsProps) {
  return nodes.map(({ page, children }) => {
    const open = children.length > 0 ? expanded.has(page.id) : undefined;
    return (
      <Fragment key={page.id}>
        <Row
          page={page}
          section="tree"
          depth={depth}
          subPagesExpanded={open}
          {...tree}
        />
        {open && (
          <PageRows
            nodes={children}
            depth={depth + 1}
            expanded={expanded}
            {...tree}
          />
        )}
      </Fragment>
    );
  });
}

// Sub-levels render through the memo too, not PageLevel directly
const PageRows = memo(
  PageLevel,
  // Expanding or collapsing a page re-renders only the levels that show it,
  // not all of a large tree's rows
  ({ expanded: before, ...prev }, { expanded: after, ...next }) => {
    const prevProps = new Map(Object.entries(prev));
    return (
      Object.entries(next).every(([key, value]) =>
        Object.is(prevProps.get(key), value),
      ) && sameExpansion(next.nodes, before, after)
    );
  },
);

/**
 * Dropping a page on the empty space below the tree moves it to the top level.
 * It is at least as tall as the floating Settings button the footer shows
 * without git, so the last row scrolls clear of it.
 */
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
    pinPage,
    unpinPage,
    duplicatePage,
    movePage,
  } = usePages();
  const { privateIds } = useVault();
  const { pageOrder } = useSettings().settings;

  // Pages whose sub-pages show. Only the user expands a page, so opening a
  // page from elsewhere leaves the tree as it was.
  const [expanded, setExpanded] = usePersisted(
    "expandedPages",
    parseExpanded,
    savedExpanded,
  );
  const containerRef = useRef<HTMLDivElement>(null);

  // A renamed or moved page stays expanded
  useEffect(
    () =>
      onPageEvent((event) => {
        if (event.type !== "moved") return;
        setExpanded((prev) => new Set([...prev].map(event.newIdOf)));
      }),
    [setExpanded],
  );

  const built = useMemo(
    () => buildPageTree(pages, pageOrder),
    [pages, pageOrder],
  );
  // Every save lists the pages again with a new preview and modified time,
  // which no row shows. Keeping the tree then lets the memoized rows skip
  // re-rendering, which took over 200 ms in a 1,320-page workspace.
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

  const pinnedPages = useMemo(() => {
    const byId = new Map(pages.map((page) => [page.id, page]));
    return [...pinnedIds].flatMap((id) => byId.get(id) ?? []);
  }, [pages, pinnedIds]);

  const handleToggleExpand = useCallback(
    (id: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    },
    [setExpanded],
  );

  const expand = useCallback(
    (id: string) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        for (let page = id; page; page = parentOf(page)) next.add(page);
        return next.size === prev.size ? prev : next;
      }),
    [setExpanded],
  );

  // A sub-page made from a row shows under it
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

  // Visible rows in order, for keyboard navigation and Shift+click ranges
  const visibleIds = useMemo(
    () => visiblePageIds(tree, expanded),
    [tree, expanded],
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
      const id = visibleIds[next];
      void selectPage(id);
      // The tree scrolls only to keep up with its own keys
      containerRef.current
        ?.querySelector(`[data-tree-row="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    },
    [visibleIds, selectedPageId, selectPage],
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
      place,
    }),
    [step, expand, place],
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
    onPinPage: pinPage,
    onUnpinPage: unpinPage,
    onDuplicatePage: duplicatePage,
    onMovePageToParent: movePage,
    dropLine,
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
      className="group/pagelist flex flex-col min-h-full p-1.5 outline-none"
    >
      {pinnedPages.length > 0 && (
        <section
          aria-label="Pinned"
          className="flex flex-col gap-0.5 pb-1.5 mb-1.5 border-b border-border"
        >
          <div className="px-2 py-1 text-xs font-medium text-text-muted">
            Pinned
          </div>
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
      <div data-page-tree className="flex flex-col gap-0.5">
        <PageRows nodes={tree} depth={0} expanded={expanded} {...treeProps} />
      </div>
      <TopLevelDropZone />
    </div>
  );
}
