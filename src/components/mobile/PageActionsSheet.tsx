import { useState, type ComponentType } from "react";
import { toast } from "sonner";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { leafOf, parentOf } from "../../lib/pageIds";
import { cn } from "../../lib/utils";
import type { Backlinks } from "../../services/pages";
import { useGit } from "../../context/GitContext";
import { NO_HISTORY, PageHistoryDialog } from "../editor/PageHistoryDialog";
import { editorHandle } from "../editor/editorHandle";
import { scrollToCurrent } from "../editor/Outline";
import { MIN_HEADINGS, type PageOutline } from "../editor/pageOutline";
import { confirmDeletePages } from "../pages/DeletePagesDialog";
import { openMovePicker } from "../pages/MovePageDialog";
import { backlinksLabel, useBacklinks } from "../pages/useBacklinks";
import { usePrivacyAction } from "../vault/privacyAction";
import { AlertDialog, AlertDialogTitle, BottomSheetContent } from "../ui";
import {
  AddPageIcon,
  ArrowRightIcon,
  CornerDownRightIcon,
  GitCommitIcon,
  HistoryIcon,
  LinkIcon,
  ListIcon,
  LockIcon,
  MarkdownIcon,
  MarkdownOffIcon,
  MoreHorizontalIcon,
  PageIcon,
  PinIcon,
  SearchIcon,
  TrashIcon,
} from "../icons";
import { AppBarButton } from "./AppBarButton";
import { slideTo } from "./screenSlide";

interface ItemProps {
  icon: ComponentType<{ className?: string }>;
  label: string;
  detail?: string | null;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

function Item({
  icon: Icon,
  label,
  detail,
  danger,
  disabled,
  onClick,
}: ItemProps) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "w-full min-h-14 flex items-center gap-4 px-5 py-2 text-left text-base cursor-pointer disabled:cursor-default",
          danger ? "text-red-500" : "text-text",
        )}
      >
        <Icon className="w-5 h-5 stroke-[1.6] shrink-0" />
        <span className={cn("min-w-0", disabled && "opacity-50")}>
          {label}
          {detail && (
            <span className="block text-sm text-text-muted">{detail}</span>
          )}
        </span>
      </button>
    </li>
  );
}

interface PathSheetProps {
  pageId: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function PathSheet({ pageId, title, open, onOpenChange }: PathSheetProps) {
  const { pages } = usePagesData();
  const { selectPage } = usePagesActions();
  const titles = new Map(pages.map((page) => [page.id, page.title]));
  const path: string[] = [];
  for (let id = pageId; id; id = parentOf(id)) path.unshift(id);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <BottomSheetContent
        aria-describedby={undefined}
        onOverlayClick={() => onOpenChange(false)}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="gap-0 px-0"
      >
        <AlertDialogTitle className="px-5 pt-1 pb-5 text-center text-base font-medium text-text">
          Breadcrumb
        </AlertDialogTitle>
        <ol className="mx-4 mb-4 rounded-xl bg-bg-muted divide-y divide-border overflow-hidden">
          {path.map((id, i) => {
            const current = id === pageId;
            const name = current ? title : titles.get(id);
            return (
              <li key={id}>
                <button
                  type="button"
                  disabled={current || name === undefined}
                  aria-current={current ? "page" : undefined}
                  onClick={() => {
                    onOpenChange(false);
                    slideTo(id, true);
                    void selectPage(id);
                  }}
                  className="w-full min-h-14 flex items-center gap-3 px-4 text-left text-base text-text cursor-pointer disabled:cursor-default"
                >
                  {i > 0 && (
                    <CornerDownRightIcon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted shrink-0" />
                  )}
                  <PageIcon className="w-5.5 h-5.5 stroke-[1.5] text-text-muted shrink-0" />
                  <span dir="auto" className="min-w-0 truncate">
                    {name ?? leafOf(id)}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </BottomSheetContent>
    </AlertDialog>
  );
}

interface OutlineSheetProps {
  outline: PageOutline;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function OutlineSheet({ outline, open, onOpenChange }: OutlineSheetProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <BottomSheetContent
        aria-describedby={undefined}
        onOverlayClick={() => onOpenChange(false)}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="gap-0 px-0 overflow-hidden"
      >
        <AlertDialogTitle className="px-5 pt-1 pb-3 text-center text-base font-medium text-text">
          Outline
        </AlertDialogTitle>
        <ul
          ref={scrollToCurrent}
          className="relative min-h-0 px-2 overflow-y-auto overscroll-contain"
        >
          {outline.headings.map(({ text, depth }, i) => (
            <li key={i} className={cn(depth === 0 && "not-first:mt-2")}>
              <button
                type="button"
                aria-current={i === outline.current ? "location" : undefined}
                onClick={() => {
                  onOpenChange(false);
                  editorHandle.current?.outline.show(i);
                }}
                className={cn(
                  "w-full px-3 rounded-xl text-left cursor-pointer",
                  depth === 0
                    ? "min-h-12 text-base font-semibold text-text"
                    : "min-h-11 text-sm text-text-muted",
                  i === outline.current && "bg-bg-muted text-text",
                )}
              >
                <span dir="auto" className="block truncate">
                  {text}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </BottomSheetContent>
    </AlertDialog>
  );
}

interface BacklinksSheetProps {
  backlinks: Backlinks;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function BacklinksSheet({
  backlinks,
  open,
  onOpenChange,
}: BacklinksSheetProps) {
  const { selectPage } = usePagesActions();
  const { total, pages } = backlinks;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <BottomSheetContent
        aria-describedby={undefined}
        onOverlayClick={() => onOpenChange(false)}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="gap-0 px-0 overflow-hidden"
      >
        <AlertDialogTitle className="px-5 pt-1 pb-3 text-center text-base font-medium text-text">
          {backlinksLabel(total)}
        </AlertDialogTitle>
        <ul className="min-h-0 px-2 overflow-y-auto overscroll-contain">
          {pages.map(({ id, title, line }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  slideTo(id);
                  void selectPage(id);
                }}
                className="w-full min-h-14 flex items-start gap-3 px-3 py-2 text-left text-base text-text cursor-pointer"
              >
                <PageIcon className="mt-0.5 w-5 h-5 stroke-[1.5] text-text-muted shrink-0" />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate">
                    {title}
                  </span>
                  <span
                    dir="auto"
                    className="text-sm text-text-muted line-clamp-2 wrap-anywhere"
                  >
                    {line}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {total > pages.length && (
            <li className="px-3 py-2 text-sm text-text-muted">
              and {total - pages.length} more
            </li>
          )}
        </ul>
      </BottomSheetContent>
    </AlertDialog>
  );
}

function Divider() {
  return <li aria-hidden className="mx-5 my-1 h-px bg-border" />;
}

interface PageActionsSheetProps {
  pageId: string;
  title: string;
  sourceMode: boolean;
}

export function PageActionsSheet({
  pageId,
  title,
  sourceMode,
}: PageActionsSheetProps) {
  const [open, setOpen] = useState(false);
  const [pathOpen, setPathOpen] = useState(false);
  const [outline, setOutline] = useState<PageOutline | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { repo } = useGit();
  const [backlinksOpen, setBacklinksOpen] = useState(false);
  const backlinks = useBacklinks(pageId);
  const { pinnedIds } = usePagesData();
  const { pinPage, unpinPage, createSubPage } = usePagesActions();
  const pinned = pinnedIds.has(pageId);
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  const privacy = usePrivacyAction(pageId, title);

  return (
    <>
      <AppBarButton
        aria-label="More options"
        onClick={() => {
          setOutline(
            sourceMode ? null : (editorHandle.current?.outline.read() ?? null),
          );
          setOpen(true);
        }}
      >
        <MoreHorizontalIcon className="w-5.5 h-5.5 rotate-90" />
      </AppBarButton>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <BottomSheetContent
          aria-describedby={undefined}
          onOverlayClick={() => setOpen(false)}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="gap-0 px-0"
        >
          <AlertDialogTitle
            dir="auto"
            className="truncate px-5 pt-2 pb-2 text-sm font-medium text-text-muted"
          >
            {title}
          </AlertDialogTitle>
          <ul>
            <Item
              icon={PinIcon}
              label={pinned ? "Unpin" : "Pin"}
              onClick={run(async () => {
                if (pinned) {
                  if (await unpinPage(pageId)) toast.success("Page unpinned");
                } else if (await pinPage(pageId)) {
                  toast.success("Page pinned");
                }
              })}
            />
            {parentOf(pageId) && (
              <Item
                icon={GitCommitIcon}
                label="View breadcrumbs"
                onClick={run(() => setPathOpen(true))}
              />
            )}
            {outline && outline.headings.length >= MIN_HEADINGS && (
              <Item
                icon={ListIcon}
                label="Outline"
                onClick={run(() => setOutlineOpen(true))}
              />
            )}
            <Item
              icon={HistoryIcon}
              label="Page history"
              detail={repo ? null : NO_HISTORY}
              disabled={!repo}
              onClick={run(() => setHistoryOpen(true))}
            />
            {backlinks.total > 0 && (
              <Item
                icon={LinkIcon}
                label={backlinksLabel(backlinks.total)}
                onClick={run(() => setBacklinksOpen(true))}
              />
            )}
            {!sourceMode && (
              <Item
                icon={SearchIcon}
                label="Find in page"
                onClick={run(() => editorHandle.current?.find(false))}
              />
            )}
            <Item
              icon={sourceMode ? MarkdownOffIcon : MarkdownIcon}
              label={sourceMode ? "View formatted" : "View Markdown source"}
              onClick={run(() => editorHandle.current?.toggleSourceMode())}
            />
            <Divider />
            <Item
              icon={AddPageIcon}
              label="New sub-page"
              onClick={run(() => {
                slideTo(null);
                void createSubPage(pageId);
              })}
            />
            <Item
              icon={LockIcon}
              label={privacy.label}
              detail={privacy.detail}
              disabled={!privacy.run}
              onClick={privacy.run ? run(privacy.run) : undefined}
            />
            <Item
              icon={ArrowRightIcon}
              label="Move to..."
              onClick={run(() => openMovePicker([pageId]))}
            />
            <Divider />
            <Item
              icon={TrashIcon}
              label="Delete"
              danger
              onClick={run(() => void confirmDeletePages([pageId]))}
            />
          </ul>
        </BottomSheetContent>
      </AlertDialog>
      <PathSheet
        pageId={pageId}
        title={title}
        open={pathOpen}
        onOpenChange={setPathOpen}
      />
      {historyOpen && (
        <PageHistoryDialog
          pageId={pageId}
          title={title}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      <BacklinksSheet
        backlinks={backlinks}
        open={backlinksOpen}
        onOpenChange={setBacklinksOpen}
      />
      {outline && (
        <OutlineSheet
          outline={outline}
          open={outlineOpen}
          onOpenChange={setOutlineOpen}
        />
      )}
    </>
  );
}
