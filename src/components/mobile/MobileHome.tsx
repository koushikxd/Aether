import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { savedStrings, usePersisted } from "../../context/usePersisted";
import { searchPages, type SearchResult } from "../../services/pages";
import { errorMessage } from "../../lib/errors";
import { parentTrail } from "../../lib/pageIds";
import { buildPageTree, type PageNode } from "../../lib/pageTree";
import { Input } from "../ui";
import { PlusIcon, SearchIcon, SettingsIcon } from "../icons";
import { AppBarButton } from "./AppBarButton";
import { PageRow } from "./PageRow";
import { slideTo } from "./screenSlide";
import { useKeyboardInset } from "./useKeyboardInset";

// Long enough to skip the keystrokes of a word typed on a phone
const SEARCH_DELAY_MS = 200;

const parseExpanded = (saved: unknown) => new Set(savedStrings(saved));
const savedExpanded = (expanded: Set<string>) => [...expanded];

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

interface Search {
  query: string;
  results: SearchResult[];
  error: string | null;
}

/** The phone's start: pinned pages and the page tree, with search and New page at the bottom. */
export function MobileHome({
  onOpenSettings,
  syncStatus,
  syncButton,
}: {
  onOpenSettings: () => void;
  syncStatus: ReactNode;
  syncButton: ReactNode;
}) {
  const { pages, pinnedIds } = usePagesData();
  const { selectPage, createPage } = usePagesActions();
  // Collapsed by default, unlike desktop's tree: a phone shows few rows
  const [expanded, setExpanded] = usePersisted(
    "mobile-expanded",
    parseExpanded,
    savedExpanded,
  );
  const keyboard = useKeyboardInset();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (!trimmed) return undefined;
    // A response for an older query must not replace newer results
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const results = await searchPages(trimmed);
        if (current) setSearch({ query: trimmed, results, error: null });
      } catch (error) {
        if (current) {
          const message = errorMessage(
            error,
            "Could not search pages. Try again.",
          );
          setSearch({ query: trimmed, results: [], error: message });
        }
      }
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [trimmed]);

  const { pinned, topLevel } = useMemo(() => {
    const tree = buildPageTree(pages);
    const byId = nodesById(tree);
    return {
      pinned: [...pinnedIds].flatMap((id) => byId.get(id) ?? []),
      topLevel: tree,
    };
  }, [pages, pinnedIds]);

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const openPage = (id: string) => {
    slideTo(id);
    void selectPage(id);
  };
  const shown = search?.query === trimmed ? search : null;

  const treeRow = (node: PageNode, depth: number, detail?: string) => {
    const { id, title } = node.page;
    const open = node.children.length > 0 && expanded.has(id);
    return (
      <PageRow
        key={id}
        title={title}
        detail={detail}
        depth={depth}
        onOpen={() => openPage(id)}
        subPages={
          node.children.length > 0
            ? { expanded: open, onToggle: () => toggle(id) }
            : undefined
        }
      >
        {open && (
          <ul>{node.children.map((child) => treeRow(child, depth + 1))}</ul>
        )}
      </PageRow>
    );
  };
  const sectionTitle = "px-5 pt-4 pb-1 text-[13px] font-medium text-text-muted";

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
          (shown.error ? (
            <p role="alert" className="px-5 py-4 text-sm text-text-muted">
              {shown.error}
            </p>
          ) : shown.results.length === 0 ? (
            <p className="px-5 py-4 text-sm text-text-muted">
              No pages match "{shown.query}".
            </p>
          ) : (
            <ul aria-label="Search results" className="mt-2">
              {shown.results.map((result) => (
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
                <h2 className={sectionTitle}>Pinned</h2>
                <ul aria-label="Pinned">
                  {pinned.map((node) =>
                    treeRow(node, 0, parentTrail(node.page.id) || undefined),
                  )}
                </ul>
              </section>
            )}

            <section>
              <h2 className={sectionTitle}>Pages</h2>
              {topLevel.length === 0 ? (
                <p className="px-5 py-2 text-sm text-text-muted">
                  No pages yet. Select + to create one.
                </p>
              ) : (
                <ul aria-label="Pages">
                  {topLevel.map((node) => treeRow(node, 0))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      {/* Under the thumb, and above the keyboard while it is up. The list
          fades out under it. */}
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
