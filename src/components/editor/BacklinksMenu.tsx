import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { usePagesActions } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";
import { cn } from "../../lib/utils";
import { ChevronRightIcon, LinkIcon, PageIcon } from "../icons";
import { backlinksLabel, useBacklinks } from "../pages/useBacklinks";
import { menuContentClass, menuItemClass } from "../ui/menu";

export function BacklinksMenu({ pageId }: { pageId: string }) {
  const { total, pages } = useBacklinks(pageId);
  const { selectPage } = usePagesActions();
  const { openInNewTab } = useTabs();
  if (total === 0) return null;

  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger
        className={`${menuItemClass} data-[state=open]:bg-bg-muted`}
      >
        <LinkIcon className="w-4 h-4 stroke-[1.6]" />
        <span className="flex-1 tabular-nums">{backlinksLabel(total)}</span>
        <ChevronRightIcon className="w-4 h-4 stroke-[1.6] text-text-muted" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          className={cn(
            menuContentClass,
            "w-84 px-1 max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto overscroll-contain",
          )}
          sideOffset={4}
          collisionPadding={8}
        >
          {pages.map(({ id, title, line }) => (
            <DropdownMenu.Item
              key={id}
              textValue={title}
              className={cn(menuItemClass, "items-start px-2")}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey) openInNewTab(id);
                else void selectPage(id);
              }}
            >
              <PageIcon className="mt-0.5 w-4 h-4 stroke-[1.6] text-text-muted shrink-0" />
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block truncate">
                  {title}
                </span>
                <span
                  dir="auto"
                  className="text-xs text-text-muted line-clamp-2 wrap-anywhere"
                >
                  {line}
                </span>
              </span>
            </DropdownMenu.Item>
          ))}
          {total > pages.length && (
            <DropdownMenu.Label className="px-2 py-1.5 text-xs text-text-muted">
              and {total - pages.length} more
            </DropdownMenu.Label>
          )}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}
