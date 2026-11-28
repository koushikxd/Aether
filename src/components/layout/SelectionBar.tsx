import { useEffect, useState } from "react";
import { confirmDeletePages } from "../pages/DeletePagesDialog";
import { openMovePicker } from "../pages/MovePageDialog";
import { Button } from "../ui";

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement)
  );
}

interface SelectionBarProps {
  ids: Set<string>;
  onExit: () => void;
}

/** Shown in selection mode: the count, bulk move and delete, and Done. */
export function SelectionBar({ ids, onExit }: SelectionBarProps) {
  const [confirming, setConfirming] = useState(false);

  // Capture phase, so this runs before the dialog's own Esc closes it
  useEffect(() => {
    if (confirming) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isEditable(e.target)) onExit();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [confirming, onExit]);

  const handleMove = () => {
    onExit();
    openMovePicker([...ids]);
  };

  const handleDelete = async () => {
    setConfirming(true);
    const deleted = await confirmDeletePages([...ids]);
    setConfirming(false);
    if (deleted) onExit();
  };

  return (
    // pr-12 clears the floating settings button the footer shows without git
    <div
      data-selection-bar
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-4 pr-12 py-2 border-t border-border shrink-0"
    >
      <span className="flex-1 text-sm text-text whitespace-nowrap">
        {ids.size} selected
      </span>
      {/* Wraps below the count when the sidebar is too narrow for one line */}
      <div className="flex gap-1.5 ml-auto">
        <Button size="xs" variant="outline" onClick={handleMove}>
          Move to...
        </Button>
        <Button size="xs" variant="outline" onClick={() => void handleDelete()}>
          Delete
        </Button>
        <Button size="xs" onClick={onExit}>
          Done
        </Button>
      </div>
    </div>
  );
}
