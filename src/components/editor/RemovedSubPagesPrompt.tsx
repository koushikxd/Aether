import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { usePagesActions } from "../../context/PagesContext";
import { useDeleteWarning } from "../pages/useDeleteWarning";
import { Button } from "../ui";

interface RemovedSubPagesPromptProps {
  editor: Editor;
  ids: string[];
  onClose: () => void;
}

export function RemovedSubPagesPrompt({
  editor,
  ids,
  onClose,
}: RemovedSubPagesPromptProps) {
  const { deletePages } = usePagesActions();
  const warning = useDeleteWarning(ids);
  const [deleting, setDeleting] = useState(false);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const inPrompt = (target: EventTarget | null) =>
      target instanceof Node && !!ref.current?.contains(target);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter" && inPrompt(event.target)) {
        event.stopPropagation();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        editor.commands.focus(null, { scrollIntoView: false });
      } else if (event.key === "Tab") {
        const buttons = Array.from(
          ref.current?.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ) ?? [],
        );
        const at = buttons.findIndex((b) => b === document.activeElement);
        const last = buttons.length - 1;
        const back = at > 0 ? at - 1 : last;
        const forward = at < last ? at + 1 : 0;
        event.preventDefault();
        event.stopPropagation();
        buttons[event.shiftKey ? back : forward]?.focus();
      }
    };
    const handlePointerDown = ({ target }: PointerEvent) => {
      if (!inPrompt(target)) onClose();
    };
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    editor.on("update", onClose);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      editor.off("update", onClose);
    };
  }, [editor, onClose]);

  const finish = () => {
    onClose();
    editor.commands.focus(null, { scrollIntoView: false });
  };

  const handleDelete = async () => {
    setDeleting(true);
    await deletePages(ids, { lineRemoved: true });
    if (ref.current) finish();
  };

  return (
    <section
      ref={ref}
      aria-label={warning.title}
      className="w-80 max-w-[calc(100vw-2rem)] p-3.5 bg-bg border border-border rounded-lg shadow-md text-sm [overflow-wrap:anywhere]"
    >
      <p className="font-medium text-text">{warning.title}</p>
      <p className="mt-1 text-text-muted">{warning.text}</p>
      {warning.error && (
        <p role="alert" className="mt-1 text-text">
          {warning.error}
        </p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={deleting}
          onClick={finish}
        >
          {ids.length === 1 ? "Keep page" : "Keep pages"}
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={deleting || !warning.ready}
          onClick={() => void handleDelete()}
        >
          {deleting ? "Deleting…" : warning.action}
        </Button>
      </div>
    </section>
  );
}
