import { useEffect, useState } from "react";
import { usePagesData } from "../../context/PagesContext";
import { errorMessage } from "../../lib/errors";
import { leafOf } from "../../lib/pageIds";
import { plural } from "../../lib/utils";
import { subPageCounts, type SubPageCounts } from "../../services/pages";

type Counted =
  | { ids: readonly string[]; counts: SubPageCounts }
  | { ids: readonly string[]; error: string };

/**
 * What deleting each of `ids` takes along, summed, or why it could not be
 * counted. Pass null while no dialog is open, so each opening counts again,
 * and keep `ids` stable between renders. Null until every count arrives.
 */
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

/**
 * Title and text confirming the delete of `ids` (none inside another, see
 * `outermostIds`), which take their sub-page folders along. Pass null while
 * no dialog is open, and keep `ids` stable between renders. `ready` stays
 * false until the sub-pages are counted, and for good when counting failed,
 * so a dialog never understates what goes; `error` then says why.
 */
export function useDeleteWarning(ids: readonly string[] | null): {
  title: string;
  text: string;
  /** The confirm button's label. */
  action: string;
  ready: boolean;
  error: string | null;
} {
  const { pages: listed } = usePagesData();
  const counted = useSubPageCounts(ids);
  const counts = counted && "counts" in counted ? counted.counts : null;
  const error = counted && "error" in counted ? counted.error : null;
  const ready = counts !== null;
  const subPages = counts?.subPages ?? 0;
  const otherFiles = counts?.otherFiles ?? 0;

  if (ids?.length === 1) {
    const parts: string[] = [];
    if (subPages) parts.push(plural(subPages, "sub-page"));
    if (otherFiles) parts.push(plural(otherFiles, "other file"));
    const text =
      parts.length === 0
        ? "This will permanently delete the page and all its content. This action cannot be undone."
        : `This will permanently delete the page. This also deletes ${parts.join(" and ")}. This action cannot be undone.`;
    // A page missing from the list still has its file name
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
    text: `This will permanently delete ${plural(pages, "page")}${detail}. This action cannot be undone.`,
    action: `Delete ${plural(pages, "page")}`,
    ready,
    error,
  };
}
