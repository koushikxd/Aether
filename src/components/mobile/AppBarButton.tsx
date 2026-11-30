import { forwardRef } from "react";
import { IconButton, type IconButtonProps } from "../ui";
import { cn } from "../../lib/utils";

/** An icon button in a phone app bar: a 48 px circle, as Android's are. */
export const AppBarButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ className, ...props }, ref) => (
    <IconButton
      ref={ref}
      className={cn("size-12 shrink-0 rounded-full text-text", className)}
      {...props}
    />
  ),
);
AppBarButton.displayName = "AppBarButton";
