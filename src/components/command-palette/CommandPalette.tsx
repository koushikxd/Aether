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
import * as pagesService from "../../services/pages";
import type { PageMetadata } from "../../types/page";
import { CommandItem } from "../ui";
import { errorMessage } from "../../lib/errors";
import { digitKeys, matchesShortcut, shortcutKeys } from "../../lib/shortcuts";
import type { PageNavigation } from "../../context/usePageNavigation";
import { SUB_VIEWS, type AppAction, type SubView } from "../actions/actions";

type View = "root" | SubView;

/** Wraps each query word found in `text` in a <mark>, ignoring case. */
function highlight(text: string, query: string): ReactNode {
  const words = query
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (words.length === 0) return text;
  // Longest first, so "pages" wins over "pa" where both match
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
  open: boolean;
  /** Sub-view to show when the palette opens; root when unset. */
  initialView?: SubView;
  /** Picked pages open in a new tab, and Esc closes the palette (Cmd+T). */
  newTab?: boolean;
  navigation: PageNavigation;
  /** Each action with a label is a row, in the view it names. */
  actions: Record<string, AppAction>;
  onClose: () => void;
  /** Runs when a page row opens a page, so App can leave Settings. */
  onOpenPage: () => void;
  /** Takes focus when the menu closes, unless Settings is open. */
  onFocusAway: () => void;
}

export function CommandPalette({
  open,
  initialView,
  newTab = false,
  navigation,
  actions,
  onClose,
  onOpenPage,
  onFocusAway,
}: CommandPaletteProps) {
  const { pages, selectPage, currentPage } = usePages();
  const { openInNewTab } = useTabs();
  const { recentPages } = navigation;
  // Cmd+Shift+O opens Recent Pages on the previous page, so Enter switches back
  const startIndex =
    initialView === "recent" &&
    recentPages.length > 1 &&
    recentPages[0].id === currentPage?.id
      ? 1
      : 0;
  const [view, setView] = useState<View>(initialView ?? "root");
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(startIndex);
  const [searchResults, setSearchResults] = useState<
    pagesService.SearchResult[]
  >([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // What had focus when the menu opened, which gets it back over Settings
  const openerRef = useRef<HTMLElement | null>(null);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setSearchResults([]);
    if (open) {
      setView(initialView ?? "root");
      setQuery("");
      setSelectedIndex(startIndex);
    }
  }

  const openView = useCallback((next: View) => {
    setView(next);
    setQuery("");
    setSelectedIndex(0);
    setSearchResults([]);
  }, []);

  const openPage = useCallback(
    (id: string, inNewTab = newTab) => {
      if (inNewTab) openInNewTab(id);
      else void selectPage(id);
      onOpenPage();
      onClose();
    },
    [newTab, openInNewTab, selectPage, onOpenPage, onClose],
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

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || view !== "search" || !trimmed) return undefined;

    // A response for an older query must not replace newer results
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const results = await pagesService.searchPages(trimmed);
        if (current) {
          setSearchResults(results);
          setSearchError(null);
        }
      } catch (error) {
        if (current)
          setSearchError(
            errorMessage(error, "Could not search pages. Try again."),
          );
      }
    }, 150);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, open, view]);

  const visibleCommands = useMemo(() => {
    const lower = query.trim().toLowerCase();
    if (!lower) return viewActions;
    return viewActions.filter(([, action]) =>
      action.label?.toLowerCase().includes(lower),
    );
  }, [viewActions, query]);

  // Root and Recent Pages filter titles in memory; Search Pages asks the backend
  const visiblePages = useMemo<PageMetadata[]>(() => {
    const lower = query.trim().toLowerCase();
    const byTitle = (list: PageMetadata[]) =>
      list.filter((page) => page.title.toLowerCase().includes(lower));
    switch (view) {
      case "root":
        return lower ? byTitle(pages).slice(0, 10) : recentPages.slice(0, 5);
      case "recent":
        return byTitle(recentPages);
      case "search":
        return lower ? searchResults : recentPages.slice(0, 9);
      default:
        return [];
    }
  }, [view, query, pages, recentPages, searchResults]);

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

  // Focus input when opened, and again on entering a sub-view by clicking its row
  useEffect(() => {
    if (open) inputRef.current?.focus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- view is a deliberate refocus trigger
  }, [open, view]);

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
      // Cmd+1-9 runs the row in that slot. Stopping the event keeps App and
      // Settings (which binds Cmd+1-5 to tabs) from handling it too.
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
          // Cmd+Enter opens a page in a new tab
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

  if (!open) return null;

  const commandsCount = visibleCommands.length;
  const highlightQuery = view === "search" ? query.trim() : "";
  // Root rows show their own shortcut; sub-view rows show their Cmd+1-9 slot
  const shortcutFor = (index: number, own?: string) => {
    if (view === "root") return own;
    return index < 9 ? digitKeys(index + 1) : undefined;
  };

  // A Radix dialog, so it stacks over Settings: Esc, focus, and clicks go to
  // the menu, and back to Settings when it closes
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
            // After the menu's focus trap is gone, which would pull focus back
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              const opener = openerRef.current;
              // The editor behind Settings cannot take focus
              if (opener?.closest("[role='dialog'][data-state='open']")) {
                opener.focus();
              } else if (document.activeElement === document.body) {
                // Unless what closed the menu took it, such as Edit with AI
                onFocusAway();
              }
            }}
            // The input handles Esc: Radix learns which layer is on top a
            // render late, so an Esc right after opening could reach Settings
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
                  if (!e.target.value.trim()) setSearchResults([]);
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
                  {view === "search" && searchError
                    ? searchError
                    : query.trim()
                      ? `No results for "${query.trim()}".`
                      : // Only Recent and Search pages list nothing for an empty query
                        "No recent pages yet."}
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

                  {visiblePages.length > 0 && (
                    <div className="space-y-0.5">
                      {view === "root" && (
                        <div className="text-sm font-medium text-text-muted px-2.5 py-1.5">
                          Pages
                        </div>
                      )}
                      {visiblePages.map((page, i) => {
                        const title = page.title;
                        // By code point, so an emoji-first title keeps its emoji
                        const firstLetter = (
                          Array.from(title)[0] ?? ""
                        ).toUpperCase();
                        const cleanSubtitle = page.preview
                          ?.replace(/&nbsp;/g, " ")
                          .replace(/\u00A0/g, " ")
                          .trim();
                        const index = commandsCount + i;
                        return (
                          <div key={page.id} data-index={index}>
                            <CommandItem
                              label={title}
                              subtitle={
                                cleanSubtitle &&
                                highlight(cleanSubtitle, highlightQuery)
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
                    </div>
                  )}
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
