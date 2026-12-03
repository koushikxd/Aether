import { cn } from "../../lib/utils";

/**
 * One line of `text` that, when it does not fit, cuts before `tail` and keeps
 * `tail` whole: names that differ only at the end stay apart.
 */
export function TruncateMiddle({
  text,
  tail,
  className,
}: {
  text: string;
  /** The end of `text` to keep. */
  tail: string;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0", className)}>
      {/* whitespace-pre keeps a space at the cut, which nowrap would trim */}
      <span className="overflow-hidden text-ellipsis whitespace-pre">
        {text.slice(0, text.length - tail.length)}
      </span>
      <span className="max-w-full shrink-0 overflow-hidden text-ellipsis whitespace-pre">
        {tail}
      </span>
    </span>
  );
}
