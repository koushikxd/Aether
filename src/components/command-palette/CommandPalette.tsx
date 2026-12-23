import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import * as DialogPrimitive from "@radix-ui/react-alert-dialog";
import { usePages } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";
import { CommandItem } from "../ui";
import { digitKeys, matchesShortcut, shortcutKeys } from "../../lib/shortcuts";
import { mod } from "../../lib/platform";
import type { PageNavigation } from "../../context/usePageNavigation";
import type { FoundPage } from "../../services/pages";
import { SUB_VIEWS, type AppAction, type SubView } from "../actions/actions";
import { FoundPageRow } from "./FoundPageRow";
import { PagePreview } from "./PagePreview";
import { useFoundPages } from "./useFoundPages";

type View = "root" | SubView;

const MOST_FOUND = 50;
const RECENT_SHOWN = 9;
const OPEN_IN_NEW_TAB = `${mod} ↵`;

type Row =
  | { kind: "command"; id: string; action: AppAction }
  | { kind: "page"; id: string; page: FoundPage };

interface RowGroup {
  name: string;
  rows: Row[];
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
  const [view, setView] = useState<View>(initialView ?? "root");
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const typed = query.trim();
  const found = useFoundPages(view === "root" ? typed : "", MOST_FOUND);
  const upToDate = view !== "root" || !typed || found?.query === typed;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);

  const openView = useCallback((next: View) => {
    setView(next);
    setQuery("");
    setSelectedIndex(0);
  }, []);

  const openPage = useCallback(
    (id: string, inNewTab: boolean) => {
      if (typed) notePick(id, typed);
      if (inNewTab || newTab) openInNewTab(id);
      else void selectPage(id);
      onOpenPage();
      onClose();
    },
    [typed, notePick, newTab, openInNewTab, selectPage, onOpenPage, onClose],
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

  const commands = useMemo<RowGroup>(() => {
    const lower = typed.toLowerCase();
    const rows = Object.entries(actions).flatMap(([id, action]): Row[] =>
      !newTab &&
      action.label?.toLowerCase().includes(lower) &&
      action.enabled !== false &&
      (action.view ?? "root") === view
        ? [{ kind: "command", id, action }]
        : [],
    );
    return { name: "Actions", rows };
  }, [actions, view, typed, newTab]);

  const pages = useMemo<RowGroup>(() => {
    if (view !== "root") return { name: "", rows: [] };
    const shown: FoundPage[] = typed
      ? (found?.pages ?? [])
      : recentPages
          .filter((page) => page.id !== currentPage?.id)
          .slice(0, RECENT_SHOWN)
          .map(({ id, title, modified }) => ({
            id,
            title,
            modified,
            snippet: null,
          }));
    const count = shown.length < MOST_FOUND ? shown.length : `${MOST_FOUND}+`;
    return {
      name: typed ? `Search results (${count})` : "Recent",
      rows: shown.map((page) => ({ kind: "page", id: page.id, page })),
    };
  }, [view, typed, found, recentPages, currentPage?.id]);

  const groups = useMemo(() => {
    const lower = typed.toLowerCase();
    const namesCommand =
      lower !== "" &&
      commands.rows.some(
        (row) =>
          row.kind === "command" &&
          row.action.label?.toLowerCase().startsWith(lower),
      );
    const ordered = namesCommand ? [commands, pages] : [pages, commands];
    return ordered.filter((group) => group.rows.length > 0);
  }, [commands, pages, typed]);
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);
  const selected = rows[selectedIndex];

  const runRow = useCallback(
    (row: Row | undefined, inNewTab = false) => {
      if (row?.kind === "command") void runAction(row.action);
      if (row?.kind === "page") openPage(row.page.id, inNewTab);
    },
    [openPage, runAction],
  );

  const runShownRow = useCallback(
    (row: Row | undefined, inNewTab?: boolean) => {
      if (upToDate || row?.kind === "command") runRow(row, inNewTab);
    },
    [upToDate, runRow],
  );

  const moveTo = useCallback((index: number) => {
    setSelectedIndex(index);
    listRef.current
      ?.querySelector(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, []);

  const selectUnderPointer = (event: MouseEvent, index: number) => {
    const at = { x: event.screenX, y: event.screenY };
    const last = pointerRef.current;
    pointerRef.current = at;
    if (last && (last.x !== at.x || last.y !== at.y)) setSelectedIndex(index);
  };

  useEffect(() => {
    inputRef.current?.focus();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- view is a deliberate refocus trigger
  }, [view]);

  const numbered = view !== "root" || newTab;
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (numbered && matchesShortcut(e, "menuRow")) {
        e.preventDefault();
        e.stopPropagation();
        runShownRow(rows[Number(e.key) - 1]);
        return;
      }
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          e.stopPropagation();
          moveTo(Math.max(0, Math.min(selectedIndex + 1, rows.length - 1)));
          break;
        case "ArrowUp":
          e.preventDefault();
          e.stopPropagation();
          moveTo(Math.max(selectedIndex - 1, 0));
          break;
        case "Enter":
          e.preventDefault();
          e.stopPropagation();
          runShownRow(rows[selectedIndex], e.metaKey || e.ctrlKey);
          break;
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          if (view === "root") onClose();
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
    [
      numbered,
      view,
      query,
      rows,
      selectedIndex,
      moveTo,
      runShownRow,
      onClose,
      openView,
    ],
  );

  const shortcutFor = (index: number, own?: string) => {
    if (!numbered) return own;
    return index < 9 ? digitKeys(index + 1) : undefined;
  };

  const hints = [
    ["↑↓", "Navigate"],
    ["↵", selected?.kind === "page" ? "Open" : "Select"],
    ...(selected?.kind === "page" && !newTab
      ? [[OPEN_IN_NEW_TAB, "Open in new tab"]]
      : []),
    ["Esc", view === "root" ? "Close" : "Back"],
  ];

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
            onMouseDown={(e) => {
              if (e.target !== inputRef.current) e.preventDefault();
            }}
            className="@container relative w-full h-full max-h-118.75 max-w-187.5 bg-bg rounded-xl shadow-2xl overflow-hidden border border-border animate-slide-down flex flex-col pointer-events-auto focus:outline-none"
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
                  if (listRef.current) listRef.current.scrollTop = 0;
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  newTab
                    ? "Open a page in a new tab..."
                    : view === "root"
                      ? "Search pages or type a command..."
                      : "Type to filter..."
                }
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="flex-1 min-w-0 px-4.5 py-3.5 text-[17px] bg-transparent outline-none text-text placeholder-text-muted/50"
              />
            </div>

            <div className="flex-1 min-h-0 flex">
              <div
                ref={listRef}
                className="flex-1 min-w-0 overflow-y-auto overscroll-contain p-2.5"
              >
                {found?.error && typed && view === "root" && (
                  <p role="alert" className="text-sm text-text-muted p-2.5">
                    {found.error}
                  </p>
                )}
                {rows.length === 0 && upToDate && !found?.error && (
                  <div className="text-sm font-medium opacity-50 text-text-muted p-2 [overflow-wrap:anywhere]">
                    {typed
                      ? `No results for "${typed}".`
                      : "No recent pages yet."}
                  </div>
                )}
                {groups.map((group) => (
                  <section
                    key={group === pages ? "pages" : "actions"}
                    aria-label={group.name}
                    className="space-y-0.5 mb-4 last:mb-0"
                  >
                    {view === "root" && (
                      <div className="text-xs font-medium text-text-muted px-3 py-1.5 tabular-nums">
                        {group.name}
                      </div>
                    )}
                    {group.rows.map((row) => {
                      const index = rows.indexOf(row);
                      const isSelected = index === selectedIndex;
                      return (
                        <div
                          key={row.id}
                          data-index={index}
                          data-menu-page={
                            row.kind === "page" ? row.id : undefined
                          }
                          data-selected={isSelected || undefined}
                          className="scroll-mt-9 scroll-mb-2.5"
                          onMouseMove={(e) => selectUnderPointer(e, index)}
                        >
                          {row.kind === "page" ? (
                            <FoundPageRow
                              page={row.page}
                              query={typed}
                              shortcut={shortcutFor(index)}
                              isSelected={isSelected}
                              onClick={(e) =>
                                runRow(row, e.metaKey || e.ctrlKey)
                              }
                            />
                          ) : (
                            <CommandItem
                              label={row.action.label ?? ""}
                              shortcut={shortcutFor(
                                index,
                                row.action.shortcut &&
                                  shortcutKeys(row.action.shortcut),
                              )}
                              subView={!!row.action.opens}
                              icon={row.action.icon}
                              isSelected={isSelected}
                              onClick={() => runRow(row)}
                            />
                          )}
                        </div>
                      );
                    })}
                  </section>
                ))}
              </div>
              {selected?.kind === "page" && (
                <div className="hidden @2xl:block w-[42%] shrink-0 py-2.5 pr-2.5">
                  <PagePreview id={selected.page.id} />
                </div>
              )}
            </div>

            <div className="flex-none border-t border-border px-4.5 py-2 flex items-center gap-4 text-xs text-text-muted">
              {hints.map(([key, action]) => (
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
