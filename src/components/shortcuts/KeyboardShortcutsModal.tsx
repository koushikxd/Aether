import { useRef } from "react";
import { XIcon } from "../icons";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from "../ui";
import { markdownSyntax, shortcutCategories } from "../../lib/shortcuts";
import { KeyCaps } from "./KeyboardKey";

const categories = [
  ...shortcutCategories,
  {
    title: "Markdown syntax",
    rows: markdownSyntax.map(({ syntax, description }) => ({
      id: syntax,
      description,
      caps: [syntax],
    })),
  },
];

function ShortcutRow({
  caps,
  description,
}: {
  caps: string[];
  description: string;
}) {
  return (
    <div className="flex items-center gap-3 py-1">
      <KeyCaps caps={caps} />
      <span className="text-sm text-text font-medium truncate">
        {description}
      </span>
    </div>
  );
}

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export function KeyboardShortcutsModal({
  open,
  onClose,
}: KeyboardShortcutsModalProps) {
  // Radix returns focus to a trigger, and the shortcut that opens this has none
  const returnFocusRef = useRef<HTMLElement | null>(null);
  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <AlertDialogContent
        aria-describedby={undefined}
        onOverlayClick={onClose}
        onOpenAutoFocus={() => {
          const active = document.activeElement;
          returnFocusRef.current =
            active instanceof HTMLElement ? active : null;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnFocusRef.current?.focus();
        }}
        className="max-w-4xl max-h-[85vh] p-0 gap-0 rounded-xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between pl-5 pr-3 py-3 border-b border-border flex-none">
          <AlertDialogTitle>Shortcuts</AlertDialogTitle>
          <AlertDialogCancel
            aria-label="Close"
            className="p-1 h-auto border-0 bg-transparent text-text-muted hover:text-text hover:bg-bg-muted"
          >
            <XIcon className="w-4.5 h-4.5" />
          </AlertDialogCancel>
        </div>

        <div className="overflow-y-auto p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
            {categories.map((category) => (
              <div key={category.title}>
                <h3 className="font-medium text-text mb-3">{category.title}</h3>
                <div className="space-y-0.5">
                  {category.rows.map((row) => (
                    <ShortcutRow
                      key={row.id + row.caps.join("+")}
                      caps={row.caps}
                      description={row.description}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
