import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import * as gitService from "../services/git";
import { errorMessage } from "../lib/errors";
import type {
  ConflictFile,
  GitResult,
  GitStatus,
  ResolvedFile,
  SyncOutcome,
} from "../services/git";
import { usePagesData } from "./PagesContext";
import { useSettings } from "./SettingsContext";
import { useTauriEvent } from "./useTauriEvent";

type SyncResult =
  /** `conflicts`: the pull stopped on them and the merge editor has them. */
  | { ok: true; message: string; conflicts?: true }
  | { ok: false; error: string };

interface GitContextValue {
  status: GitStatus | null;
  isLoading: boolean;
  isCommitting: boolean;
  isPushing: boolean;
  isSyncing: boolean;
  isAddingRemote: boolean;
  gitAvailable: boolean;
  gitEnabled: boolean;
  isUpdatingGitEnabled: boolean;
  lastError: string | null;
  /** Files of an unfinished merge; the merge editor shows while non-empty. */
  conflicts: ConflictFile[];

  // Each action below resolves to its failure, a sentence, or null.
  setGitEnabled: (enabled: boolean) => Promise<string | null>;
  initRepo: () => Promise<string | null>;
  commit: (message: string) => Promise<string | null>;
  sync: () => Promise<SyncResult>;
  /** Stages each resolution, commits the merge, and pushes. Returns an error to show in the merge editor. */
  finishMerge: (resolved: ResolvedFile[]) => Promise<string | null>;
  /** Back to the state before the pull. Returns an error to show in the merge editor. */
  abortMerge: () => Promise<string | null>;
  addRemote: (url: string) => Promise<string | null>;
  setRemoteUrl: (url: string) => Promise<string | null>;
  removeRemote: () => Promise<string | null>;
  pushWithUpstream: () => Promise<string | null>;
  clearError: () => void;
}

const GitContext = createContext<GitContextValue | null>(null);

function syncedMessage({
  pulled,
  pushed,
}: {
  pulled: boolean;
  pushed: boolean;
}) {
  if (pulled && pushed) return "Synced: pulled and pushed";
  if (pulled) return "Pulled latest changes";
  if (pushed) return "Pushed to remote";
  return "Already up to date";
}

export function GitProvider({ children }: { children: ReactNode }) {
  const { workspace } = usePagesData();
  const { settings, update } = useSettings();
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAddingRemote, setIsAddingRemote] = useState(false);
  const [gitAvailable, setGitAvailable] = useState(false);
  const [isUpdatingGitEnabled, setIsUpdatingGitEnabled] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<ConflictFile[]>([]);
  // With the setting unset, the backend decides (on in a git repo)
  const [detected, setDetected] = useState<{
    workspace: string;
    enabled: boolean;
  } | null>(null);

  const gitEnabled =
    !!workspace &&
    (settings.gitEnabled ??
      (detected?.workspace === workspace && detected.enabled));

  const [prevWorkspace, setPrevWorkspace] = useState(workspace);
  if (workspace !== prevWorkspace) {
    setPrevWorkspace(workspace);
    setConflicts([]);
  }

  const [prevGitEnabled, setPrevGitEnabled] = useState(gitEnabled);
  if (gitEnabled !== prevGitEnabled) {
    setPrevGitEnabled(gitEnabled);
    if (!gitEnabled) {
      setStatus(null);
      setIsLoading(false);
      setLastError(null);
    }
  }

  useEffect(() => {
    if (!workspace || settings.gitEnabled !== null) return undefined;
    let current = true;
    const show = (enabled: boolean) => {
      if (current) setDetected({ workspace, enabled });
    };
    gitService.isGitEnabled().then(show, () => show(false));
    return () => {
      current = false;
    };
  }, [workspace, settings.gitEnabled]);

  const hasLoadedRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const refreshRequestIdRef = useRef(0);
  const gitToggleRequestIdRef = useRef(0);
  const workspaceRef = useRef(workspace);
  const gitEnabledRef = useRef(gitEnabled);
  // Layout effect so async staleness checks see the new values as soon as they commit
  useLayoutEffect(() => {
    workspaceRef.current = workspace;
    gitEnabledRef.current = gitEnabled;
  }, [workspace, gitEnabled]);

  const refreshStatus = useCallback(async () => {
    if (!workspace || !gitEnabled) return;

    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const requestId = ++refreshRequestIdRef.current;
    const folderAtStart = workspace;
    const isStale = () =>
      requestId !== refreshRequestIdRef.current ||
      !gitEnabledRef.current ||
      workspaceRef.current !== folderAtStart;

    const isInitialLoad = !hasLoadedRef.current;
    if (isInitialLoad) {
      setIsLoading(true);
    }

    try {
      const newStatus = await gitService.getGitStatus();
      if (isStale()) return;
      hasLoadedRef.current = true;
      setStatus(newStatus);
    } catch (err) {
      if (isStale()) return;
      setLastError(
        errorMessage(err, "Could not read the Git status. Try again."),
      );
    } finally {
      refreshInFlightRef.current = false;
      if (isInitialLoad) {
        setIsLoading(false);
      }
    }
  }, [workspace, gitEnabled]);

  const setGitEnabled = useCallback(
    async (enabled: boolean) => {
      if (!workspace) return "Open a workspace first.";
      if (enabled === gitEnabled) return null;
      const requestId = ++gitToggleRequestIdRef.current;
      setIsUpdatingGitEnabled(true);
      try {
        await update({ gitEnabled: enabled });
        return null;
      } catch (err) {
        const error = errorMessage(
          err,
          "Could not save the Git setting. Try again.",
        );
        setLastError(error);
        return error;
      } finally {
        if (requestId === gitToggleRequestIdRef.current) {
          setIsUpdatingGitEnabled(false);
        }
      }
    },
    [workspace, gitEnabled, update],
  );

  /**
   * Runs a git action, `busy` set meanwhile. A failure goes to `lastError`
   * and is what it resolves to; a success refreshes the status and resolves
   * to null.
   */
  const run = useCallback(
    async (
      failure: string,
      action: () => Promise<GitResult | void>,
      busy?: (busy: boolean) => void,
    ) => {
      busy?.(true);
      try {
        const result = await action();
        if (result?.error) {
          setLastError(result.error);
          return result.error;
        }
        await refreshStatus();
        return null;
      } catch (err) {
        const error = errorMessage(err, failure);
        setLastError(error);
        return error;
      } finally {
        busy?.(false);
      }
    },
    [refreshStatus],
  );

  const initRepo = useCallback(
    () => run("Could not initialize Git. Try again.", gitService.initGitRepo),
    [run],
  );

  const commit = useCallback(
    (message: string) =>
      run(
        "Could not commit. Try again.",
        () => gitService.gitCommit(message),
        setIsCommitting,
      ),
    [run],
  );

  const addRemote = useCallback(
    (url: string) =>
      run(
        "Could not add the remote. Check the URL and try again.",
        () => gitService.addRemote(url),
        setIsAddingRemote,
      ),
    [run],
  );

  const setRemoteUrl = useCallback(
    (url: string) =>
      run(
        "Could not change the remote. Check the URL and try again.",
        () => gitService.setRemoteUrl(url),
        setIsAddingRemote,
      ),
    [run],
  );

  const removeRemote = useCallback(
    () =>
      run(
        "Could not remove the remote. Try again.",
        gitService.removeRemote,
        setIsAddingRemote,
      ),
    [run],
  );

  const pushWithUpstream = useCallback(
    () =>
      run(
        "Could not push the branch. Check your connection and try again.",
        gitService.pushWithUpstream,
        setIsPushing,
      ),
    [run],
  );

  const loadConflicts = useCallback(async () => {
    try {
      setConflicts(await gitService.getConflicts());
    } catch (err) {
      setLastError(
        errorMessage(
          err,
          "Could not read the merge conflicts. Restart Aether to try again.",
        ),
      );
    }
  }, []);

  const sync = useCallback(async (): Promise<SyncResult> => {
    setIsSyncing(true);
    try {
      const outcome = await gitService.gitSync();
      if (outcome.kind === "conflicts") {
        // The merge editor continues the sync once the merge is done
        await loadConflicts();
        return {
          ok: true,
          message: "Resolve conflicts to finish syncing",
          conflicts: true,
        };
      }
      await refreshStatus();
      if (outcome.kind === "synced") {
        return { ok: true, message: syncedMessage(outcome) };
      }
      setLastError(outcome.error);
      return {
        ok: false,
        error: outcome.pulled
          ? `Changes pulled, but not pushed. ${outcome.error}`
          : outcome.error,
      };
    } catch (err) {
      const error = errorMessage(
        err,
        "Could not sync. Check your connection and try again.",
      );
      setLastError(error);
      return { ok: false, error };
    } finally {
      setIsSyncing(false);
    }
  }, [refreshStatus, loadConflicts]);

  const finishMerge = useCallback(
    async (resolved: ResolvedFile[]): Promise<string | null> => {
      let outcome: SyncOutcome;
      setIsSyncing(true);
      try {
        // One at a time: each call stages into the same git index
        for (const { path, resolution } of resolved) {
          await gitService.resolveConflict(path, resolution);
        }
        outcome = await gitService.finishMerge();
      } catch (err) {
        return errorMessage(err, "Could not finish the sync. Try again.");
      } finally {
        setIsSyncing(false);
      }
      if (outcome.kind === "conflicts")
        return "Resolve every conflict, then finish the sync.";
      // Not merged yet: the editor stays open with the error
      if (outcome.kind === "failed" && !outcome.pulled) return outcome.error;

      setConflicts([]);
      await refreshStatus();
      if (outcome.kind === "failed") {
        toast.error(`Merged, but not pushed. ${outcome.error}`);
      } else {
        toast.success(outcome.pushed ? "Merged and pushed" : "Merged");
      }
      return null;
    },
    [refreshStatus],
  );

  const abortMerge = useCallback(async (): Promise<string | null> => {
    try {
      const result = await gitService.abortMerge();
      if (result.error) return result.error;
    } catch (err) {
      return errorMessage(err, "Could not cancel the sync. Try again.");
    }
    setConflicts([]);
    await refreshStatus();
    return null;
  }, [refreshStatus]);

  const clearError = useCallback(() => {
    setLastError(null);
  }, []);

  useEffect(() => {
    // A check that fails reads as no git, as a missing git does
    void gitService
      .isGitAvailable()
      .catch(() => false)
      .then(setGitAvailable);
  }, []);

  // Invalidate in-flight refreshes when disabled (UI state is cleared during render above)
  useEffect(() => {
    if (gitEnabled) return;

    refreshRequestIdRef.current += 1;
    hasLoadedRef.current = false;
    refreshInFlightRef.current = false;
  }, [gitEnabled]);

  // Keep stable refs so timers don't need to re-register
  const refreshStatusRef = useRef(refreshStatus);
  const isSyncingRef = useRef(false);
  useLayoutEffect(() => {
    refreshStatusRef.current = refreshStatus;
    isSyncingRef.current = isSyncing;
  }, [refreshStatus, isSyncing]);

  useEffect(() => {
    if (workspace && gitAvailable && gitEnabled) {
      // oxlint-disable-next-line react/set-state-in-effect -- refreshStatus syncs from git; its only sync setState is the first-load spinner
      void refreshStatus();
    }
  }, [workspace, gitAvailable, gitEnabled, refreshStatus]);

  // The repo can already be mid-merge when the folder opens
  useEffect(() => {
    if (!workspace || !gitAvailable || !gitEnabled || !status?.isRepo) {
      return undefined;
    }
    let cancelled = false;
    void gitService.getConflicts().then(
      (files) => {
        if (!cancelled) setConflicts(files);
      },
      (err: unknown) => {
        if (!cancelled) {
          setLastError(
            errorMessage(
              err,
              "Could not read the merge conflicts. Restart Aether to try again.",
            ),
          );
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspace, gitAvailable, gitEnabled, status?.isRepo]);

  // Fetch runs apart from status checks, which stay fast and work offline.
  // Each poll schedules the next, so a slow fetch never overlaps another.
  useEffect(() => {
    if (!workspace || !gitAvailable || !gitEnabled || !status?.hasRemote) {
      return undefined;
    }

    let cancelled = false;
    let timer: number;

    const poll = async () => {
      if (!isSyncingRef.current) {
        // Offline is normal here; the next poll tries again
        await gitService.gitFetch().catch(() => {});
        await refreshStatusRef.current();
      }
      if (!cancelled) {
        timer = window.setTimeout(poll, 60_000);
      }
    };

    timer = window.setTimeout(poll, 60_000);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspace, gitAvailable, gitEnabled, status?.hasRemote]);

  // A burst of file changes refreshes the status once
  const statusTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(statusTimerRef.current), []);
  useTauriEvent("file-change", () => {
    if (!gitEnabledRef.current) return;
    clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => {
      void refreshStatusRef.current();
    }, 1000);
  });

  // The agent CLI's commit and sync run in the backend, which then says so.
  // A sync stopped on conflicts opens the merge editor.
  useTauriEvent("git-state-changed", () => {
    if (!gitEnabledRef.current) return;
    void refreshStatusRef.current();
    void loadConflicts();
  });

  const value = useMemo<GitContextValue>(
    () => ({
      status,
      isLoading,
      isCommitting,
      isPushing,
      isSyncing,
      isAddingRemote,
      gitAvailable,
      gitEnabled,
      isUpdatingGitEnabled,
      lastError,
      conflicts,
      setGitEnabled,
      initRepo,
      commit,
      sync,
      finishMerge,
      abortMerge,
      addRemote,
      setRemoteUrl,
      removeRemote,
      pushWithUpstream,
      clearError,
    }),
    [
      status,
      isLoading,
      isCommitting,
      isPushing,
      isSyncing,
      isAddingRemote,
      gitAvailable,
      gitEnabled,
      isUpdatingGitEnabled,
      lastError,
      conflicts,
      setGitEnabled,
      initRepo,
      commit,
      sync,
      finishMerge,
      abortMerge,
      addRemote,
      setRemoteUrl,
      removeRemote,
      pushWithUpstream,
      clearError,
    ],
  );

  return <GitContext.Provider value={value}>{children}</GitContext.Provider>;
}

export function useGit() {
  const context = useContext(GitContext);
  if (!context) {
    throw new Error("useGit must be used within a GitProvider");
  }
  return context;
}
