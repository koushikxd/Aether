import type { ReactNode } from "react";
import { toast } from "sonner";
import { usePagesActions, usePagesData } from "../../context/PagesContext";
import { parentOf } from "../../lib/pageIds";
import {
  menuContentClass,
  menuItemClass,
  menuSeparatorClass,
  type MenuKit,
} from "../ui/menu";
import { PrivacyMenuItem } from "../vault/PrivacyMenuItem";
import {
  AddPageIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckSquareIcon,
  ChevronRightIcon,
  CopyIcon,
  PanelLeftIcon,
  PinIcon,
  ShareIcon,
  TrashIcon,
} from "../icons";
import { copyPagePath } from "./copyPagePath";
import { confirmDeletePages } from "./DeletePagesDialog";
import { openMovePicker } from "./MovePageDialog";
import { revealInSidebar } from "./revealInSidebar";

interface PageMenuItemsProps {
  kit: MenuKit;
  pageId: string;
  title: string;
  reveal?: boolean;
  exportItems?: ReactNode;
  exportOpen?: boolean;
  onExportOpenChange?: (open: boolean) => void;
  onNewSubPage?: () => void;
  onSelectMultiple?: () => void;
}

const iconClass = "w-4 h-4 stroke-[1.6]";

export function PageMenuItems({
  kit,
  pageId,
  title,
  reveal,
  exportItems,
  exportOpen,
  onExportOpenChange,
  onNewSubPage,
  onSelectMultiple,
}: PageMenuItemsProps) {
  const { pinnedIds } = usePagesData();
  const { pinPage, unpinPage, duplicatePage, movePage, createSubPage } =
    usePagesActions();
  const isPinned = pinnedIds.has(pageId);
  const parentId = parentOf(pageId);

  const togglePin = async () => {
    if (isPinned) {
      if (await unpinPage(pageId)) toast.success("Page unpinned");
    } else if (await pinPage(pageId)) {
      toast.success("Page pinned");
    }
  };

  return (
    <>
      {reveal && (
        <kit.Item
          className={menuItemClass}
          onSelect={() => revealInSidebar.current?.(pageId)}
        >
          <PanelLeftIcon className={iconClass} />
          Reveal in sidebar
        </kit.Item>
      )}
      <kit.Item className={menuItemClass} onSelect={() => void togglePin()}>
        <PinIcon className={iconClass} />
        {isPinned ? "Unpin" : "Pin"}
      </kit.Item>
      {exportItems && (
        <kit.Sub open={exportOpen} onOpenChange={onExportOpenChange}>
          <kit.SubTrigger
            className={`${menuItemClass} data-[state=open]:bg-bg-muted`}
          >
            <ShareIcon className={iconClass} />
            <span className="flex-1">Copy and export</span>
            <ChevronRightIcon className="w-4 h-4 stroke-[1.6] text-text-muted" />
          </kit.SubTrigger>
          <kit.Portal>
            <kit.SubContent className={menuContentClass} sideOffset={4}>
              {exportItems}
            </kit.SubContent>
          </kit.Portal>
        </kit.Sub>
      )}
      <kit.Separator className={menuSeparatorClass} />
      <kit.Item
        className={menuItemClass}
        onSelect={onNewSubPage ?? (() => void createSubPage(pageId))}
      >
        <AddPageIcon className={iconClass} />
        New sub-page
      </kit.Item>
      <kit.Item
        className={menuItemClass}
        onSelect={() => void duplicatePage(pageId)}
      >
        <CopyIcon className={iconClass} />
        Duplicate
      </kit.Item>
      <kit.Item
        className={menuItemClass}
        onSelect={() => void copyPagePath(pageId)}
      >
        <CopyIcon className={iconClass} />
        Copy file path
      </kit.Item>
      {onSelectMultiple && (
        <kit.Item className={menuItemClass} onSelect={onSelectMultiple}>
          <CheckSquareIcon className={iconClass} />
          Select multiple
        </kit.Item>
      )}
      <kit.Separator className={menuSeparatorClass} />
      <PrivacyMenuItem
        kit={kit}
        id={pageId}
        title={title}
        className={menuItemClass}
      />
      <kit.Separator className={menuSeparatorClass} />
      <kit.Item
        className={menuItemClass}
        onSelect={() => openMovePicker([pageId])}
      >
        <ArrowRightIcon className={iconClass} />
        Move to...
      </kit.Item>
      {parentId && (
        <kit.Item
          className={menuItemClass}
          onSelect={() => void movePage(pageId, parentOf(parentId))}
        >
          <ArrowUpIcon className={iconClass} />
          Move to parent page
        </kit.Item>
      )}
      <kit.Separator className={menuSeparatorClass} />
      <kit.Item
        className={`${menuItemClass} text-red-500 hover:text-red-500 focus:text-red-500`}
        onSelect={() => void confirmDeletePages([pageId])}
      >
        <TrashIcon className={iconClass} />
        Delete
      </kit.Item>
    </>
  );
}
