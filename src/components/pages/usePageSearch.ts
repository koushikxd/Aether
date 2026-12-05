import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/errors";
import { searchPages, type SearchResult } from "../../services/pages";

const SEARCH_DELAY_MS = 150;

export interface PageSearch {
  query: string;
  results: SearchResult[];
  error: string | null;
}

export function usePageSearch(query: string): PageSearch | null {
  const trimmed = query.trim();
  const [search, setSearch] = useState<PageSearch | null>(null);

  useEffect(() => {
    if (!trimmed) return undefined;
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

  return trimmed ? search : null;
}
