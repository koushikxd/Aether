import type { MouseEvent, ReactNode } from "react";
import { formatRelative } from "../../lib/dates";
import { parentTrail } from "../../lib/pageIds";
import { cn } from "../../lib/utils";
import type { FoundPage } from "../../services/pages";
import { PageIcon } from "../icons";

function highlight(text: string, query: string): ReactNode {
  const words = query
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (words.length === 0) return text;
  words.sort((a, b) => b.length - a.length);
  return text.split(new RegExp(`(${words.join("|")})`, "gi")).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-transparent text-text font-semibold">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

interface FoundPageRowProps {
  page: FoundPage;
  query: string;
  shortcut?: string;
  isSelected: boolean;
  onClick: (event: MouseEvent) => void;
}

export function FoundPageRow({
  page,
  query,
  shortcut,
  isSelected,
  onClick,
}: FoundPageRowProps) {
  const trail = parentTrail(page.id);
  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={-1}
      className={cn(
        "w-full text-left px-3 py-2 rounded-lg flex items-start gap-3 cursor-pointer text-text",
        isSelected && "bg-bg-muted",
      )}
    >
      <PageIcon className="w-4.5 h-4.5 mt-0.5 shrink-0 stroke-[1.5] text-text-muted" />
      <span className="flex-1 min-w-0 flex flex-col">
        <span
          dir="auto"
          title={page.title}
          className="text-[15px] font-medium truncate"
        >
          {page.title}
        </span>
        <span className="flex gap-1.5 text-xs leading-5 text-text-muted">
          {trail && (
            <>
              <span dir="auto" title={trail} className="truncate">
                {trail}
              </span>
              <span aria-hidden>•</span>
            </>
          )}
          <span className="shrink-0">
            Edited {formatRelative(page.modified)}
          </span>
        </span>
        {page.snippet && (
          <span
            dir="auto"
            className="text-sm line-clamp-2 [overflow-wrap:anywhere] text-text-muted @2xl:max-w-[calc(58cqw-4.625rem)]"
          >
            {highlight(page.snippet, query)}
          </span>
        )}
      </span>
      {shortcut && (
        <kbd className="text-xs px-2 py-0.5 rounded-md bg-bg-muted text-text-muted shrink-0 whitespace-nowrap">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}
