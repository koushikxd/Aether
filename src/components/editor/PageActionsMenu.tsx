import { Fragment } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { cn } from "../../lib/utils";
import { IconButton, Tooltip } from "../ui";
import {
  dropdownMenuKit,
  menuContentClass,
  menuItemClass,
  menuSeparatorClass,
} from "../ui/menu";
import { MoreHorizontalIcon } from "../icons";
import { PageMenuItems } from "../pages/PageMenuItems";
import { BacklinksMenu } from "./BacklinksMenu";
import { PageInfo } from "./PageInfo";
import { PAGE_EXPORT_IDS, PAGE_EXPORTS, type PageExportId } from "./pageExport";

interface PageActionsMenuProps {
  page: { id: string; title: string; modified: number };
  inWorkspace: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exportOpen: boolean;
  onExportOpenChange: (open: boolean) => void;
  runExport: (id: PageExportId) => Promise<boolean>;
  getText: () => string;
}

export function PageActionsMenu({
  page,
  inWorkspace,
  open,
  onOpenChange,
  exportOpen,
  onExportOpenChange,
  runExport,
  getText,
}: PageActionsMenuProps) {
  const exportItems = PAGE_EXPORT_IDS.map((id) => {
    const { label, Icon, separated, workspaceOnly } = PAGE_EXPORTS[id];
    if (workspaceOnly && !inWorkspace) return null;
    return (
      <Fragment key={id}>
        {separated && <DropdownMenu.Separator className={menuSeparatorClass} />}
        <DropdownMenu.Item
          className={menuItemClass}
          onSelect={() => void runExport(id)}
        >
          <Icon className="w-4 h-4 stroke-[1.6]" />
          {label}
        </DropdownMenu.Item>
      </Fragment>
    );
  });

  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <Tooltip content="More">
        <DropdownMenu.Trigger asChild>
          <IconButton aria-label="More page actions">
            <MoreHorizontalIcon className="w-4.5 h-4.5 stroke-[1.6]" />
          </IconButton>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={cn(menuContentClass, "min-w-72")}
          sideOffset={5}
          align="end"
          updatePositionStrategy="always"
          onCloseAutoFocus={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.stopPropagation();
            }
          }}
        >
          {inWorkspace ? (
            <>
              <PageMenuItems
                kit={dropdownMenuKit}
                pageId={page.id}
                title={page.title}
                reveal
                exportItems={exportItems}
                exportOpen={exportOpen}
                onExportOpenChange={onExportOpenChange}
              />
              <DropdownMenu.Separator className={menuSeparatorClass} />
              <BacklinksMenu pageId={page.id} />
              <PageInfo
                pageId={page.id}
                modified={page.modified}
                getText={getText}
              />
            </>
          ) : (
            exportItems
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
