import { useState } from "react";
import { useGit } from "../../context/GitContext";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui";
import { RefreshCwIcon } from "../icons";
import { cn } from "../../lib/utils";
import { isAndroid } from "../../lib/platform";
import { AppBarButton } from "./AppBarButton";
import type { MobileSync } from "./useMobileSync";

interface SyncStatusProps {
  sync: MobileSync;
  onOpenConflicts: () => void;
  /** Shows only the states the user must act on: a failure or conflicts. */
  alertsOnly?: boolean;
}

// A 44 px tap target around a line of text
const alertClass =
  "relative truncate text-[13px] font-medium cursor-pointer after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-['']";

/** The sync state in words, and the failure or conflicts to tap. */
export function SyncStatus({
  sync,
  onOpenConflicts,
  alertsOnly,
}: SyncStatusProps) {
  const { conflicts } = useGit();
  const [showError, setShowError] = useState(false);

  if (conflicts.length > 0) {
    return (
      <button
        type="button"
        onClick={onOpenConflicts}
        className={cn(alertClass, "text-amber-600 dark:text-amber-400")}
      >
        Resolve conflicts
      </button>
    );
  }
  if (!sync.ready) {
    // Android's workspace is always a clone with a remote, so its status
    // line arrives once git answers: hold its place so the title stays put
    return isAndroid && !alertsOnly ? (
      <span className="text-[13px]">{"\u00a0"}</span>
    ) : null;
  }
  if (sync.error) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowError(true)}
          className={cn(alertClass, "text-red-500")}
        >
          Sync failed
        </button>
        <AlertDialog open={showError} onOpenChange={setShowError}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Sync failed</AlertDialogTitle>
              <AlertDialogDescription>{sync.error}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Close</AlertDialogCancel>
              <AlertDialogAction onClick={sync.syncNow}>
                Try again
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }
  if (alertsOnly) return null;

  return (
    <span className="truncate text-[13px] text-text-muted tabular-nums">
      {sync.syncing
        ? "Syncing..."
        : sync.waiting
          ? "Changes waiting"
          : sync.syncedAt
            ? `Synced ${sync.syncedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
            : "Not synced yet"}
    </span>
  );
}

/** Syncs now; spins while a sync runs. */
export function SyncNowButton({ sync }: { sync: MobileSync }) {
  const { conflicts } = useGit();
  if (!sync.ready || conflicts.length > 0) return null;
  return (
    <AppBarButton
      aria-label="Sync now"
      disabled={sync.syncing}
      onClick={sync.syncNow}
    >
      <RefreshCwIcon
        className={cn("w-5 h-5 stroke-[1.6]", sync.syncing && "animate-spin")}
      />
    </AppBarButton>
  );
}
