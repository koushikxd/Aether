import { useState } from "react";
import { usePages } from "../../context/PagesContext";
import { importNotion, type NotionImportSummary } from "../../services/export";
import { errorMessage } from "../../lib/errors";
import { fileName, plural } from "../../lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  TruncateMiddle,
} from "../ui";
import { PrivatePagePicker } from "../vault/PrivatePagePicker";

type Status =
  | { step: "ready"; error?: string }
  | { step: "importing"; current: number; total: number }
  | { step: "done"; summary: NotionImportSummary }
  | { step: "private"; summary: NotionImportSummary };

function summaryText({ pages, images, files }: NotionImportSummary) {
  return `Imported ${plural(pages, "page")}, ${plural(images, "image")} and ${plural(files, "file")}`;
}

/** Skipped items by reason, in first-seen order, so a reason many pages share shows once. */
function byReason(skipped: NotionImportSummary["skipped"]) {
  const pages = new Map<string, string[]>();
  for (const { page, reason } of skipped) {
    const list = pages.get(reason);
    if (list) list.push(page);
    else pages.set(reason, [page]);
  }
  return [...pages];
}

interface NotionImportDialogProps {
  /** The zips of the export. */
  paths: string[];
  onClose: () => void;
}

export function NotionImportDialog({
  paths,
  onClose,
}: NotionImportDialogProps) {
  const { refreshPages } = usePages();
  const [status, setStatus] = useState<Status>({ step: "ready" });
  const importing = status.step === "importing";

  const handleImport = async () => {
    setStatus({ step: "importing", current: 0, total: 0 });
    try {
      const summary = await importNotion(paths, (current, total) =>
        setStatus((s) =>
          s.step === "importing" ? { step: "importing", current, total } : s,
        ),
      );
      setStatus({ step: "done", summary });
    } catch (error) {
      setStatus({
        step: "ready",
        error: errorMessage(
          error,
          "Could not import the Notion export. Try again.",
        ),
      });
    }
    // A failed import can still have written some pages.
    await refreshPages();
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !importing) onClose();
      }}
    >
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {status.step === "private"
              ? "Select private pages"
              : "Import from Notion"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {status.step === "private"
              ? "Checked pages and their sub-pages are encrypted before they sync."
              : status.step === "done"
                ? summaryText(status.summary)
                : "Pages, images and files from a Notion HTML export."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {status.step === "private" ? (
          <PrivatePagePicker
            pageIds={status.summary.ids}
            onBack={() => setStatus({ ...status, step: "done" })}
            onDone={onClose}
          />
        ) : status.step === "done" ? (
          status.summary.skipped.length === 0 ? (
            <p className="text-sm text-text-muted">Nothing was skipped.</p>
          ) : (
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-text">
                Skipped items ({status.summary.skipped.length})
              </p>
              <ul className="max-h-60 overflow-y-auto space-y-1.5 text-sm">
                {byReason(status.summary.skipped).map(([reason, pages]) => (
                  <li
                    key={reason}
                    className="rounded-md bg-bg-muted px-2.5 py-1.5"
                  >
                    {pages.length === 1 ? (
                      <p className="font-mono text-2xs text-text-muted break-all">
                        {pages[0]}
                      </p>
                    ) : (
                      <details className="font-mono text-2xs text-text-muted">
                        <summary className="cursor-pointer select-none">
                          {plural(pages.length, "page")}
                        </summary>
                        {pages.map((page, i) => (
                          <p key={i} className="break-all">
                            {page}
                          </p>
                        ))}
                      </details>
                    )}
                    <p className="text-text">{reason}</p>
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : (
          <div className="space-y-3">
            <ul className="max-h-60 overflow-y-auto space-y-0.5 text-sm text-text">
              {paths.map((path) => {
                const name = fileName(path);
                return (
                  <li key={path} title={path}>
                    {/* The parts of one export differ only at the end */}
                    <TruncateMiddle text={name} tail={name.slice(-12)} />
                  </li>
                );
              })}
            </ul>
            {status.step === "importing" && (
              <output className="block text-sm text-text-muted">
                {status.total === 0
                  ? "Reading the export..."
                  : `Imported ${status.current.toLocaleString()} of ${plural(status.total, "page")}`}
              </output>
            )}
            {status.step === "ready" && status.error && (
              <p className="text-sm text-red-500" role="alert">
                {status.error}
              </p>
            )}
          </div>
        )}

        {status.step !== "private" && (
          <AlertDialogFooter>
            {status.step === "done" ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => setStatus({ ...status, step: "private" })}
                >
                  Select private pages
                </Button>
                <AlertDialogAction>Done</AlertDialogAction>
              </>
            ) : (
              <>
                <AlertDialogCancel disabled={importing}>
                  Cancel
                </AlertDialogCancel>
                <Button onClick={handleImport} disabled={importing}>
                  {importing ? "Importing..." : "Import"}
                </Button>
              </>
            )}
          </AlertDialogFooter>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
