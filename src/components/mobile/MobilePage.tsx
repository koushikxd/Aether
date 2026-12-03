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
  syncAlert,
}: {
  onBack: () => void;
  syncAlert: ReactNode;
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
                dir="auto"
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
              {syncAlert}
              {currentPage && (
                <PageActionsSheet
                  pageId={currentPage.id}
                  title={currentPage.title}
                  sourceMode={sourceMode}
                />
              )}
            </>
          ),
          aboveContent: subPages.length > 0 && (
            // One row that scrolls sideways, so the page's text stays close.
            // Each chip is 32 px tall with a 44 px tap target.
            <ul
              aria-label="Sub-pages"
              className="flex gap-2 overflow-x-auto overscroll-contain px-6 py-1.5"
            >
              {subPages.map((page) => (
                <li key={page.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      slideTo(page.id);
                      void selectPage(page.id);
                    }}
                    className="relative h-8 max-w-56 flex items-center gap-1.5 pl-2.5 pr-3 rounded-full bg-bg-muted text-[13px] text-text cursor-pointer after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']"
                  >
                    <PageIcon className="w-4 h-4 stroke-[1.5] text-text-muted shrink-0" />
                    {/* Its own direction, so an Arabic title does not set
                        the direction of the editor's auto around it */}
                    <span dir="auto" className="truncate">
                      {page.title}
                    </span>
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
