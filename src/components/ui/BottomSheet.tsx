import * as React from "react";
import { useEffect, useSyncExternalStore } from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { cn } from "../../lib/utils";
import { useKeyboardInset } from "../mobile/useKeyboardInset";

// How many sheets are open, so Android's Back closes one before it navigates
let openSheets = 0;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function countOpen(change: number) {
  openSheets += change;
  for (const listener of listeners) listener();
}

/** Whether a bottom sheet is open. */
export function useSheetOpen(): boolean {
  return useSyncExternalStore(subscribe, () => openSheets > 0);
}

/** Closes the top sheet as Escape does, which its dialog may refuse. */
export function closeTopSheet() {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
}

// Mounted only while the sheet's content is, which outlasts `open` by its exit
function OpenMarker() {
  useEffect(() => {
    countOpen(1);
    return () => countOpen(-1);
  }, []);
  return null;
}

/**
 * The phone's dialogs and menus: a panel that slides up from the bottom
 * edge, above the soft keyboard. One that a tap outside closes is not an
 * alert, so it takes the plain dialog role.
 */
export const BottomSheetContent = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content> & {
    onOverlayClick?: () => void;
  }
>(({ className, style, children, onOverlayClick, ...props }, ref) => {
  const keyboard = useKeyboardInset();
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay
        className="sheet-overlay fixed inset-0 z-50 bg-black/40"
        onClick={onOverlayClick}
      />
      <AlertDialogPrimitive.Content
        ref={ref}
        role={onOverlayClick ? "dialog" : "alertdialog"}
        className={cn(
          "bottom-sheet fixed inset-x-0 z-50 mx-auto flex max-w-160 flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-bg-secondary px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] text-text shadow-lg dark:bg-bg",
          "[&_[data-dialog-header]]:text-left [&_[data-dialog-footer]_button]:h-12 [&_[data-dialog-footer]_button]:text-base",
          className,
        )}
        style={{
          bottom: keyboard,
          maxHeight: `calc(100dvh - ${keyboard}px - env(safe-area-inset-top, 0px) - 1.5rem)`,
          // The keyboard covers the gesture bar
          ...(keyboard > 0 && { paddingBottom: "1.25rem" }),
          ...style,
        }}
        {...props}
      >
        <OpenMarker />
        <div
          data-sheet-handle
          aria-hidden
          className="mx-auto mt-3 h-1 w-8 shrink-0 rounded-full bg-text-muted/40"
        />
        {children}
      </AlertDialogPrimitive.Content>
    </AlertDialogPrimitive.Portal>
  );
});
BottomSheetContent.displayName = "BottomSheetContent";
