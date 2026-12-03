import { useCallback, memo } from "react";
import { toast } from "sonner";
import { useGit } from "../../context/GitContext";
import { Button, IconButton, Tooltip } from "../ui";
import {
  GitBranchIcon,
  GitBranchDeletedIcon,
  GitCommitIcon,
  RefreshCwIcon,
  SpinnerIcon,
  SettingsIcon,
} from "../icons";
import { cn, plural } from "../../lib/utils";
import { shortcutHint } from "../../lib/shortcuts";
import { useQuickGit } from "../git/useQuickGit";

interface FooterProps {
  onOpenSettings?: () => void;
}

export const Footer = memo(function Footer({ onOpenSettings }: FooterProps) {
  const {
    status,
    isLoading,
    isSyncing,
    isCommitting,
    gitAvailable,
    gitEnabled,
    initRepo,
    lastError,
    clearError,
  } = useGit();

  const { canCommit, canSync, quickCommit, syncNow } = useQuickGit();

  const handleEnableGit = useCallback(async () => {
    const error = await initRepo();
    if (error) toast.error(error);
    else toast.success("Git repository initialized");
  }, [initRepo]);

  const renderGitStatus = () => {
    if (!gitEnabled || !gitAvailable) {
      return null;
    }

    if (status && !status.isRepo) {
      return (
        <Tooltip content="Initialize Git repository">
          <Button
            onClick={handleEnableGit}
            variant="ghost"
            className="text-xs h-auto p-0 hover:bg-transparent"
          >
            Initialize Git
          </Button>
        </Tooltip>
      );
    }

    if (isLoading && !lastError) {
      return <SpinnerIcon className="w-3 h-3 text-text-muted animate-spin" />;
    }

    const hasChanges = status ? status.changedCount > 0 : false;

    return (
      <div className="flex items-center gap-1.5">
        {status?.currentBranch ? (
          <Tooltip content={"Branch: " + status.currentBranch}>
            <span className="text-text-muted flex items-center">
              <GitBranchIcon className="w-4.5 h-4.5 stroke-[1.5]" />
            </span>
          </Tooltip>
        ) : status ? (
          <Tooltip content="No branch. Set up Git in Settings.">
            <span className="text-text-muted flex items-center">
              <GitBranchDeletedIcon className="w-4.5 h-4.5 stroke-[1.5] opacity-50" />
            </span>
          </Tooltip>
        ) : null}

        {/* Hidden on error, so a stale count doesn't show beside the error */}
        {hasChanges && !lastError && (
          <Tooltip content="You have uncommitted changes">
            <span className="text-xs text-text-muted/70">Files changed</span>
          </Tooltip>
        )}

        {lastError && (
          <Tooltip content={`${lastError} Click to dismiss.`}>
            <Button
              onClick={clearError}
              variant="link"
              className="text-xs h-auto p-0 text-red-500 hover:text-red-600 hover:no-underline"
            >
              Git error
            </Button>
          </Tooltip>
        )}
      </div>
    );
  };

  const behindCount = Math.max(status?.behindCount ?? 0, 0);
  const aheadCount = Math.max(status?.aheadCount ?? 0, 0);
  const syncCount = behindCount + aheadCount;

  const syncTooltip = isSyncing
    ? "Syncing..."
    : behindCount > 0 && aheadCount > 0
      ? `${plural(behindCount, "commit")} to pull, ${plural(aheadCount, "commit")} to push`
      : behindCount > 0
        ? `${plural(behindCount, "commit")} to pull`
        : aheadCount > 0
          ? `${plural(aheadCount, "commit")} to push`
          : "Synced with remote";

  const hasGitFooterContent =
    canCommit || canSync || renderGitStatus() !== null;

  if (!hasGitFooterContent) {
    return (
      <div data-floating-settings className="absolute bottom-3 right-3">
        <IconButton
          onClick={onOpenSettings}
          title="Settings"
          shortcut={`${shortcutHint("settings")} to toggle`}
          className="rounded-lg bg-bg-secondary border border-border hover:bg-bg-muted backdrop-blur-sm w-8 h-8"
        >
          <SettingsIcon className="w-4.5 h-4.5 stroke-[1.5]" />
        </IconButton>
      </div>
    );
  }

  return (
    <div className="shrink-0 border-t border-border">
      <div className="pl-4 pr-3 pt-2 pb-2.5 flex items-center justify-between">
        {renderGitStatus()}
        <div className="flex items-center gap-px">
          {canSync && (
            <Tooltip content={syncTooltip}>
              <IconButton
                onClick={syncNow}
                disabled={isSyncing}
                aria-label="Sync"
              >
                {isSyncing ? (
                  <SpinnerIcon className="w-4.5 h-4.5 stroke-[1.5] animate-spin" />
                ) : (
                  <span className="relative flex items-center">
                    <RefreshCwIcon
                      className={cn(
                        "w-4.5 h-4.5 stroke-[1.5]",
                        syncCount === 0 && "opacity-50",
                      )}
                    />
                    {syncCount > 0 && (
                      <span className="absolute -top-1.25 -right-1.25 min-w-3.5 h-3.5 flex items-center justify-center rounded-full bg-accent text-text-inverse text-[9px] font-bold leading-none px-0.5">
                        {syncCount > 99 ? "99+" : syncCount}
                      </span>
                    )}
                  </span>
                )}
              </IconButton>
            </Tooltip>
          )}
          {canCommit && (
            <IconButton
              onClick={quickCommit}
              disabled={isCommitting}
              title="Quick commit"
            >
              {isCommitting ? (
                <SpinnerIcon className="w-4.5 h-4.5 stroke-[1.5] animate-spin" />
              ) : (
                <GitCommitIcon className="w-4.5 h-4.5 stroke-[1.5]" />
              )}
            </IconButton>
          )}
          <IconButton
            onClick={onOpenSettings}
            title="Settings"
            shortcut={`${shortcutHint("settings")} to toggle`}
          >
            <SettingsIcon className="w-4.5 h-4.5 stroke-[1.5]" />
          </IconButton>
        </div>
      </div>
    </div>
  );
});
