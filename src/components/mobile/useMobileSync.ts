import { useCallback, useEffect, useRef, useState } from "react";
import { useGit } from "../../context/GitContext";
import { usePagesData } from "../../context/PagesContext";
import { useTauriEvent } from "../../context/useTauriEvent";
import {
  getConflicts,
  getGitStatus,
  type ResolvedFile,
} from "../../services/git";
import { errorMessage } from "../../lib/errors";
import { isAndroid } from "../../lib/platform";
import { useLatest } from "../editor/useLatest";

// Long enough to span a pause between sentences, so a burst of typing
// makes one commit and not one per word.
const EDIT_SYNC_DELAY_MS = 5000;
const COMMIT_MESSAGE = "Sync from Aether";

type Outcome = "synced" | "conflicts" | { error: string };

export interface MobileSync {
  /** Git is on and the workspace has a remote to sync with. */
  ready: boolean;
  syncing: boolean;
  /** Why the last sync failed, a sentence. */
  error: string | null;
  syncedAt: Date | null;
  /** Edits or commits the remote does not have yet. */
  waiting: boolean;
  /** Syncs now, or once more after the sync that is running. */
  syncNow: () => void;
  /** The merge editor's finish, which ends the sync that stopped on conflicts. */
  finishMerge: (resolved: ResolvedFile[]) => Promise<string | null>;
}

/**
 * Sync on the phone: commit, then pull, then push. On Android it runs when
 * the app opens or comes back, a few seconds after edits stop, and when the
 * app goes to the background with changes waiting.
 */
export function useMobileSync(): MobileSync {
  const { workspace } = usePagesData();
  const git = useGit();
  const { status, finishMerge: finishGitMerge } = git;
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);

  const ready =
    git.gitEnabled && git.gitAvailable && !!status?.isRepo && status.hasRemote;
  const waiting =
    !!status && (status.changedCount > 0 || status.aheadCount > 0);
  const auto = isAndroid && ready;
  const autoRef = useLatest(auto);
  const waitingRef = useLatest(waiting);
  const errorRef = useLatest(error);

  const syncOnce = useLatest(async (): Promise<Outcome> => {
    try {
      // A merge left unfinished, maybe when the app last closed: a pull now
      // would run over it
      if ((await getConflicts()).length > 0) return "conflicts";
      const before = await getGitStatus();
      if (before.changedCount > 0) {
        const failure = await git.commit(COMMIT_MESSAGE);
        if (failure) return { error: failure };
      }
      // A clone of an empty remote has no upstream until its first push
      if (!before.hasUpstream) {
        if (before.changedCount === 0) return "synced";
        const failure = await git.pushWithUpstream();
        return failure ? { error: failure } : "synced";
      }
      const result = await git.sync();
      if (!result.ok) return { error: result.error };
      return result.conflicts ? "conflicts" : "synced";
    } catch (err) {
      return { error: errorMessage(err, "Could not sync") };
    }
  });

  // One sync at a time. Triggers while one runs ask for a single run after
  // it, which sends what changed during the first.
  const runningRef = useRef(false);
  const againRef = useRef(false);
  const syncNow = useCallback(() => {
    if (runningRef.current) {
      againRef.current = true;
      return;
    }
    runningRef.current = true;
    setSyncing(true);
    void (async () => {
      do {
        againRef.current = false;
        const outcome = await syncOnce.current();
        setError(typeof outcome === "object" ? outcome.error : null);
        if (outcome === "synced") setSyncedAt(new Date());
        // Nothing syncs until the merge is finished or canceled
        if (outcome === "conflicts") break;
      } while (againRef.current);
      runningRef.current = false;
      setSyncing(false);
    })();
  }, [syncOnce]);

  const openedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!auto || openedRef.current === workspace) return;
    openedRef.current = workspace;
    syncNow();
  }, [auto, workspace, syncNow]);

  const editTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(editTimerRef.current), []);
  useTauriEvent("file-change", () => {
    if (!autoRef.current) return;
    clearTimeout(editTimerRef.current);
    editTimerRef.current = window.setTimeout(() => {
      editTimerRef.current = undefined;
      // GitContext read the status 1 s after the change. What a pull wrote
      // is committed already and leaves nothing waiting. After a failure,
      // coming back or Sync now retries: a failed sync moves private pages
      // out and back, which would retry it here every few seconds.
      if (waitingRef.current && !errorRef.current) syncNow();
    }, EDIT_SYNC_DELAY_MS);
  });

  useEffect(() => {
    if (!auto) return undefined;
    const onChange = () => {
      if (document.visibilityState === "visible") {
        syncNow();
        return;
      }
      // Android can freeze the app soon after, so waiting changes go at once
      if (editTimerRef.current !== undefined || waitingRef.current) {
        clearTimeout(editTimerRef.current);
        editTimerRef.current = undefined;
        syncNow();
      }
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [auto, syncNow, waitingRef]);

  const finishMerge = useCallback(
    async (resolved: ResolvedFile[]) => {
      const failure = await finishGitMerge(resolved);
      if (!failure) {
        setError(null);
        setSyncedAt(new Date());
      }
      return failure;
    },
    [finishGitMerge],
  );

  return { ready, syncing, error, syncedAt, waiting, syncNow, finishMerge };
}
