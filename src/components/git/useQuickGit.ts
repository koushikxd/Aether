import { useCallback } from "react";
import { toast } from "sonner";
import { useGit } from "../../context/GitContext";

/** Quick commit and sync with their toasts, for the footer and the command menu. */
export function useQuickGit() {
  const {
    commit,
    sync,
    isCommitting,
    isSyncing,
    gitEnabled,
    gitAvailable,
    status,
  } = useGit();
  const repo = gitEnabled && gitAvailable && status?.isRepo ? status : null;
  const canCommit = !!repo && repo.changedCount > 0;
  const canSync = !!repo && repo.hasRemote && repo.hasUpstream;

  const quickCommit = useCallback(async () => {
    if (isCommitting) return;
    const error = await commit("Quick commit from Aether");
    if (error) toast.error(error);
    else toast.success("Changes committed");
  }, [commit, isCommitting]);

  const syncNow = useCallback(async () => {
    if (isSyncing) return;
    const result = await sync();
    if (result.ok) toast.success(result.message);
    else toast.error(result.error);
  }, [sync, isSyncing]);

  return { canCommit, canSync, quickCommit, syncNow };
}
