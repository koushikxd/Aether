import type { ComponentType, MouseEvent } from "react";
import { usePages } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";
import { PageIcon, PlusIcon, SearchIcon } from "../icons";
import { formatRelative } from "../../lib/dates";
import { isWindows } from "../../lib/platform";
import { parentTrail } from "../../lib/pageIds";
import { shortcutHint } from "../../lib/shortcuts";

const RECENT_COUNT = 5;

interface HomeProps {
  onOpenSearch?: () => void;
}

/** Shown in the editor area when no page is open. */
export function Home({ onOpenSearch }: HomeProps) {
  const { pages, createPage, selectPage } = usePages();
  const { openInNewTab } = useTabs();
  // The pages list puts pinned pages first
  const byModified = [...pages];
  byModified.sort((a, b) => b.modified - a.modified);
  const recent = byModified.slice(0, RECENT_COUNT);

  const open = (id: string, event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey) openInNewTab(id);
    else void selectPage(id);
  };

  return (
    <div data-home className="flex-1 flex flex-col bg-bg min-w-0">
      {!isWindows && <div className="h-11 shrink-0" data-tauri-drag-region />}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-md mx-auto px-6 pt-[16vh] pb-12 select-none">
          <h1 className="px-2 text-xl font-medium text-text tracking-[-0.01em]">
            What's on your mind?
          </h1>
          <p className="px-2 mt-1 text-sm text-text-muted">
            Pick up where you left off, or start something new.
          </p>

          <div className="mt-6 flex flex-col">
            <Row
              icon={PlusIcon}
              label="New page"
              hint={shortcutHint("newPage")}
              onClick={() => void createPage()}
            />
            {onOpenSearch && (
              <Row
                icon={SearchIcon}
                label="Search pages"
                hint={shortcutHint("searchPages")}
                onClick={onOpenSearch}
              />
            )}
          </div>

          {recent.length > 0 && (
            <section className="mt-8">
              <h2 className="px-2 mb-1 text-xs font-medium text-text-muted">
                Recent
              </h2>
              <ul aria-label="Recent pages" className="flex flex-col">
                {recent.map((page) => (
                  <li key={page.id}>
                    <Row
                      icon={PageIcon}
                      label={page.title}
                      detail={parentTrail(page.id) || undefined}
                      hint={formatRelative(page.modified)}
                      onClick={(event) => open(page.id, event)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

interface RowProps {
  icon: ComponentType<{ className?: string }>;
  label: string;
  /** Muted text after the label, such as the parent page's path. */
  detail?: string;
  /** Right-aligned muted text: a shortcut or a time. */
  hint: string;
  onClick: (event: MouseEvent) => void;
}

function Row({ icon: Icon, label, detail, hint, onClick }: RowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full h-8 flex items-center gap-2.5 px-2 rounded-md text-sm text-text text-left hover:bg-bg-muted focus-visible:outline focus-visible:outline-accent cursor-pointer transition-colors"
    >
      <Icon className="w-4 h-4 stroke-[1.6] text-text-muted shrink-0" />
      {/* dir="auto" keeps the start of a right-to-left title in view when it truncates */}
      <span dir="auto" title={label} className="truncate">
        {label}
      </span>
      {detail && (
        <span title={detail} className="truncate text-text-muted/70 min-w-0">
          {detail}
        </span>
      )}
      <span className="ml-auto pl-3 shrink-0 text-xs text-text-muted/70 tabular-nums">
        {hint}
      </span>
    </button>
  );
}
