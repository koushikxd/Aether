import { PageIcon } from "../icons";

interface PageRowProps {
  title: string;
  /** A muted second line: the parent pages, or a search match. */
  detail?: string;
  onOpen: () => void;
}

/** A page in a phone list: a full-width row, 56 px at least, as Android's are. */
export function PageRow({ title, detail, onOpen }: PageRowProps) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="w-full min-h-14 flex items-center gap-4 px-5 py-2 text-left cursor-pointer"
      >
        <PageIcon className="w-5 h-5 stroke-[1.5] text-text-muted shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block truncate text-base text-text">{title}</span>
          {detail && (
            <span className="block truncate text-sm text-text-muted">
              {detail}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}
