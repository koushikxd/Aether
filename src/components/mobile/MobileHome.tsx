import {
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type DragMoveEvent,
  type Modifier,
} from "@dnd-kit/core";
import { getEventCoordinates } from "@dnd-kit/utilities";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { useSettings } from "../../context/SettingsContext";
import { usePageSearch } from "../pages/usePageSearch";
import { useRankedPages } from "../pages/useRankedPages";
import { parentTrail } from "../../lib/pageIds";
import {
  buildPageTree,
  sortPinned,
  type PageNode,
  type PlaceSide,
} from "../../lib/pageTree";
import { savedStrings, usePersisted } from "../../context/usePersisted";
import { SectionHeader } from "../pages/SectionHeader";
import {
  PAGE_SORTS,
  PINNED_SORTS,
  parsePageSort,
  parsePinnedSort,
} from "../pages/sidebarSort";
import { placeTarget } from "../pages/placeTarget";
import { usePlacePages } from "../pages/usePlacePages";
import { Input } from "../ui";
import { PageIcon, PlusIcon, SearchIcon, SettingsIcon } from "../icons";
import { AppBarButton } from "./AppBarButton";
import { PageRow } from "./PageRow";
import { slideTo } from "./screenSlide";
import { useKeyboardInset } from "./useKeyboardInset";

const HOLD_MS = 250;
const HOLD_TOLERANCE_PX = 8;

const ABOVE_FINGER: Modifier = ({
  transform,
  activatorEvent,
  activeNodeRect,
  overlayNodeRect,
}) => {
  const finger = activatorEvent && getEventCoordinates(activatorEvent);
  return finger && activeNodeRect
    ? {
        ...transform,
        y:
          transform.y +
          finger.y -
          activeNodeRect.top -
          (overlayNodeRect?.height ?? 0) -
          24,
      }
    : transform;
};

const placeAt = (event: DragMoveEvent) => placeTarget(event, 0.5);

const TITLE_MATCHES = 10;
const TEXT_MATCHES = 5;

function nodesById(tree: PageNode[]): Map<string, PageNode> {
  const byId = new Map<string, PageNode>();
  const walk = (nodes: PageNode[]) => {
    for (const node of nodes) {
      byId.set(node.page.id, node);
      walk(node.children);
    }
  };
  walk(tree);
  return byId;
}

export function MobileHome({
  onOpenSettings,
  syncStatus,
  syncButton,
  expandedIds,
  setExpandedIds,
}: {
  onOpenSettings: () => void;
  syncStatus: ReactNode;
  syncButton: ReactNode;
  expandedIds: string[];
  setExpandedIds: Dispatch<SetStateAction<string[]>>;
}) {
  const { pages } = usePagesData();
  const { pageOrder, pinnedPageIds, pinnedAt } = useSettings().settings;
  const { selectPage, notePick, createPage } = usePagesActions();
  const [pageSort, setPageSort] = usePersisted("pageSort", parsePageSort);
  const [pinnedSort, setPinnedSort] = usePersisted(
    "pinnedSort",
    parsePinnedSort,
  );
  const [collapsed, setCollapsed] = usePersisted(
    "collapsedSections",
    savedStrings,
  );
  const toggleSection = (section: string) =>
    setCollapsed((prev) =>
      prev.includes(section)
        ? prev.filter((s) => s !== section)
        : [...prev, section],
    );
  const manual = pageSort.by === "manual";
  const sensors = useSensors(
    useSensor(TouchSensor, {
      activationConstraint: { delay: HOLD_MS, tolerance: HOLD_TOLERANCE_PX },
    }),
  );
  const [dragged, setDragged] = useState<PageNode | null>(null);
  const [dropLine, setDropLine] = useState<{
    id: string;
    side: PlaceSide;
  } | null>(null);
  const expanded = useMemo(() => new Set(expandedIds), [expandedIds]);
  const keyboard = useKeyboardInset();
  const [query, setQuery] = useState("");
  const search = usePageSearch(query);
  const trimmed = query.trim();
  const ranked = useRankedPages(!!trimmed, trimmed, TITLE_MATCHES);

  const { pinned, topLevel, nodes } = useMemo(() => {
    const tree = buildPageTree(pages, pageOrder, pageSort);
    const byId = nodesById(tree);
    return {
      pinned: sortPinned(pages, pinnedPageIds, pinnedAt, pinnedSort).flatMap(
        (page) => byId.get(page.id) ?? [],
      ),
      topLevel: tree,
      nodes: byId,
    };
  }, [pages, pageOrder, pageSort, pinnedPageIds, pinnedAt, pinnedSort]);
  const place = usePlacePages(topLevel);

  const endDrag = () => {
    setDragged(null);
    setDropLine(null);
  };

  const toggle = (id: string) =>
    setExpandedIds((current) =>
      current.includes(id)
        ? current.filter((open) => open !== id)
        : [...current, id],
    );

  const openPage = (id: string) => {
    if (trimmed) notePick(id, trimmed);
    slideTo(id);
    void selectPage(id);
  };
  const shown = search?.query === trimmed ? search : null;
  const titled = ranked ?? [];
  const titledIds = new Set(titled.map((page) => page.id));
  const results = shown && [
    ...titled,
    ...shown.results
      .filter((page) => !titledIds.has(page.id))
      .slice(0, TEXT_MATCHES),
  ];

  const treeRow = (
    node: PageNode,
    depth: number,
    drags: boolean,
    detail?: string,
    childDrags = drags,
  ) => {
    const { id, title } = node.page;
    const open = node.children.length > 0 && expanded.has(id);
    return (
      <PageRow
        key={id}
        title={title}
        detail={detail}
        depth={depth}
        onOpen={() => openPage(id)}
        drag={
          drags
            ? {
                id,
                dropLine: dropLine?.id === id ? dropLine.side : undefined,
              }
            : undefined
        }
        subPages={
          node.children.length > 0
            ? { expanded: open, onToggle: () => toggle(id) }
            : undefined
        }
      >
        {open && (
          <ul>
            {node.children.map((child) =>
              treeRow(child, depth + 1, childDrags),
            )}
          </ul>
        )}
      </PageRow>
    );
  };

  return (
    <div className="h-full flex flex-col">
      <header className="min-h-18 shrink-0 flex items-center gap-1 pl-5 pr-1">
        <div className="flex-1 min-w-0 flex flex-col items-start [&>*]:max-w-full">
          <h1 className="truncate text-[22px] leading-7 font-medium tracking-[-0.01em]">
            Aether
          </h1>
          {syncStatus}
        </div>
        {syncButton}
        <AppBarButton aria-label="Settings" onClick={onOpenSettings}>
          <SettingsIcon className="w-5.5 h-5.5 stroke-[1.5]" />
        </AppBarButton>
      </header>

      <div
        className="flex-1 overflow-y-auto overscroll-contain pb-[calc(6rem+env(safe-area-inset-bottom,0px))]"
        style={keyboard ? { paddingBottom: keyboard + 96 } : undefined}
      >
        {trimmed ? (
          shown &&
          results &&
          (shown.error ? (
            <p role="alert" className="px-5 py-4 text-sm text-text-muted">
              {shown.error}
            </p>
          ) : results.length === 0 ? (
            <p className="px-5 py-4 text-sm text-text-muted">
              No pages match "{shown.query}".
            </p>
          ) : (
            <ul aria-label="Search results" className="mt-2">
              {results.map((result) => (
                <PageRow
                  key={result.id}
                  title={result.title}
                  detail={result.preview}
                  onOpen={() => openPage(result.id)}
                />
              ))}
            </ul>
          ))
        ) : (
          <>
            {pinned.length > 0 && (
              <section>
                <SectionHeader
                  touch
                  label="Pinned"
                  open={!collapsed.includes("pinned")}
                  onToggle={() => toggleSection("pinned")}
                  sortLabel="Sort pinned pages"
                  options={PINNED_SORTS}
                  sort={pinnedSort}
                  onSort={setPinnedSort}
                />
                {!collapsed.includes("pinned") && (
                  <ul aria-label="Pinned">
                    {pinned.map((node) =>
                      treeRow(
                        node,
                        0,
                        false,
                        parentTrail(node.page.id) || undefined,
                      ),
                    )}
                  </ul>
                )}
              </section>
            )}

            <section>
              <SectionHeader
                touch
                label="Pages"
                open={!collapsed.includes("pages")}
                onToggle={() => toggleSection("pages")}
                sortLabel="Sort pages"
                options={PAGE_SORTS}
                sort={pageSort}
                onSort={setPageSort}
              />
              {collapsed.includes("pages") ? null : topLevel.length === 0 ? (
                <p className="px-5 py-2 text-sm text-text-muted">
                  No pages yet. Select + to create one.
                </p>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={pointerWithin}
                  onDragStart={({ active }) =>
                    setDragged(nodes.get(String(active.id)) ?? null)
                  }
                  onDragMove={(event) => {
                    const next = placeAt(event);
                    setDropLine((prev) =>
                      prev?.id === next?.id && prev?.side === next?.side
                        ? prev
                        : next,
                    );
                  }}
                  onDragEnd={(event) => {
                    const target = placeAt(event);
                    endDrag();
                    if (target) {
                      void place(
                        [String(event.active.id)],
                        target.id,
                        target.side,
                      );
                    }
                  }}
                  onDragCancel={endDrag}
                >
                  <ul aria-label="Pages">
                    {topLevel.map((node) =>
                      treeRow(node, 0, manual, undefined, true),
                    )}
                  </ul>
                  <DragOverlay modifiers={[ABOVE_FINGER]} dropAnimation={null}>
                    {dragged && (
                      <div className="mx-4 flex items-center gap-3 px-4 min-h-12 rounded-xl bg-bg border border-border shadow-lg">
                        <PageIcon className="shrink-0 w-5 h-5 stroke-[1.5] text-text-muted" />
                        <span
                          dir="auto"
                          className="truncate text-base text-text"
                        >
                          {dragged.page.title}
                        </span>
                      </div>
                    )}
                  </DragOverlay>
                </DndContext>
              )}
            </section>
          </>
        )}
      </div>

      <div
        className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-3 px-4 pt-6 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-linear-to-t from-bg from-60% to-transparent"
        style={keyboard ? { paddingBottom: keyboard + 16 } : undefined}
      >
        <div className="relative flex-1 min-w-0">
          <SearchIcon className="absolute left-4.5 top-1/2 -translate-y-1/2 w-5 h-5 stroke-[1.6] text-text-muted pointer-events-none" />
          <Input
            type="search"
            aria-label="Search pages"
            placeholder="Search pages"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-14 rounded-full border-0 bg-bg-muted pl-12 pr-4 text-base"
          />
        </div>
        <button
          type="button"
          aria-label="New page"
          onClick={() => {
            slideTo(null);
            void createPage();
          }}
          className="shrink-0 size-14 flex items-center justify-center rounded-full bg-accent text-text-inverse shadow-lg transition-transform duration-100 ease-out active:scale-[0.96] cursor-pointer"
        >
          <PlusIcon className="w-6 h-6 stroke-2" />
        </button>
      </div>
    </div>
  );
}
