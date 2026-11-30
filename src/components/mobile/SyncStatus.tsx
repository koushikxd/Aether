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
  Button,
  IconButton,
} from "../ui";
import { RefreshCwIcon } from "../icons";
import { cn } from "../../lib/utils";
import type { MobileSync } from "./useMobileSync";

interface SyncStatusProps {
  sync: MobileSync;
  onOpenConflicts: () => void;
}

/** The phone header's sync state, with the button that syncs now. */
export function SyncStatus({ sync, onOpenConflicts }: SyncStatusProps) {
  const { conflicts } = useGit();
  const [showError, setShowError] = useState(false);

  if (conflicts.length > 0) {
    return (
      <Button
        size="sm"
        variant="outline"
        className="shrink-0"
        onClick={onOpenConflicts}
      >
        Resolve conflicts
      </Button>
    );
  }
  if (!sync.ready) return null;

  const label = "truncate text-xs text-text-muted";
  return (
    <div className="flex min-w-0 items-center">
      {sync.syncing ? (
        <span className={label}>Syncing</span>
      ) : sync.error ? (
        <button
          type="button"
          onClick={() => setShowError(true)}
          className="truncate text-xs font-medium text-red-500 cursor-pointer"
        >
          Sync failed
        </button>
      ) : sync.waiting ? (
        <span className={label}>Changes waiting</span>
      ) : (
        <span className={label}>
          {sync.syncedAt
            ? `Synced ${sync.syncedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
            : "Not synced yet"}
        </span>
      )}
      <IconButton
        size="xl"
        aria-label="Sync now"
        disabled={sync.syncing}
        onClick={sync.syncNow}
        className="shrink-0"
      >
        <RefreshCwIcon
          className={cn(
            "w-4.5 h-4.5 stroke-[1.6]",
            sync.syncing && "animate-spin",
          )}
        />
      </IconButton>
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
    </div>
  );
}
