import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useGit } from "../../context/GitContext";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { searchPages, type SearchResult } from "../../services/pages";
import { errorMessage } from "../../lib/errors";
import { parentOf, parentTrail } from "../../lib/pageIds";
import { Input } from "../ui";
import { PlusIcon, SearchIcon, SettingsIcon } from "../icons";
import { AppBarButton } from "./AppBarButton";
import { PageRow } from "./PageRow";
import { slideTo } from "./screenSlide";

// Long enough to skip the keystrokes of a word typed on a phone
const SEARCH_DELAY_MS = 200;

/** "notes" for https://github.com/me/notes.git or git@github.com:me/notes.git. */
function repoName(url: string): string | undefined {
  return url
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .split(/[/:]/)
    .pop();
}

interface Search {
  query: string;
  results: SearchResult[];
  error: string | null;
}

/** The phone's start: search, pinned pages, and the top-level pages. */
export function MobileHome({
  onOpenSettings,
  syncStatus,
}: {
  onOpenSettings: () => void;
  syncStatus: ReactNode;
}) {
  const { pages, pinnedIds } = usePagesData();
  const { selectPage, createPage } = usePagesActions();
  const remoteUrl = useGit().status?.remoteUrl;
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
          const message = errorMessage(error, "Search failed");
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
    const byId = new Map(pages.map((page) => [page.id, page]));
    const roots = pages.filter((page) => !parentOf(page.id));
    roots.sort((a, b) => b.modified - a.modified);
    return {
      pinned: [...pinnedIds].flatMap((id) => byId.get(id) ?? []),
      topLevel: roots,
    };
  }, [pages, pinnedIds]);

  const open = (id: string) => {
    slideTo(id);
    void selectPage(id);
  };
  const shown = search?.query === trimmed ? search : null;
  const sectionTitle = "px-5 pt-5 pb-1 text-sm font-medium text-text-muted";

  return (
    <div className="h-full flex flex-col">
      <header className="h-16 shrink-0 flex items-center gap-1 pl-5 pr-1">
        <h1 className="flex-1 min-w-0 truncate text-[22px] font-medium tracking-[-0.01em]">
          {(remoteUrl && repoName(remoteUrl)) || "Aether"}
        </h1>
        {syncStatus}
        <AppBarButton aria-label="Settings" onClick={onOpenSettings}>
          <SettingsIcon className="w-5.5 h-5.5 stroke-[1.5]" />
        </AppBarButton>
      </header>

      <div className="shrink-0 relative px-4 pb-2">
        <SearchIcon className="absolute left-8 top-3.5 w-5 h-5 stroke-[1.6] text-text-muted pointer-events-none" />
        <Input
          type="search"
          aria-label="Search pages"
          placeholder="Search pages"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-12 rounded-full border-0 bg-bg-muted pl-12 pr-4 text-base"
        />
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">
        {trimmed ? (
          shown &&
          (shown.error ? (
            <p role="alert" className="px-5 py-4 text-sm text-text-muted">
              {shown.error}
            </p>
          ) : shown.results.length === 0 ? (
            <p className="px-5 py-4 text-sm text-text-muted">No pages match.</p>
          ) : (
            <ul aria-label="Search results" className="mt-2">
              {shown.results.map((result) => (
                <PageRow
                  key={result.id}
                  title={result.title}
                  detail={result.preview}
                  onOpen={() => open(result.id)}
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
                  {pinned.map((page) => (
                    <PageRow
                      key={page.id}
                      title={page.title}
                      detail={parentTrail(page.id) || undefined}
                      onOpen={() => open(page.id)}
                    />
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h2 className={sectionTitle}>Pages</h2>
              {topLevel.length === 0 ? (
                <p className="px-5 py-2 text-sm text-text-muted">
                  No pages yet.
                </p>
              ) : (
                <ul aria-label="Pages">
                  {topLevel.map((page) => (
                    <PageRow
                      key={page.id}
                      title={page.title}
                      onOpen={() => open(page.id)}
                    />
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <button
        type="button"
        aria-label="New page"
        onClick={() => {
          slideTo(null);
          void createPage();
        }}
        className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-10 size-14 flex items-center justify-center rounded-2xl bg-accent text-text-inverse shadow-lg transition-transform duration-100 ease-out active:scale-[0.97] cursor-pointer"
      >
        <PlusIcon className="w-6 h-6 stroke-2" />
      </button>
    </div>
  );
}
