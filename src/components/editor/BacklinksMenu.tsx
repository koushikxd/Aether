import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { usePagesActions } from "../../context/PagesContext";
import { useTabs } from "../../context/TabsContext";
import { cn } from "../../lib/utils";
import { PageIcon } from "../icons";
import { backlinksLabel, useBacklinks } from "../pages/useBacklinks";
import { menuContentClass, menuItemClass } from "../ui/menu";

export function BacklinksMenu({ pageId }: { pageId: string }) {
  const { total, pages } = useBacklinks(pageId);
  const { selectPage } = usePagesActions();
  const { openInNewTab } = useTabs();
  if (total === 0) return null;

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="titlebar-no-drag h-7 shrink-0 rounded-md px-1.5 text-sm tabular-nums whitespace-nowrap text-text-muted cursor-pointer outline-none hover:bg-bg-muted hover:text-text focus-visible:bg-bg-muted data-[state=open]:bg-bg-muted data-[state=open]:text-text">
        {backlinksLabel(total)}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={cn(
            menuContentClass,
            "w-84 px-1 max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto overscroll-contain",
          )}
          align="end"
          sideOffset={4}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.stopPropagation();
            }
          }}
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
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
