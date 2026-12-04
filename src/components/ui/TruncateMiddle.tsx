import { cn } from "../../lib/utils";

export function TruncateMiddle({
  text,
  tail,
  className,
}: {
  text: string;
  tail: string;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0", className)}>
      <span className="overflow-hidden text-ellipsis whitespace-pre">
        {text.slice(0, text.length - tail.length)}
      </span>
      <span className="max-w-full shrink-0 overflow-hidden text-ellipsis whitespace-pre">
        {tail}
      </span>
    </span>
  );
}
