import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { useSettings } from "../../context/SettingsContext";
import { useTabs } from "../../context/TabsContext";
import { leafOf, parentOf } from "../../lib/pageIds";
import { buildPageTree, type PageNode } from "../../lib/pageTree";
import { cn } from "../../lib/utils";
import { menuContentClass, menuItemClass } from "../ui/menu";
import { ChevronRightIcon, PageIcon } from "../icons";
import { revealInSidebar } from "../pages/revealInSidebar";
import { editorHandle } from "./editorHandle";

const OPEN_DELAY_MS = 300;
const CLOSE_DELAY_MS = 200;
const MAX_CRUMBS = 4;

interface Hover {
  open: boolean;
  setOpen: (open: boolean) => void;
  enter: () => void;
  leave: () => void;
}

function useHoverOpen(): Hover {
  const [open, setOpenState] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const later = (next: boolean, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpenState(next), delay);
  };
  return {
    open,
    setOpen: (next) => {
      window.clearTimeout(timer.current);
      setOpenState(next);
    },
    enter: () => later(true, open ? 0 : OPEN_DELAY_MS),
    leave: () => later(false, CLOSE_DELAY_MS),
  };
}

const CrumbHover = createContext<Hover>({
  open: false,
  setOpen: () => {},
  enter: () => {},
  leave: () => {},
});

type OpenPage = (id: string, event: React.MouseEvent) => void;

interface CrumbNode {
  page: { id: string; title: string };
  children: CrumbNode[];
}

interface PageItemsProps {
  nodes: CrumbNode[];
  currentId: string;
  onOpen: OpenPage;
}

const itemClass = cn(menuItemClass, "max-w-72 data-[state=open]:bg-bg-muted");

const crumbMenuClass = cn(
  menuContentClass,
  "px-1 max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto",
);

function PageItems({ nodes, currentId, onOpen }: PageItemsProps) {
  const hover = useContext(CrumbHover);
  return nodes.map(({ page, children }) => {
    const label = (
      <>
        <PageIcon className="w-4 h-4 stroke-[1.6] text-text-muted shrink-0" />
        <span dir="auto" className="flex-1 min-w-0 truncate">
          {page.title}
        </span>
      </>
    );
    const current = page.id === currentId ? "page" : undefined;
    const open = (event: React.MouseEvent) => {
      hover.setOpen(false);
      onOpen(page.id, event);
    };
    if (children.length === 0) {
      return (
        <DropdownMenu.Item
          key={page.id}
          className={itemClass}
          aria-current={current}
          onClick={open}
        >
          {label}
        </DropdownMenu.Item>
      );
    }
    return (
      <DropdownMenu.Sub key={page.id}>
        <DropdownMenu.SubTrigger
          className={itemClass}
          aria-current={current}
          onClick={open}
        >
          {label}
          <ChevronRightIcon className="w-4 h-4 stroke-[1.6] text-text-muted shrink-0" />
        </DropdownMenu.SubTrigger>
        <DropdownMenu.Portal>
          <DropdownMenu.SubContent
            className={crumbMenuClass}
            sideOffset={4}
            onPointerEnter={hover.enter}
            onPointerLeave={hover.leave}
          >
            <PageItems nodes={children} currentId={currentId} onOpen={onOpen} />
          </DropdownMenu.SubContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Sub>
    );
  });
}

interface CrumbProps {
  label: ReactNode;
  ariaLabel?: string;
  current?: boolean;
  onClick?: (event: React.MouseEvent) => void;
  menu: ReactNode;
}

function crumbClass(current?: boolean) {
  return cn(
    "titlebar-no-drag h-7 max-w-50 shrink-0 truncate rounded-md px-1.5 text-sm outline-none hover:bg-bg-muted hover:text-text focus-visible:bg-bg-muted data-[state=open]:bg-bg-muted",
    current ? "text-text" : "text-text-muted",
  );
}

function Crumb({ label, ariaLabel, current, onClick, menu }: CrumbProps) {
  const hover = useHoverOpen();
  const editorHadFocus = useRef(false);
  return (
    <DropdownMenu.Root
      open={hover.open}
      onOpenChange={(open) => {
        if (open) editorHadFocus.current = hasEditorFocus();
        hover.setOpen(open);
      }}
      modal={false}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          aria-current={current ? "page" : undefined}
          onPointerDown={(e) => e.preventDefault()}
          onPointerEnter={() => {
            if (!hover.open) editorHadFocus.current = hasEditorFocus();
            hover.enter();
          }}
          onPointerLeave={hover.leave}
          onClick={onClick}
          dir="auto"
          className={crumbClass(current)}
        >
          {label}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={crumbMenuClass}
          align="start"
          sideOffset={4}
          onPointerEnter={hover.enter}
          onPointerLeave={hover.leave}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (editorHadFocus.current) editorHandle.current?.focus();
          }}
        >
          <CrumbHover.Provider value={hover}>{menu}</CrumbHover.Provider>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function hasEditorFocus() {
  const focused = document.activeElement;
  return !!focused && !!editorHandle.current?.contains(focused);
}

function Separator() {
  return (
    <span aria-hidden className="shrink-0 text-sm text-text-muted/60">
      /
    </span>
  );
}

export function Breadcrumbs({
  pageId,
  title,
}: {
  pageId: string;
  title: string;
}) {
  const { pages } = usePagesData();
  const { selectPage } = usePagesActions();
  const { openInNewTab } = useTabs();
  const { pageOrder } = useSettings().settings;

  const { levels, titles } = useMemo(() => {
    const roots = buildPageTree(pages, pageOrder);
    const byParent = new Map<string, PageNode[]>([["", roots]]);
    const named = new Map<string, string>();
    const visit = (nodes: PageNode[]) => {
      for (const { page, children } of nodes) {
        named.set(page.id, page.title);
        byParent.set(page.id, children);
        visit(children);
      }
    };
    visit(roots);
    return { levels: byParent, titles: named };
  }, [pages, pageOrder]);
  const existing = useMemo(() => new Set(pages.map((p) => p.id)), [pages]);

  const path: string[] = [];
  for (let id = pageId; id; id = parentOf(id)) path.unshift(id);
  const titleOf = (id: string) =>
    id === pageId ? title : (titles.get(id) ?? leafOf(id));

  const open: OpenPage = (id, event) => {
    if (!existing.has(id)) return;
    if (event.metaKey || event.ctrlKey) openInNewTab(id);
    else void selectPage(id);
  };

  const crumb = (id: string) => (
    <Crumb
      key={id}
      label={titleOf(id)}
      current={id === pageId}
      onClick={(event) => open(id, event)}
      menu={
        <PageItems
          nodes={levels.get(parentOf(id)) ?? []}
          currentId={id}
          onOpen={open}
        />
      }
    />
  );

  const topCrumb = (id: string) => (
    <button
      key={id}
      type="button"
      aria-current={id === pageId ? "page" : undefined}
      onPointerDown={(e) => e.preventDefault()}
      onClick={(event) => {
        if (id === pageId) revealInSidebar.current?.(id);
        else open(id, event);
      }}
      dir="auto"
      className={crumbClass(id === pageId)}
    >
      {titleOf(id)}
    </button>
  );

  const hidden = path.length > MAX_CRUMBS ? path.slice(1, -2) : [];
  const shown = hidden.length ? [path[0], null, ...path.slice(-2)] : path;

  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex items-center gap-0.5">
      {shown.map((id, i) => (
        <Fragment key={id ?? "hidden"}>
          {i > 0 && <Separator />}
          {id === null ? (
            <Crumb
              key="hidden"
              label="…"
              ariaLabel="Show hidden parent pages"
              menu={
                <PageItems
                  nodes={hidden.map((hiddenId) => ({
                    page: { id: hiddenId, title: titleOf(hiddenId) },
                    children: [],
                  }))}
                  currentId={pageId}
                  onOpen={open}
                />
              }
            />
          ) : i === 0 ? (
            topCrumb(id)
          ) : (
            crumb(id)
          )}
        </Fragment>
      ))}
    </nav>
  );
}
