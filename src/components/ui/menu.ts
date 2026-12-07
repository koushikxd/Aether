import * as ContextMenu from "@radix-ui/react-context-menu";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

export const menuItemClass =
  "px-3 py-1.5 text-sm text-text cursor-pointer outline-none hover:bg-bg-muted focus:bg-bg-muted flex items-center gap-2 rounded-sm data-[disabled]:opacity-50 data-[disabled]:cursor-default data-[disabled]:hover:bg-transparent";

export const menuSeparatorClass = "h-px bg-border my-1";

export const menuContentClass =
  "min-w-44 bg-bg border border-border rounded-md shadow-lg py-1 z-50";

export type MenuKit = Pick<
  typeof ContextMenu,
  "Item" | "Separator" | "Sub" | "SubTrigger" | "SubContent" | "Portal"
>;

export const contextMenuKit: MenuKit = ContextMenu;
export const dropdownMenuKit: MenuKit = DropdownMenu;
