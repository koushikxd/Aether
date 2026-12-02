import { useEffect, useMemo, useState, type ReactNode } from "react";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { parentOf } from "../../lib/pageIds";
import { cn } from "../../lib/utils";
import { Editor } from "../editor/Editor";
import { ArrowLeftIcon, PageIcon } from "../icons";
import { AppBarButton } from "./AppBarButton";
import { PageActionsSheet } from "./PageActionsSheet";
import { slideTo } from "./screenSlide";

/**
 * Whether the page's title heading, inside `root`, has scrolled out of
 * view. The editor replaces the heading's element when a page loads.
 */
function useTitleScrolledAway(root: HTMLElement | null): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!root) return undefined;
    let title: Element | null = null;
    // With no root, the editor's scroller clips the heading out. A batch can
    // still hold a replaced heading, which reads as out of view.
    const visibility = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === title) setAway(!entry.isIntersecting);
      }
    });
    const track = () => {
      const next = root.querySelector(".ProseMirror > h1:first-child");
      if (next === title) return;
      if (title) visibility.unobserve(title);
      title = next;
      if (next) visibility.observe(next);
      else setAway(false);
    };
    const changes = new MutationObserver(track);
    changes.observe(root, { childList: true, subtree: true });
    track();
    return () => {
      changes.disconnect();
      visibility.disconnect();
    };
  }, [root]);
  return away;
}

/** The open page, full screen, with its sub-pages to drill into. */
export function MobilePage({
  onBack,
  syncStatus,
}: {
  onBack: () => void;
  syncStatus: ReactNode;
}) {
  const { pages, selectedPageId, currentPage } = usePagesData();
  const { selectPage } = usePagesActions();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const titleAway = useTitleScrolledAway(root);

  const subPages = useMemo(() => {
    const children = pages.filter(
      (page) => parentOf(page.id) === selectedPageId,
    );
    children.sort((a, b) => b.modified - a.modified);
    return children;
  }, [pages, selectedPageId]);

  return (
    <div ref={setRoot} className="contents">
      <Editor
        mobile={{
          headerStart: (
            <>
              <AppBarButton aria-label="Back" onClick={onBack}>
                <ArrowLeftIcon className="w-5.5 h-5.5 stroke-[1.5]" />
              </AppBarButton>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-lg font-medium transition-[opacity,translate,visibility] duration-150 ease-out",
                  titleAway
                    ? "visible opacity-100"
                    : "invisible opacity-0 translate-y-1",
                )}
              >
                {currentPage?.title}
              </span>
            </>
          ),
          renderHeaderEnd: ({ sourceMode }) => (
            <>
              {syncStatus}
              {currentPage && (
                <PageActionsSheet
                  pageId={currentPage.id}
                  title={currentPage.title}
                  sourceMode={sourceMode}
                />
              )}
            </>
          ),
          belowHeader: subPages.length > 0 && (
            // A row that scrolls sideways, so the page's text stays in view
            <ul
              aria-label="Sub-pages"
              className="shrink-0 flex gap-2 overflow-x-auto overscroll-contain px-3 pb-1"
            >
              {subPages.map((page) => (
                <li key={page.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      slideTo(page.id);
                      void selectPage(page.id);
                    }}
                    className="h-11 max-w-56 flex items-center gap-1.5 px-3.5 rounded-full bg-bg-muted text-sm text-text cursor-pointer"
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
    </div>
  );
}
