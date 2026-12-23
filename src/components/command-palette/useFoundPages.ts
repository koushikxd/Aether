import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/errors";
import { findPages, type FoundPage } from "../../services/pages";

export interface Found {
  query: string;
  pages: FoundPage[];
  error: string | null;
}

export function useFoundPages(query: string, limit: number): Found | null {
  const [found, setFound] = useState<Found | null>(null);

  useEffect(() => {
    if (!query) return undefined;
    let current = true;
    findPages(query, limit).then(
      (pages) => {
        if (current) setFound({ query, pages, error: null });
      },
      (err: unknown) => {
        if (!current) return;
        const error = errorMessage(err, "Could not search pages. Try again.");
        setFound({ query, pages: [], error });
      },
    );
    return () => {
      current = false;
    };
  }, [query, limit]);

  return query ? found : null;
}
