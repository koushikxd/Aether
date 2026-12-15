import { useEffect, useState } from "react";
import { usePagesData } from "../../context/PagesContext";
import { useSettings } from "../../context/SettingsContext";
import { errorMessage } from "../../lib/errors";
import { leafOf } from "../../lib/pageIds";
import { plural } from "../../lib/utils";
import { subPageCounts, type SubPageCounts } from "../../services/pages";

type Counted =
  | { ids: readonly string[]; counts: SubPageCounts }
  | { ids: readonly string[]; error: string };

function useSubPageCounts(ids: readonly string[] | null): Counted | null {
  const [counted, setCounted] = useState<Counted | null>(null);

  useEffect(() => {
    if (!ids) return undefined;
    let current = true;
    Promise.all(ids.map(subPageCounts))
      .then((all) => {
        const counts = { subPages: 0, otherFiles: 0 };
        for (const c of all) {
          counts.subPages += c.subPages;
          counts.otherFiles += c.otherFiles;
        }
        if (current) setCounted({ ids, counts });
      })
      .catch((error: unknown) => {
        const message = errorMessage(
          error,
          "Could not count the sub-pages. Close this and try again.",
        );
        if (current) setCounted({ ids, error: message });
      });
    return () => {
      current = false;
      setCounted(null);
    };
  }, [ids]);

  return counted?.ids === ids ? counted : null;
}

export function useDeleteWarning(ids: readonly string[] | null): {
  title: string;
  text: string;
  action: string;
  ready: boolean;
  error: string | null;
} {
  const { pages: listed } = usePagesData();
  const { archiveDays } = useSettings().settings;
  const counted = useSubPageCounts(ids);
  const counts = counted && "counts" in counted ? counted.counts : null;
  const error = counted && "error" in counted ? counted.error : null;
  const ready = counts !== null;
  const subPages = counts?.subPages ?? 0;
  const otherFiles = counts?.otherFiles ?? 0;
  const days = plural(archiveDays, "day");

  if (ids?.length === 1) {
    const parts: string[] = [];
    if (subPages) parts.push(plural(subPages, "sub-page"));
    if (otherFiles) parts.push(plural(otherFiles, "other file"));
    const text =
      parts.length === 0
        ? `This will delete the page and all its content. Archive in Settings keeps it for ${days}.`
        : `This will delete the page. This also deletes ${parts.join(" and ")}. Archive in Settings keeps it for ${days}.`;
    const pageTitle =
      listed.find((p) => p.id === ids[0])?.title ?? leafOf(ids[0]);
    return {
      title: `Delete "${pageTitle}"?`,
      text,
      action: "Delete page",
      ready,
      error,
    };
  }

  const pages = (ids?.length ?? 0) + subPages;
  let detail = "";
  if (subPages === 1) detail += ", 1 of them a sub-page";
  else if (subPages > 1) detail += `, ${subPages} of them sub-pages`;
  if (otherFiles) detail += `, and ${plural(otherFiles, "other file")}`;
  return {
    title: `Delete ${plural(pages, "page")}?`,
    text: `This will delete ${plural(pages, "page")}${detail}. Archive in Settings keeps them for ${days}.`,
    action: `Delete ${plural(pages, "page")}`,
    ready,
    error,
  };
}
