import { useCallback, useEffect, useRef, useState } from "react";
import { editorSave } from "../../context/editorSave";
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

const EDIT_SYNC_DELAY_MS = 5000;
const COMMIT_MESSAGE = "Sync from Aether";

type Outcome = "synced" | "conflicts" | { error: string };

export interface MobileSync {
  ready: boolean;
  syncing: boolean;
  error: string | null;
  syncedAt: Date | null;
  waiting: boolean;
  syncNow: () => void;
  finishMerge: (resolved: ResolvedFile[]) => Promise<string | null>;
}

export function useMobileSync(): MobileSync {
  const { workspace } = usePagesData();
  const git = useGit();
  const { status, repo, finishMerge: finishGitMerge } = git;
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);

  const ready = !!repo?.hasRemote;
  const waiting =
    !!status && (status.changedCount > 0 || status.aheadCount > 0);
  const auto = isAndroid && ready;
  const autoRef = useLatest(auto);
  const waitingRef = useLatest(waiting);
  const errorRef = useLatest(error);

  const syncOnce = useLatest(async (): Promise<Outcome> => {
    try {
      await editorSave.current?.flush();
      if ((await getConflicts()).length > 0) return "conflicts";
      const before = await getGitStatus();
      if (before.changedCount > 0) {
        const failure = await git.commit(COMMIT_MESSAGE);
        if (failure) return { error: failure };
      }
      if (!before.hasUpstream) {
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
