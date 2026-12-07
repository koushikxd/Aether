import { useEffect, useState } from "react";
import { rankPages, type RankedPage } from "../../services/pages";

export function useRankedPages(
  enabled: boolean,
  query: string,
  limit: number,
): RankedPage[] | null {
  const [ranked, setRanked] = useState<RankedPage[] | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let current = true;
    rankPages(query, limit).then(
      (pages) => {
        if (current) setRanked(pages);
      },
      (err: unknown) => console.error("Could not rank pages.", err),
    );
    return () => {
      current = false;
    };
  }, [enabled, query, limit]);

  return enabled ? ranked : null;
}
