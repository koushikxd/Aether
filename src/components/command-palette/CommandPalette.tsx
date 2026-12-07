import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import * as DialogPrimitive from "@radix-ui/react-alert-dialog";
import { usePages } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";
import { usePageSearch } from "../pages/usePageSearch";
import { useRankedPages } from "../pages/useRankedPages";
import { CommandItem } from "../ui";
import { digitKeys, matchesShortcut, shortcutKeys } from "../../lib/shortcuts";
import type { PageNavigation } from "../../context/usePageNavigation";
import { SUB_VIEWS, type AppAction, type SubView } from "../actions/actions";

type View = "root" | SubView;

const TITLE_MATCHES = 10;
const TEXT_MATCHES = 5;
const MOST_OPENED = 5;

interface PageHit {
  id: string;
  title: string;
  preview: string;
}

interface PageGroup {
  name: string;
  pages: PageHit[];
  highlighted: boolean;
}

function highlight(text: string, query: string): ReactNode {
  const words = query
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (words.length === 0) return text;
  words.sort((a, b) => b.length - a.length);
  return text.split(new RegExp(`(${words.join("|")})`, "gi")).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-transparent text-text font-semibold">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

interface CommandPaletteProps {
  initialView?: SubView;
  newTab?: boolean;
  navigation: PageNavigation;
  actions: Record<string, AppAction>;
  onClose: () => void;
  onOpenPage: () => void;
  onFocusAway: () => void;
}

export function CommandPalette({
  initialView,
  newTab = false,
  navigation,
  actions,
  onClose,
  onOpenPage,
  onFocusAway,
}: CommandPaletteProps) {
  const { selectPage, notePick, currentPage } = usePages();
  const { openInNewTab } = useTabs();
  const { recentPages } = navigation;
  const startIndex =
    initialView === "recent" &&
    recentPages.length > 1 &&
    recentPages[0].id === currentPage?.id
      ? 1
      : 0;
  const [view, setView] = useState<View>(initialView ?? "root");
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(startIndex);
  const search = usePageSearch(
    view === "search" || view === "root" ? query : "",
  );
  const ranked = useRankedPages(
    view === "root",
    query,
    query.trim() ? TITLE_MATCHES : MOST_OPENED,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const openView = useCallback((next: View) => {
    setView(next);
    setQuery("");
    setSelectedIndex(0);
  }, []);

  const openPage = useCallback(
    (id: string, inNewTab = newTab) => {
      const typed = query.trim();
      if (typed && view !== "recent") notePick(id, typed);
      if (inNewTab) openInNewTab(id);
      else void selectPage(id);
      onOpenPage();
      onClose();
    },
    [
      query,
      view,
      notePick,
      newTab,
      openInNewTab,
      selectPage,
      onOpenPage,
      onClose,
    ],
  );

  const runAction = useCallback(
    async (action: AppAction) => {
      if (action.opens) {
        openView(action.opens);
        return;
      }
      const done = await action.run();
      if (done !== false) onClose();
    },
    [openView, onClose],
  );

  const viewActions = useMemo(
    () =>
      Object.entries(actions).filter(
        ([, action]) =>
          action.label &&
          action.enabled !== false &&
          (action.view ?? "root") === view,
      ),
    [actions, view],
  );

  const visibleCommands = useMemo(() => {
    const lower = query.trim().toLowerCase();
    if (!lower) return viewActions;
    return viewActions.filter(([, action]) =>
      action.label?.toLowerCase().includes(lower),
    );
  }, [viewActions, query]);

  const pageGroups = useMemo<PageGroup[]>(() => {
    const lower = query.trim().toLowerCase();
    const group = (pages: PageHit[], name = "Pages", highlighted = false) =>
      pages.length > 0 ? [{ name, pages, highlighted }] : [];
    switch (view) {
      case "root": {
        if (!lower) {
          return group(
            ranked && ranked.length > 0
              ? ranked
              : recentPages.slice(0, MOST_OPENED),
          );
        }
        const titled = ranked ?? [];
        const shown = new Set(titled.map((page) => page.id));
        const inText =
          search?.query === query.trim()
            ? search.results
                .filter((page) => !shown.has(page.id))
                .slice(0, TEXT_MATCHES)
            : [];
        return [...group(titled), ...group(inText, "In page text", true)];
      }
      case "recent":
        return group(
          recentPages.filter((page) =>
            page.title.toLowerCase().includes(lower),
          ),
        );
      case "search":
        return group(
          lower ? (search?.results ?? []) : recentPages.slice(0, 9),
          "Pages",
          true,
        );
      default:
        return [];
    }
  }, [view, query, ranked, recentPages, search]);

  const visiblePages = useMemo(
    () => pageGroups.flatMap((group) => group.pages),
    [pageGroups],
  );

  const rowCount = visibleCommands.length + visiblePages.length;

  const runRow = useCallback(
    (index: number, inNewTab?: boolean) => {
      if (index < visibleCommands.length) {
        void runAction(visibleCommands[index][1]);
        return;
      }
      const page = visiblePages[index - visibleCommands.length];
      if (page) openPage(page.id, inNewTab);
    },
    [visibleCommands, visiblePages, openPage, runAction],
  );

  useEffect(() => {
    inputRef.current?.focus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- view is a deliberate refocus trigger
  }, [view]);

  useEffect(() => {
    if (listRef.current) {
      const selectedItem = listRef.current.querySelector(
        `[data-index="${selectedIndex}"]`,
      );
      selectedItem?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [selectedIndex]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (view !== "root" && matchesShortcut(e, "menuRow")) {
        e.preventDefault();
        e.stopPropagation();
        runRow(Number(e.key) - 1);
        return;
      }
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          e.stopPropagation();
          setSelectedIndex((i) => Math.max(0, Math.min(i + 1, rowCount - 1)));
          break;
        case "ArrowUp":
          e.preventDefault();
          e.stopPropagation();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case "Enter":
          e.preventDefault();
          e.stopPropagation();
          runRow(selectedIndex, e.metaKey || e.ctrlKey || undefined);
          break;
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          if (view === "root" || newTab) onClose();
          else openView("root");
          break;
        case "Backspace":
          if (view !== "root" && query === "") {
            e.preventDefault();
            e.stopPropagation();
            openView("root");
          }
          break;
      }
    },
    [view, query, rowCount, selectedIndex, runRow, onClose, openView, newTab],
  );

  const commandsCount = visibleCommands.length;
  const shortcutFor = (index: number, own?: string) => {
    if (view === "root") return own;
    return index < 9 ? digitKeys(index + 1) : undefined;
  };

  return (
    <DialogPrimitive.Root open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm animate-fade-in"
          onClick={onClose}
        />
        <div className="fixed inset-0 z-50 flex items-center justify-center py-11 px-4 pointer-events-none">
          <DialogPrimitive.Content
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Radix renders the div and manages its focus and layering, which a native <dialog> would fight
            role="dialog"
            aria-describedby={undefined}
            data-command-menu
            onOpenAutoFocus={(e) => {
              const active = document.activeElement;
              openerRef.current = active instanceof HTMLElement ? active : null;
              e.preventDefault();
              inputRef.current?.focus();
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (document.activeElement !== document.body) return;
              const opener = openerRef.current;
              if (opener?.closest("[role='dialog'][data-state='open']")) {
                opener.focus();
              } else {
                onFocusAway();
              }
            }}
            onEscapeKeyDown={(e) => e.preventDefault()}
            className="relative w-full h-full max-h-108 max-w-2xl bg-bg rounded-xl shadow-2xl overflow-hidden border border-border animate-slide-down flex flex-col pointer-events-auto focus:outline-none"
          >
            <DialogPrimitive.Title className="sr-only">
              Command menu
            </DialogPrimitive.Title>
            <div className="border-b border-border flex-none flex items-center">
              {view !== "root" && (
                <span className="ml-4 shrink-0 rounded-md bg-bg-muted px-2 py-0.5 text-sm font-medium text-text">
                  {SUB_VIEWS[view]}
                </span>
              )}
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  view === "root"
                    ? "Search pages or type a command..."
                    : newTab
                      ? "Open a page in a new tab..."
                      : view === "search"
                        ? "Search page contents..."
                        : "Type to filter..."
                }
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="flex-1 min-w-0 px-4.5 py-3.5 text-[17px] bg-transparent outline-none text-text placeholder-text-muted/50"
              />
            </div>

            <div ref={listRef} className="overflow-y-auto h-full p-2.5 flex-1">
              {rowCount === 0 ? (
                <div className="text-sm font-medium opacity-50 text-text-muted p-2 [overflow-wrap:anywhere]">
                  {search?.error
                    ? search.error
                    : query.trim()
                      ? `No results for "${query.trim()}".`
                      : "No recent pages yet."}
                </div>
              ) : (
                <>
                  {visibleCommands.length > 0 && (
                    <div className="space-y-0.5 mb-5">
                      {view === "root" && (
                        <div className="text-sm font-medium text-text-muted px-2.5 py-1.5">
                          Commands
                        </div>
                      )}
                      {visibleCommands.map(([id, action], i) => (
                        <div key={id} data-index={i}>
                          <CommandItem
                            label={action.label ?? ""}
                            shortcut={shortcutFor(
                              i,
                              action.shortcut && shortcutKeys(action.shortcut),
                            )}
                            subView={!!action.opens}
                            icon={action.icon}
                            isSelected={selectedIndex === i}
                            onClick={() => void runAction(action)}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {pageGroups.map((group, g) => {
                    const before = pageGroups
                      .slice(0, g)
                      .reduce((n, prev) => n + prev.pages.length, 0);
                    return (
                      <section
                        key={group.name}
                        aria-label={group.name}
                        className="space-y-0.5 mb-5 last:mb-0"
                      >
                        {(view === "root" || g > 0) && (
                          <div className="text-sm font-medium text-text-muted px-2.5 py-1.5">
                            {group.name}
                          </div>
                        )}
                        {group.pages.map((page, i) => {
                          const title = page.title;
                          const firstLetter = (
                            Array.from(title)[0] ?? ""
                          ).toUpperCase();
                          const cleanSubtitle = page.preview.trim();
                          const index = commandsCount + before + i;
                          return (
                            <div
                              key={page.id}
                              data-index={index}
                              data-menu-page={page.id}
                            >
                              <CommandItem
                                label={title}
                                subtitle={
                                  cleanSubtitle &&
                                  (group.highlighted
                                    ? highlight(cleanSubtitle, query.trim())
                                    : cleanSubtitle)
                                }
                                shortcut={shortcutFor(index)}
                                iconText={firstLetter}
                                variant="page"
                                isSelected={selectedIndex === index}
                                onClick={() => openPage(page.id)}
                              />
                            </div>
                          );
                        })}
                      </section>
                    );
                  })}
                </>
              )}
            </div>

            <div className="flex-none border-t border-border px-4.5 py-2 flex items-center gap-4 text-xs text-text-muted">
              {[
                ["↑↓", "Navigate"],
                ["↵", "Select"],
                ["Esc", view === "root" ? "Close" : "Back"],
              ].map(([key, action]) => (
                <span key={action} className="flex items-center gap-1.5">
                  <kbd className="px-1.5 py-0.5 rounded-md bg-bg-muted">
                    {key}
                  </kbd>
                  {action}
                </span>
              ))}
            </div>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
