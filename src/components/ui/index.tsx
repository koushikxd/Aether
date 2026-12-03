import * as React from "react";
import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Tooltip } from "./Tooltip";
import { ChevronRightIcon } from "../icons";

export { Tooltip, TooltipProvider } from "./Tooltip";
export { Button } from "./Button";
export { Input } from "./Input";
export { Select } from "./Select";
export { TruncateMiddle } from "./TruncateMiddle";
export { BottomSheetContent, closeTopSheet, useSheetOpen } from "./BottomSheet";
export {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "./AlertDialog";

interface ToolbarButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  isActive?: boolean;
  children: ReactNode;
  /** Shown in the tooltip after the title, and kept out of the button's name. */
  shortcut?: string;
}

export function ToolbarButton({
  isActive = false,
  className = "",
  children,
  title,
  shortcut,
  ...props
}: ToolbarButtonProps) {
  const button = (
    <button
      className={cn(
        "h-7 w-7 flex items-center justify-center text-sm rounded transition-colors shrink-0",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1",
        isActive
          ? "bg-bg-muted text-text"
          : "hover:bg-bg-muted text-text-muted",
        className,
      )}
      tabIndex={-1}
      aria-label={title}
      aria-pressed={isActive}
      {...props}
    >
      {children}
    </button>
  );

  if (title) {
    return (
      <Tooltip content={shortcut ? `${title} (${shortcut})` : title}>
        {button}
      </Tooltip>
    );
  }

  return button;
}

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  variant?: "primary" | "default" | "secondary" | "ghost" | "outline";
  title?: string;
  /** Shown in the tooltip after the title, and kept out of the button's name. */
  shortcut?: string;
}

const iconButtonSizes = {
  xs: "w-6 h-6",
  sm: "w-7 h-7",
  md: "w-8 h-8",
  lg: "w-9 h-9",
  xl: "w-10 h-10",
};

const iconButtonVariants = {
  primary: "bg-accent text-text-inverse hover:bg-accent/90",
  default: "bg-bg-emphasis text-text hover:bg-bg-muted",
  secondary: "bg-bg-muted text-text hover:bg-bg-emphasis",
  ghost: "hover:bg-bg-muted text-text-muted hover:text-text",
  outline:
    "border border-border text-text-muted hover:bg-bg-muted hover:text-text",
};

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      className,
      children,
      title,
      shortcut,
      size = "sm",
      variant = "ghost",
      ...props
    },
    ref,
  ) => {
    const button = (
      <button
        ref={ref}
        className={cn(
          "flex items-center justify-center rounded-md transition-colors",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1",
          "disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
          iconButtonSizes[size],
          iconButtonVariants[variant],
          className,
        )}
        tabIndex={-1}
        aria-label={title}
        {...props}
      >
        {children}
      </button>
    );

    if (title) {
      return (
        <Tooltip content={shortcut ? `${title} (${shortcut})` : title}>
          {button}
        </Tooltip>
      );
    }

    return button;
  },
);
IconButton.displayName = "IconButton";

interface CommandItemProps {
  label: string;
  subtitle?: ReactNode;
  shortcut?: string;
  /** Shows a chevron: the row opens a sub-view. */
  subView?: boolean;
  icon?: ReactNode;
  iconText?: string;
  variant?: "page" | "command";
  isSelected?: boolean;
  onClick?: () => void;
}

export function CommandItem({
  label,
  subtitle,
  shortcut,
  subView,
  icon,
  iconText,
  variant = "command",
  isSelected = false,
  onClick,
}: CommandItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={-1}
      className={cn(
        "w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition-colors cursor-pointer",
        isSelected ? "bg-bg-muted text-text" : "text-text hover:bg-bg-muted",
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        {(icon || iconText) && (
          <div
            className={cn(
              "shrink-0 flex items-center justify-center text-text-muted",
              variant === "page" &&
                "w-9 h-9 rounded-md bg-bg-emphasis flex items-center justify-center",
            )}
          >
            {iconText ? (
              <span className="text-xl text-text-muted font-serif">
                {iconText}
              </span>
            ) : (
              icon
            )}
          </div>
        )}
        <div className="flex flex-col min-w-0">
          {/* dir="auto" keeps the start of a right-to-left title in view when it truncates */}
          <span
            dir="auto"
            title={label}
            className="text-[15px] font-medium truncate"
          >
            {label}
          </span>
          {subtitle && (
            <span className="text-sm truncate text-text-muted">{subtitle}</span>
          )}
        </div>
      </div>
      {shortcut && (
        <kbd
          className={cn(
            "text-xs px-2 py-0.5 rounded-md ml-2 shrink-0 whitespace-nowrap",
            isSelected
              ? "bg-bg-muted text-text"
              : "bg-bg-muted text-text-muted",
          )}
        >
          {shortcut}
        </kbd>
      )}
      {subView && (
        <ChevronRightIcon className="w-4 h-4 ml-2 shrink-0 text-text-muted" />
      )}
    </button>
  );
}
