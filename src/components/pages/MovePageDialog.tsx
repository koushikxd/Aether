import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { createHandle, useProvideHandle } from "../../lib/handle";
import { outermostIds, pagesToMove, parentTrail } from "../../lib/pageIds";
import { pageList } from "./pageList";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  CommandItem,
  Input,
} from "../ui";
import { ArrowUpToLineIcon, PageIcon } from "../icons";

interface Target {
  /** The parent page id handed to `move_page`, "" for the top level. */
  id: string;
  label: string;
  parentPath?: string;
}

const TOP_LEVEL: Target = { id: "", label: "Top level" };

/**
 * Moves the pages `ids` (none inside another) into `target`, "" for the top
 * level, and expands the target so they stay in sight. Resolves to whether
 * any moved; each failed move has shown its own toast.
 */
export function useMovePages() {
  const { movePage } = usePagesActions();
  return useCallback(
    async (ids: readonly string[], target: string) => {
      let moved = false;
      for (const id of pagesToMove(ids, target)) {
        if (await movePage(id, target)) moved = true;
      }
      if (moved) pageList.current?.expand(target);
      return moved;
    },
    [movePage],
  );
}

const openHandle = createHandle<(ids: string[]) => void>();

/** Opens the picker that moves the pages `ids`, with their sub-pages, into the page the user picks. */
export function openMovePicker(ids: string[]) {
  if (ids.length > 0) openHandle.current?.(outermostIds(ids));
}

/** The "Move to..." picker, for the row menu, the selection bar, and the command menu. */
export function MovePageDialog() {
  const { pages } = usePagesData();
  const movePages = useMovePages();
  const [ids, setIds] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const open = useCallback((picked: string[]) => {
    setIds(picked);
    setQuery("");
    setSelectedIndex(0);
  }, []);
  useProvideHandle(openHandle, open);

  const targets = useMemo<Target[]>(() => {
    if (!ids) return [];
    const allowed = (target: string) => pagesToMove(ids, target).length > 0;
    const options = pages
      .filter((page) => allowed(page.id))
      .map((page) => ({
        id: page.id,
        label: page.title,
        parentPath: parentTrail(page.id) || undefined,
      }));
    const all = allowed("") ? [TOP_LEVEL, ...options] : options;
    const lower = query.trim().toLowerCase();
    if (!lower) return all;
    return all.filter((target) =>
      `${target.label} ${target.parentPath ?? ""}`
        .toLowerCase()
        .includes(lower),
    );
  }, [ids, pages, query]);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${selectedIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const close = useCallback(() => setIds(null), []);

  const moveTo = useCallback(
    async (target: string) => {
      if (!ids) return;
      setIds(null);
      await movePages(ids, target);
    },
    [ids, movePages],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          e.stopPropagation();
          setSelectedIndex((i) => Math.min(i + 1, targets.length - 1));
          break;
        case "ArrowUp":
          e.preventDefault();
          e.stopPropagation();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case "Enter": {
          e.preventDefault();
          e.stopPropagation();
          const target = targets[selectedIndex];
          if (target) void moveTo(target.id);
          break;
        }
      }
    },
    [targets, selectedIndex, moveTo],
  );

  return (
    <AlertDialog
      open={ids !== null}
      onOpenChange={(isOpen) => !isOpen && close()}
    >
      <AlertDialogContent
        data-move-picker
        aria-describedby={undefined}
        // AlertDialog focuses its Cancel button by default, and this has none
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
        // A column whose list shrinks, so the picker fits a 400 px tall window
        className="max-w-lg flex flex-col gap-3 p-4"
      >
        <AlertDialogTitle className="text-base font-medium text-text">
          {ids && ids.length > 1 ? `Move ${ids.length} pages to` : "Move to"}
        </AlertDialogTitle>
        <Input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search pages..."
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        <div
          ref={listRef}
          className="max-h-80 min-h-0 overflow-y-auto space-y-0.5"
        >
          {targets.length === 0 ? (
            <div className="text-sm font-medium opacity-50 text-text-muted p-2">
              {query.trim()
                ? `No pages match "${query.trim()}".`
                : "No other pages to move to."}
            </div>
          ) : (
            targets.map((target, i) => (
              <div key={target.id} data-index={i}>
                <CommandItem
                  label={target.label}
                  subtitle={target.parentPath}
                  icon={
                    target.id ? (
                      <PageIcon className="w-4.5 h-4.5 stroke-[1.5]" />
                    ) : (
                      <ArrowUpToLineIcon className="w-4.5 h-4.5 stroke-[1.5]" />
                    )
                  }
                  isSelected={selectedIndex === i}
                  onClick={() => void moveTo(target.id)}
                />
              </div>
            ))
          )}
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
