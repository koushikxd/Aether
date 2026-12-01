import { SpinnerIcon } from "../icons";

/** Shown while the app reads which workspace to open. */
export function Initializing() {
  return (
    <div className="h-full min-h-0 flex items-center justify-center bg-bg-secondary">
      <div className="text-text-muted/70 text-sm flex items-center gap-1.5 font-medium">
        <SpinnerIcon className="w-4.5 h-4.5 stroke-[1.5] animate-spin" />
        Initializing Aether...
      </div>
    </div>
  );
}
