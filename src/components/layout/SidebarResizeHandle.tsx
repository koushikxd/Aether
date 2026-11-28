import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "../../context/ThemeContext";
import { clamp, SIDEBAR_WIDTH_PX } from "../../lib/settings";
import { cn } from "../../lib/utils";

/** Pointer movement below this many px counts as a click, not a drag. */
const DRAG_THRESHOLD_PX = 3;

/**
 * Drag handle rendered on the right edge of the sidebar.
 * Supports pointer drag to resize, keyboard arrow keys (Shift = large step), and double-click to reset width.
 */
export function SidebarResizeHandle() {
  const { sidebarWidthPx, setSidebarWidthPx, previewSidebarWidth } = useTheme();

  const [isDragging, setIsDragging] = useState(false);
  const [currentWidth, setCurrentWidth] = useState(0);

  const dragState = useRef<{
    startX: number;
    initialWidth: number;
    moved: boolean;
  } | null>(null);

  // If unmounted mid-drag (e.g. focus mode toggled via shortcut), restore the
  // transition class and the persisted width so the live drag value doesn't stick
  useEffect(
    () => () => {
      if (dragState.current) {
        document.documentElement.classList.remove("sidebar-no-transition");
        previewSidebarWidth(null);
      }
    },
    [previewSidebarWidth],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus();

      const initialWidth =
        sidebarWidthPx ?? e.currentTarget.parentElement!.offsetWidth;
      dragState.current = {
        startX: e.clientX,
        initialWidth,
        moved: false,
      };
      setIsDragging(true);
      setCurrentWidth(initialWidth);
      document.documentElement.classList.add("sidebar-no-transition");
    },
    [sidebarWidthPx],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragState.current) return;
      const { startX, initialWidth, moved } = dragState.current;

      const delta = e.clientX - startX;
      if (!moved && Math.abs(delta) < DRAG_THRESHOLD_PX) return;
      dragState.current.moved = true;

      const newWidth = initialWidth + delta;
      const clamped = Math.round(clamp(newWidth, SIDEBAR_WIDTH_PX));

      previewSidebarWidth(clamped);
      setCurrentWidth(clamped);
    },
    [previewSidebarWidth],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragState.current) return;
      const { moved } = dragState.current;
      e.currentTarget.releasePointerCapture(e.pointerId);
      document.documentElement.classList.remove("sidebar-no-transition");

      // A stationary click must not persist: the two clicks of a double-click
      // reset would otherwise issue settings writes that race the reset itself
      if (moved) {
        setSidebarWidthPx(currentWidth);
      }
      dragState.current = null;
      setIsDragging(false);
    },
    [currentWidth, setSidebarWidthPx],
  );

  const handlePointerCancel = useCallback(() => {
    if (!dragState.current) return;
    document.documentElement.classList.remove("sidebar-no-transition");
    previewSidebarWidth(null);
    dragState.current = null;
    setIsDragging(false);
  }, [previewSidebarWidth]);

  const handleDoubleClick = useCallback(() => {
    setSidebarWidthPx(null);
  }, [setSidebarWidthPx]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 64 : 16;
      const base = sidebarWidthPx ?? e.currentTarget.parentElement!.offsetWidth;
      let next: number | null = null;

      switch (e.key) {
        case "ArrowLeft":
          next = base - step;
          break;
        case "ArrowRight":
          next = base + step;
          break;
        case "Home":
          next = SIDEBAR_WIDTH_PX.min;
          break;
        case "End":
          next = SIDEBAR_WIDTH_PX.max;
          break;
        default:
          return;
      }

      e.preventDefault();
      setSidebarWidthPx(next);
    },
    [sidebarWidthPx, setSidebarWidthPx],
  );

  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- focusable, draggable window splitter with child elements; <hr> is a void element and cannot hold the indicator or width tooltip
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar width"
      aria-valuenow={sidebarWidthPx ?? SIDEBAR_WIDTH_PX.default}
      aria-valuemin={SIDEBAR_WIDTH_PX.min}
      aria-valuemax={SIDEBAR_WIDTH_PX.max}
      tabIndex={0}
      className={cn(
        "absolute top-0 right-0 h-full w-1.5 cursor-col-resize pointer-events-auto group outline-none",
        isDragging && "z-20",
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
    >
      <div
        className={cn(
          "absolute left-1/2 -translate-x-1/2 top-0 h-full w-0.75 rounded-full bg-border transition-opacity duration-150",
          isDragging
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
        )}
      />
      {isDragging && (
        <div className="absolute top-3 right-2 z-50">
          <div className="bg-text text-text-inverse text-xs font-medium px-2.5 py-1 rounded-md shadow-lg whitespace-nowrap">
            {Math.round(currentWidth)}px
          </div>
        </div>
      )}
    </div>
  );
}
