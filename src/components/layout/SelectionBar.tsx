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

export function SelectionBar({ ids, onExit }: SelectionBarProps) {
  const [confirming, setConfirming] = useState(false);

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
    <div
      data-selection-bar
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-4 pr-4 [&:has(~[data-floating-settings])]:pr-12 py-2 border-t border-border shrink-0"
    >
      <span className="flex-1 text-sm text-text whitespace-nowrap">
        {ids.size} selected
      </span>
      <div className="flex flex-wrap justify-end gap-1.5 ml-auto">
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
