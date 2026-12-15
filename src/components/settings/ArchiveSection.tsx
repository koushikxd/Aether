import { useState } from "react";
import { toast } from "sonner";
import { useSettings } from "../../context/SettingsContext";
import { errorMessage } from "../../lib/errors";
import { ARCHIVE_DAYS } from "../../lib/settings";
import { plural } from "../../lib/utils";
import type { ArchivedPage } from "../../services/pages";
import { Button, Select } from "../ui";
import { DeleteForeverDialog } from "./DeleteForeverDialog";
import { archivedDetail, useArchive } from "./useArchive";

export function ArchiveSection() {
  const { settings, update } = useSettings();
  const { pages, restore, deleteForever } = useArchive();
  const [deleting, setDeleting] = useState<ArchivedPage[] | null>(null);

  const handleDays = async (archiveDays: number) => {
    try {
      await update({ archiveDays });
    } catch (error) {
      toast.error(
        errorMessage(error, "Could not save the archive time. Try again."),
      );
    }
  };

  return (
    <section className="pt-8">
      <h2 className="text-xl font-medium mb-0.5">Archive</h2>
      <p className="text-sm text-text-muted mb-4 max-w-lg">
        Deleted pages wait here, on this device only, until their time is up.
        Restore one to put it back where it was.
      </p>
      <div className="flex items-center justify-between gap-4 mb-4">
        <label htmlFor="archive-days" className="text-sm font-medium text-text">
          Keep deleted pages for
        </label>
        <Select
          id="archive-days"
          className="w-32"
          value={settings.archiveDays}
          onChange={(e) => void handleDays(Number(e.target.value))}
        >
          {ARCHIVE_DAYS.map((days) => (
            <option key={days} value={days}>
              {plural(days, "day")}
            </option>
          ))}
        </Select>
      </div>
      {pages?.length === 0 && (
        <p className="text-sm text-text-muted">The archive is empty.</p>
      )}
      {pages && pages.length > 0 && (
        <>
          <ul className="border border-border rounded-lg divide-y divide-border">
            {pages.map((page) => (
              <li
                key={page.key}
                className="flex items-center gap-2 px-3 py-2.5"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text truncate">
                    {page.title}
                  </p>
                  <p className="text-xs text-text-muted truncate">
                    {archivedDetail(page, settings.archiveDays)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void restore(page)}
                >
                  Restore
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleting([page])}
                >
                  Delete forever
                </Button>
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => setDeleting(pages)}
          >
            Empty archive
          </Button>
        </>
      )}
      <DeleteForeverDialog
        pages={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={(confirmed) => void deleteForever(confirmed)}
      />
    </section>
  );
}
