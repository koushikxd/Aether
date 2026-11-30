import { useMemo, type ReactNode } from "react";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { parentOf } from "../../lib/pageIds";
import { Editor } from "../editor/Editor";
import { IconButton } from "../ui";
import { ArrowLeftIcon, PageIcon } from "../icons";

/** The open page, full screen, with its sub-pages to drill into. */
export function MobilePage({
  onBack,
  syncStatus,
}: {
  onBack: () => void;
  syncStatus: ReactNode;
}) {
  const { pages, selectedPageId } = usePagesData();
  const { selectPage } = usePagesActions();

  const subPages = useMemo(() => {
    const children = pages.filter(
      (page) => parentOf(page.id) === selectedPageId,
    );
    children.sort((a, b) => b.modified - a.modified);
    return children;
  }, [pages, selectedPageId]);

  return (
    <Editor
      mobile={{
        headerStart: (
          <>
            <IconButton size="xl" aria-label="Back" onClick={onBack}>
              <ArrowLeftIcon className="w-5 h-5 stroke-[1.5]" />
            </IconButton>
            {syncStatus}
          </>
        ),
        belowHeader: subPages.length > 0 && (
          // A row that scrolls sideways, so the page's text stays in view
          <ul
            aria-label="Sub-pages"
            className="shrink-0 flex gap-2 overflow-x-auto px-3 pb-2"
          >
            {subPages.map((page) => (
              <li key={page.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => void selectPage(page.id)}
                  className="h-9 max-w-56 flex items-center gap-1.5 px-3 rounded-full bg-bg-muted text-sm text-text active:bg-bg-emphasis cursor-pointer"
                >
                  <PageIcon className="w-4 h-4 stroke-[1.6] text-text-muted shrink-0" />
                  <span className="truncate">{page.title}</span>
                </button>
              </li>
            ))}
          </ul>
        ),
      }}
    />
  );
}
