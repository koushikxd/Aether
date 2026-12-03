import { useState, type ComponentType, type ReactNode } from "react";
import { toast } from "sonner";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { useVault } from "../../context/VaultContext";
import { isInside, leafOf } from "../../lib/pageIds";
import { cn } from "../../lib/utils";
import { editorHandle } from "../editor/editorHandle";
import { confirmDeletePages } from "../pages/DeletePagesDialog";
import { openMovePicker } from "../pages/MovePageDialog";
import { AlertDialog, AlertDialogTitle, BottomSheetContent } from "../ui";
import {
  AddPageIcon,
  ArrowRightIcon,
  LockIcon,
  MarkdownIcon,
  MarkdownOffIcon,
  MoreHorizontalIcon,
  PinIcon,
  SearchIcon,
  TrashIcon,
} from "../icons";
import { AppBarButton } from "./AppBarButton";
import { slideTo } from "./screenSlide";

interface ItemProps {
  icon: ComponentType<{ className?: string }>;
  label: string;
  detail?: ReactNode;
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

/** Splits the sheet's rows into groups, so Delete stands apart. */
function Divider() {
  return <li aria-hidden className="mx-5 my-1 h-px bg-border" />;
}

interface PageActionsSheetProps {
  pageId: string;
  title: string;
  sourceMode: boolean;
}

/**
 * The page's overflow button and the sheet it opens: the desktop page
 * menus' actions that fit a phone, run through the same code.
 */
export function PageActionsSheet({
  pageId,
  title,
  sourceMode,
}: PageActionsSheetProps) {
  const [open, setOpen] = useState(false);
  const { pinnedIds } = usePagesData();
  const { pinPage, unpinPage, createSubPage } = usePagesActions();
  const { privateRoots, isPrivate, makePrivate, makePublic } = useVault();
  const pinned = pinnedIds.has(pageId);
  // The sheet closes first, so what the action opens takes the focus
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  let privacy: ReactNode;
  if (privateRoots.has(pageId)) {
    privacy = (
      <Item
        icon={LockIcon}
        label="Make public"
        onClick={run(() => makePublic(pageId, title))}
      />
    );
  } else if (isPrivate(pageId)) {
    const root = [...privateRoots].find((r) => isInside(pageId, r));
    privacy = (
      <Item
        icon={LockIcon}
        label="Make public"
        detail={
          root &&
          `${leafOf(root)} is private, so this page is too. Make ${leafOf(root)} public instead.`
        }
        disabled
      />
    );
  } else {
    privacy = (
      <Item
        icon={LockIcon}
        label="Make private"
        onClick={run(() => void makePrivate([pageId]))}
      />
    );
  }

  return (
    <>
      <AppBarButton aria-label="More options" onClick={() => setOpen(true)}>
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
            {privacy}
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
    </>
  );
}
