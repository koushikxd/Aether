import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { searchPages, type SearchResult } from "../../services/pages";
import { errorMessage } from "../../lib/errors";
import { leafOf, parentOf, parentTrail } from "../../lib/pageIds";
import { IconButton, Input } from "../ui";
import { PlusIcon, SettingsIcon } from "../icons";
import { PageRow } from "./PageRow";

// Long enough to skip the keystrokes of a word typed on a phone
const SEARCH_DELAY_MS = 200;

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
  const { pages, pinnedIds, workspace } = usePagesData();
  const { selectPage, createPage } = usePagesActions();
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

  const open = (id: string) => void selectPage(id);
  const shown = search?.query === trimmed ? search : null;

  return (
    <div className="h-full flex flex-col">
      <header className="h-12 shrink-0 flex items-center justify-between pl-5 pr-2">
        <h1 className="text-base font-medium truncate">
          {workspace && leafOf(workspace)}
        </h1>
        <div className="flex min-w-0 items-center">
          {syncStatus}
          <IconButton size="xl" aria-label="Settings" onClick={onOpenSettings}>
            <SettingsIcon className="w-5 h-5 stroke-[1.5]" />
          </IconButton>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 pb-8">
        <Input
          type="search"
          aria-label="Search pages"
          placeholder="Search pages"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-11 text-base"
        />

        {trimmed ? (
          shown &&
          (shown.error ? (
            <p role="alert" className="px-3 py-4 text-sm text-text-muted">
              {shown.error}
            </p>
          ) : shown.results.length === 0 ? (
            <p className="px-3 py-4 text-sm text-text-muted">No pages match.</p>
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
            <button
              type="button"
              onClick={() => void createPage()}
              className="mt-2 w-full min-h-12 flex items-center gap-3 px-3 rounded-lg text-[15px] text-text active:bg-bg-muted cursor-pointer"
            >
              <PlusIcon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted" />
              New page
            </button>

            {pinned.length > 0 && (
              <section className="mt-4">
                <h2 className="px-3 mb-1 text-xs font-medium text-text-muted">
                  Pinned
                </h2>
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

            <section className="mt-4">
              <h2 className="px-3 mb-1 text-xs font-medium text-text-muted">
                Pages
              </h2>
              {topLevel.length === 0 ? (
                <p className="px-3 text-sm text-text-muted">No pages yet.</p>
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
    </div>
  );
}
