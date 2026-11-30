import { ChevronRightIcon, PageIcon } from "../icons";

interface PageRowProps {
  title: string;
  /** A muted second line: the parent pages, or a search match. */
  detail?: string;
  onOpen: () => void;
}

/** A page in a phone list, tall enough to tap. */
export function PageRow({ title, detail, onOpen }: PageRowProps) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="w-full min-h-12 flex items-center gap-3 px-3 py-2 rounded-lg text-left active:bg-bg-muted cursor-pointer"
      >
        <PageIcon className="w-4.5 h-4.5 stroke-[1.6] text-text-muted shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block truncate text-[15px] text-text">{title}</span>
          {detail && (
            <span className="block truncate text-sm text-text-muted">
              {detail}
            </span>
          )}
        </span>
        <ChevronRightIcon className="w-4 h-4 text-text-muted/70 shrink-0" />
      </button>
    </li>
  );
}
