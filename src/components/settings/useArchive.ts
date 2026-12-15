import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePagesActions } from "../../context/PagesContext";
import { errorMessage } from "../../lib/errors";
import { parentTrail } from "../../lib/pageIds";
import { plural } from "../../lib/utils";
import * as pagesService from "../../services/pages";
import type { ArchivedPage } from "../../services/pages";

const DAY_SECS = 86_400;

export function archivedDetail(page: ArchivedPage, days: number): string {
  const secsLeft = page.archived + days * DAY_SECS - Date.now() / 1000;
  const daysLeft = Math.ceil(secsLeft / DAY_SECS);
  return [
    parentTrail(page.id),
    page.subPages > 0 && plural(page.subPages, "sub-page"),
    daysLeft > 1 ? `Deletes in ${daysLeft} days` : "Deletes within a day",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function useArchive() {
  const { loadArchive, changePages, refreshPages } = usePagesActions();
  const [pages, setPages] = useState<ArchivedPage[] | null>(null);

  const load = useCallback(
    () =>
      loadArchive().then(setPages, (error: unknown) => {
        toast.error(
          errorMessage(
            error,
            "Could not read the archive. Reopen Settings to try again.",
          ),
        );
      }),
    [loadArchive],
  );
  useEffect(() => void load(), [load]);

  const restore = async ({ key, title }: ArchivedPage) => {
    const restored = await changePages(
      "Could not restore the page. Try again.",
      async () => {
        await pagesService.restoreArchivedPage(key);
        await refreshPages();
      },
    );
    await load();
    if (restored) toast.success(`Restored "${title}"`);
  };

  const deleteForever = async (deleted: ArchivedPage[]) => {
    await changePages("Could not delete the page. Try again.", () =>
      pagesService.deleteArchivedPages(deleted.map(({ key }) => key)),
    );
    await load();
  };

  return { pages, restore, deleteForever };
}
