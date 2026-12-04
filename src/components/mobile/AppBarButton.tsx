import { forwardRef } from "react";
import { IconButton, type IconButtonProps } from "../ui";
import { cn } from "../../lib/utils";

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
