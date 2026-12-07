import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { IconButton, Tooltip } from "../ui";
import {
  menuContentClass,
  menuItemClass,
  menuSeparatorClass,
} from "../ui/menu";
import { CheckIcon, ChevronDownIcon, SortIcon } from "../icons";
import type { SortDirection } from "../../lib/pageTree";
import {
  directionLabels,
  firstDirection,
  type SortOption,
} from "./sidebarSort";

interface Sort<By extends string> {
  by: By;
  direction: SortDirection;
}

interface SectionHeaderProps<By extends string> {
  label: string;
  open: boolean;
  onToggle: () => void;
  sortLabel: string;
  options: readonly SortOption<By>[];
  sort: Sort<By>;
  onSort: (sort: Sort<By>) => void;
  touch?: boolean;
}

function Choice({ value, label }: { value: string; label: string }) {
  return (
    <DropdownMenu.RadioItem value={value} className={menuItemClass}>
      <span className="w-4 h-4 shrink-0">
        <DropdownMenu.ItemIndicator>
          <CheckIcon className="w-4 h-4" />
        </DropdownMenu.ItemIndicator>
      </span>
      {label}
    </DropdownMenu.RadioItem>
  );
}

export function SectionHeader<By extends string>({
  label,
  open,
  onToggle,
  sortLabel,
  options,
  sort,
  onSort,
  touch = false,
}: SectionHeaderProps<By>) {
  const directions = directionLabels(sort.by);
  return (
    <div
      className={
        touch
          ? "flex items-center gap-1 pl-5 pr-2 pt-3"
          : "flex items-center gap-1 pl-2 pr-1 h-7"
      }
    >
      <h2 className="flex-1 min-w-0">
        <button
          type="button"
          tabIndex={-1}
          aria-expanded={open}
          onClick={onToggle}
          className={`w-full flex items-center gap-0.5 font-medium text-text-muted hover:text-text cursor-pointer outline-none ${touch ? "min-h-10 text-[13px]" : "text-xs"}`}
        >
          {label}
          <ChevronDownIcon
            className={`w-3.5 h-3.5 stroke-[1.8] transition-transform ${open ? "" : "-rotate-90"}`}
          />
        </button>
      </h2>
      <DropdownMenu.Root>
        <Tooltip content="Sort">
          <DropdownMenu.Trigger asChild>
            <IconButton aria-label={sortLabel} size={touch ? "xl" : "xs"}>
              <SortIcon className="w-3.5 h-3.5 stroke-[1.8]" />
            </IconButton>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className={menuContentClass}
            sideOffset={4}
            align="end"
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <DropdownMenu.RadioGroup
              value={sort.by}
              onValueChange={(value) => {
                const option = options.find((o) => o.by === value);
                if (option) {
                  onSort({ by: option.by, direction: firstDirection(value) });
                }
              }}
            >
              {options.map((option) => (
                <Choice
                  key={option.by}
                  value={option.by}
                  label={option.label}
                />
              ))}
            </DropdownMenu.RadioGroup>
            {sort.by !== "manual" && (
              <>
                <DropdownMenu.Separator className={menuSeparatorClass} />
                <DropdownMenu.RadioGroup
                  value={sort.direction}
                  onValueChange={(value) => {
                    if (value === "asc" || value === "desc") {
                      onSort({ by: sort.by, direction: value });
                    }
                  }}
                >
                  <Choice value="asc" label={directions.asc} />
                  <Choice value="desc" label={directions.desc} />
                </DropdownMenu.RadioGroup>
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
