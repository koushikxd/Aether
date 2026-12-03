import { useEffect, type RefObject } from "react";
import { Input, IconButton } from "../ui";
import {
  ArrowUpIcon,
  ArrowDownIcon,
  XIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ReplaceIcon,
  ReplaceAllIcon,
} from "../icons";
import { mod, shift, shortcut } from "../../lib/platform";

export interface SearchToolbarProps {
  query: string;
  onChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
  currentMatch: number;
  totalMatches: number;
  /** More matches than the find bar steps through. */
  moreMatches: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  replaceQuery: string;
  onReplaceChange: (value: string) => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  isReplaceOpen: boolean;
  onToggleReplace: () => void;
}

export function SearchToolbar({
  query,
  onChange,
  onNext,
  onPrevious,
  onClose,
  currentMatch,
  totalMatches,
  moreMatches,
  inputRef,
  replaceQuery,
  onReplaceChange,
  onReplace,
  onReplaceAll,
  isReplaceOpen,
  onToggleReplace,
}: SearchToolbarProps) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [inputRef]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        onPrevious();
      } else {
        onNext();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      // Allow tab navigation within toolbar
      e.stopPropagation();
    }
  };

  const handleReplaceKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey) {
        onReplaceAll();
      } else {
        onReplace();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      e.stopPropagation();
    }
  };

  return (
    <div className="flex flex-col gap-1.5 bg-bg border border-border rounded-lg shadow-lg p-1.5 w-85 text-text search-toolbar-container">
      <div className="flex items-center gap-1.5">
        <IconButton
          onClick={onToggleReplace}
          title={isReplaceOpen ? "Hide replace" : "Show replace"}
          className="shrink-0"
        >
          {isReplaceOpen ? (
            <ChevronDownIcon className="w-4 h-4 stroke-[1.8]" />
          ) : (
            <ChevronRightIcon className="w-4 h-4 stroke-[1.8]" />
          )}
        </IconButton>

        <Input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Find in page..."
          className="flex-1 h-8 text-sm"
          onKeyDown={handleKeyDown}
        />

        <span className="text-xs text-text-muted whitespace-nowrap px-1 min-w-10 text-right">
          {totalMatches > 0
            ? `${currentMatch}/${totalMatches}${moreMatches ? "+" : ""}`
            : "0/0"}
        </span>

        <div className="flex items-center gap-px shrink-0">
          <IconButton
            onClick={onPrevious}
            disabled={totalMatches === 0}
            title="Previous match"
            shortcut={shortcut(shift, "Enter")}
          >
            <ArrowUpIcon className="w-4.5 h-4.5 stroke-[1.5]" />
          </IconButton>

          <IconButton
            onClick={onNext}
            disabled={totalMatches === 0}
            title="Next match"
            shortcut="Enter"
          >
            <ArrowDownIcon className="w-4.5 h-4.5 stroke-[1.5]" />
          </IconButton>

          <IconButton onClick={onClose} title="Close" shortcut="Esc">
            <XIcon className="w-4.5 h-4.5 stroke-[1.5]" />
          </IconButton>
        </div>
      </div>

      {isReplaceOpen && (
        <div className="flex items-center gap-1.5 pl-8.5 animate-in slide-in-from-top-1 duration-150">
          <Input
            type="text"
            value={replaceQuery}
            onChange={(e) => onReplaceChange(e.target.value)}
            placeholder="Replace with..."
            className="flex-1 h-8 text-sm"
            onKeyDown={handleReplaceKeyDown}
          />

          <div className="flex items-center gap-px shrink-0">
            <IconButton
              onClick={onReplace}
              disabled={totalMatches === 0}
              title="Replace"
              shortcut="Enter"
            >
              <ReplaceIcon className="w-4.5 h-4.5 stroke-[1.5]" />
            </IconButton>

            <IconButton
              onClick={onReplaceAll}
              disabled={totalMatches === 0}
              title="Replace all"
              shortcut={shortcut(mod, "Enter")}
            >
              <ReplaceAllIcon className="w-4.5 h-4.5 stroke-[1.5]" />
            </IconButton>
          </div>
        </div>
      )}
    </div>
  );
}
