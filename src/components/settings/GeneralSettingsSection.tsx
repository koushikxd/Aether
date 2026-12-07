import { useState, useEffect } from "react";
import { toast } from "sonner";
import { usePages } from "../../context/PagesContext";
import { useSettings } from "../../context/SettingsContext";
import { useGit } from "../../context/GitContext";
import { Button, TruncateMiddle } from "../ui";
import { Input } from "../ui";
import {
  FolderIcon,
  FoldersIcon,
  ExternalLinkIcon,
  SpinnerIcon,
  CloudPlusIcon,
  ChevronRightIcon,
  XIcon,
} from "../icons";
import {
  getDefaultIgnoredPatterns,
  pageNamePreview,
} from "../../services/settings";
import { openInFileManager } from "../../services/system";
import { clearSearchHistory } from "../../services/pages";
import { openInBrowser } from "../editor/links";
import { useLatest } from "../editor/useLatest";
import { errorMessage } from "../../lib/errors";
import { fileName, plural, UNTITLED } from "../../lib/utils";
import { pickNotionZips } from "../../services/export";
import { exportWorkspaceZip, importZipFile } from "../editor/pageExport";
import { NotionImportDialog } from "./NotionImportDialog";
import { ExportZipDialog } from "../vault/ExportZipDialog";
import { PrivatePagesSection } from "./PrivatePagesSection";
import { useVault } from "../../context/VaultContext";
import { useChooseWorkspace } from "../layout/useChooseWorkspace";

function formatRemoteUrl(url: string | null): string {
  if (!url) return "Connected";
  const sshMatch = url.match(/:([^/]+\/[^/]+?)(?:\.git)?$/);
  const httpsMatch = url.match(/\/([^/]+\/[^/]+?)(?:\.git)?$/);
  return sshMatch?.[1] || httpsMatch?.[1] || url;
}

function getRemoteWebUrl(url: string | null): string | null {
  if (!url) return null;
  const sshMatch = url.match(/^git@([^:]+):(.+?)(?:\.git)?$/);
  if (sshMatch) {
    return `https://${sshMatch[1]}/${sshMatch[2]}`;
  }
  const httpsMatch = url.match(/^(https?:\/\/.+?)(?:\.git)?$/);
  if (httpsMatch) {
    return httpsMatch[1];
  }
  return null;
}

export function GeneralSettingsSection() {
  const { workspace, refreshPages } = usePages();
  const {
    status,
    gitAvailable,
    gitEnabled,
    isUpdatingGitEnabled,
    setGitEnabled,
    initRepo,
    isLoading,
    addRemote,
    setRemoteUrl: updateRemoteUrl,
    removeRemote,
    pushWithUpstream,
    isAddingRemote,
    isPushing,
    lastError,
    clearError,
  } = useGit();
  const { status: vault } = useVault();

  const [remoteUrl, setRemoteUrl] = useState("");
  const [showRemoteInput, setShowRemoteInput] = useState(false);
  const [isEditingRemote, setIsEditingRemote] = useState(false);
  const { settings, update } = useSettings();
  const [pageTemplate, setPageTemplate] = useState(settings.defaultPageName);
  const [templateEdited, setTemplateEdited] = useState(false);
  const [previewPageName, setPreviewPageName] = useState(UNTITLED);
  const [notionImport, setNotionImport] = useState<string[] | null>(null);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);

  useEffect(() => {
    const updatePreview = async () => {
      try {
        const preview = await pageNamePreview(pageTemplate);
        setPreviewPageName(preview);
      } catch (error) {
        setPreviewPageName(errorMessage(error, "Invalid template"));
      }
    };

    const timer = setTimeout(updatePreview, 300);
    return () => clearTimeout(timer);
  }, [pageTemplate]);

  const handleSaveTemplate = async () => {
    setTemplateEdited(false);
    if ((pageTemplate || UNTITLED) === settings.defaultPageName) return;
    try {
      await update({ defaultPageName: pageTemplate || null });
      toast.success("Default name saved");
    } catch (error) {
      toast.error(
        errorMessage(error, "Could not save the default name. Try again."),
      );
    }
  };

  const saveTemplateOnLeave = useLatest(() => {
    if (templateEdited) void handleSaveTemplate();
  });
  useEffect(() => () => saveTemplateOnLeave.current(), [saveTemplateOnLeave]);

  const handleChangeFolder = useChooseWorkspace(workspace);

  const handleOpenFolder = async () => {
    if (!workspace) return;
    try {
      await openInFileManager(workspace);
    } catch (err) {
      toast.error(
        errorMessage(
          err,
          "Could not open the workspace folder. Check that it still exists.",
        ),
      );
    }
  };

  const exportWorkspace = (includePrivate: boolean) => {
    if (workspace) void exportWorkspaceZip(workspace, includePrivate);
  };

  const handleExportWorkspace = () => {
    if (vault?.hasVault) setExportDialogOpen(true);
    else exportWorkspace(false);
  };

  const handleImportZip = async () => {
    if (await importZipFile()) await refreshPages();
  };

  const handleImportNotion = async () => {
    const paths = await pickNotionZips();
    if (!paths?.length) return;
    setNotionImport(paths);
  };

  const handleAddRemote = async () => {
    if (isAddingRemote) return;
    if (!remoteUrl.trim()) return;
    if (!(await addRemote(remoteUrl.trim()))) {
      setRemoteUrl("");
      setShowRemoteInput(false);
    }
  };

  const handleStartEditRemote = () => {
    setRemoteUrl(status?.remoteUrl || "");
    setIsEditingRemote(true);
    clearError();
  };

  const handleCancelEditRemote = () => {
    setIsEditingRemote(false);
    setRemoteUrl("");
    clearError();
  };

  const handleSaveRemoteUrl = async () => {
    if (isAddingRemote) return;
    const trimmed = remoteUrl.trim();
    if (!trimmed) return;
    if (trimmed === status?.remoteUrl) {
      setIsEditingRemote(false);
      return;
    }
    if (!(await updateRemoteUrl(trimmed))) {
      setRemoteUrl("");
      setIsEditingRemote(false);
    }
  };

  const handleRemoveRemote = async () => {
    if (isAddingRemote) return;
    if (!(await removeRemote())) {
      setRemoteUrl("");
      setIsEditingRemote(false);
    }
  };

  const handlePushWithUpstream = async () => {
    await pushWithUpstream();
  };

  const handleCancelRemote = () => {
    setShowRemoteInput(false);
    setRemoteUrl("");
    clearError();
  };

  const handleToggleGitEnabled = async (enabled: boolean) => {
    if (isUpdatingGitEnabled) return;

    const error = await setGitEnabled(enabled);
    if (error) {
      toast.error(error);
      return;
    }

    if (!enabled) {
      setShowRemoteInput(false);
      setIsEditingRemote(false);
      setRemoteUrl("");
    }
  };

  return (
    <div className="space-y-8 py-8">
      <section className="pb-2">
        <h2 className="text-xl font-medium mb-0.5">Workspace</h2>
        <p className="text-sm text-text-muted mb-4">
          Your pages are stored as markdown files in this folder.
        </p>
        <div className="flex items-center gap-2.5 p-2.5 rounded-[10px] border border-border mb-2.5">
          <div className="p-2 rounded-md bg-bg-muted">
            <FolderIcon className="w-4.5 h-4.5 stroke-[1.5] text-text-muted" />
          </div>
          {workspace ? (
            <span title={workspace} className="min-w-0">
              <TruncateMiddle
                text={workspace}
                tail={fileName(workspace)}
                className="text-sm text-text-muted"
              />
            </span>
          ) : (
            <p className="text-sm text-text-muted">Not set</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            onClick={handleChangeFolder}
            variant="outline"
            size="md"
            className="gap-1.25"
          >
            <FoldersIcon className="w-4.5 h-4.5 stroke-[1.5]" />
            Change workspace
          </Button>
          {workspace && (
            <Button
              onClick={handleOpenFolder}
              variant="ghost"
              size="md"
              className="gap-1.25 text-text"
            >
              Open workspace folder
            </Button>
          )}
        </div>
      </section>

      {workspace && (
        <>
          <div className="border-t border-border border-dashed" />

          <section className="pb-2 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.75">
              <h2 className="text-xl font-medium">Keep sidebar in sync</h2>
              <p className="text-sm text-text-muted max-w-lg">
                Expand the sidebar to the page you open and scroll to it.
              </p>
            </div>
            <fieldset
              aria-label="Keep sidebar in sync"
              className="flex gap-1 p-1 rounded-[10px] border border-border"
            >
              {[false, true].map((on) => (
                <Button
                  key={String(on)}
                  onClick={() => void update({ syncSidebar: on })}
                  variant={settings.syncSidebar === on ? "primary" : "ghost"}
                  size="xs"
                  aria-pressed={settings.syncSidebar === on}
                >
                  {on ? "On" : "Off"}
                </Button>
              ))}
            </fieldset>
          </section>

          <div className="border-t border-border border-dashed" />

          <section className="pb-2 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.75">
              <h2 className="text-xl font-medium">Search history</h2>
              <p className="text-sm text-text-muted max-w-lg">
                Pages you open often, and the ones you pick for a search, rank
                first in the command menu. This history stays on this device.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void clearSearchHistory().then(
                  () => toast.success("Search history cleared."),
                  (error: unknown) =>
                    toast.error(
                      errorMessage(
                        error,
                        "Could not clear the search history. Try again.",
                      ),
                    ),
                )
              }
            >
              Clear search history
            </Button>
          </section>

          <div className="border-t border-border border-dashed" />

          <section className="pb-2">
            <h2 className="text-xl font-medium mb-0.5">Export and Import</h2>
            <p className="text-sm text-text-muted mb-4">
              Save every page and asset as a zip, or unpack an Aether zip or a
              Notion export into this folder. Existing files are never
              overwritten.
            </p>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                onClick={handleExportWorkspace}
                variant="outline"
                size="md"
              >
                Export workspace
              </Button>
              <Button
                onClick={handleImportZip}
                variant="ghost"
                size="md"
                className="text-text"
              >
                Import zip
              </Button>
              <Button
                onClick={handleImportNotion}
                variant="ghost"
                size="md"
                className="text-text"
              >
                Import from Notion
              </Button>
            </div>
            <p className="text-xs text-text-muted mt-2 max-w-lg">
              In Notion, export as HTML with Include subpages and Create folders
              for subpages turned on. Then pick every .zip file it gives you.
            </p>
            {exportDialogOpen && (
              <ExportZipDialog
                title="Export workspace"
                description="Every page and asset, in one zip."
                onExport={exportWorkspace}
                onClose={() => setExportDialogOpen(false)}
              />
            )}
            {notionImport && (
              <NotionImportDialog
                paths={notionImport}
                onClose={() => setNotionImport(null)}
              />
            )}
          </section>
        </>
      )}

      <div className="border-t border-border border-dashed" />

      <section className="pb-2 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-6">
          <div className="flex flex-col gap-0.75">
            <h2 className="text-xl font-medium">Version Control</h2>
            <p className="text-sm text-text-muted max-w-lg">
              Track changes and store backups of your pages using Git.
            </p>
          </div>
          <div className="flex gap-1 p-1 rounded-[10px] border border-border">
            <Button
              onClick={() => handleToggleGitEnabled(false)}
              variant={!gitEnabled ? "primary" : "ghost"}
              size="xs"
              disabled={isUpdatingGitEnabled}
            >
              Off
            </Button>
            <Button
              onClick={() => handleToggleGitEnabled(true)}
              variant={gitEnabled ? "primary" : "ghost"}
              size="xs"
              disabled={isUpdatingGitEnabled}
            >
              On
            </Button>
          </div>
        </div>
        {!gitEnabled ? null : !gitAvailable ? (
          <div className="bg-bg-secondary rounded-[10px] border border-border p-4">
            <p className="text-sm text-text-muted">
              Git is not installed on this computer.{" "}
              <a
                href="https://git-scm.com/downloads"
                target="_blank"
                rel="noopener noreferrer"
                className="text-text-muted border-b border-text-muted/50 hover:text-text hover:border-text cursor-pointer transition-colors"
              >
                Install Git
              </a>
              , then restart Aether to use version control.
            </p>
          </div>
        ) : isLoading ? (
          <div className="rounded-[10px] border border-border p-4 flex items-center justify-center">
            <SpinnerIcon className="w-4.5 h-4.5 stroke-[1.5] animate-spin text-text-muted" />
          </div>
        ) : !status?.isRepo ? (
          <div className="bg-bg-secondary rounded-[10px] border border-border p-4">
            <p className="text-sm text-text-muted mb-2">
              This workspace is not a Git repository yet. Initialize one to
              commit your pages and sync them from the bottom of the sidebar.
            </p>
            <Button
              onClick={initRepo}
              disabled={isLoading}
              variant="outline"
              size="md"
            >
              Initialize Git repository
            </Button>
          </div>
        ) : (
          <>
            <div className="rounded-[10px] border border-border p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-text font-medium shrink-0">
                  Status
                </span>
                <span className="text-sm text-text-muted text-right">
                  {status.currentBranch
                    ? `On branch ${status.currentBranch}`
                    : "Git enabled"}
                </span>
              </div>

              {status.hasRemote ? (
                <>
                  {isEditingRemote ? (
                    <div className="space-y-2">
                      <span className="text-sm text-text font-medium">
                        Remote
                      </span>
                      <Input
                        type="text"
                        value={remoteUrl}
                        onChange={(e) => setRemoteUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleSaveRemoteUrl();
                          if (e.key === "Escape") handleCancelEditRemote();
                        }}
                        placeholder="https://github.com/user/repo.git"
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- input only mounts after the user clicks "Change", so focusing it is the expected result
                        autoFocus
                      />
                      <div className="flex gap-2">
                        <Button
                          onClick={handleSaveRemoteUrl}
                          disabled={
                            isAddingRemote ||
                            !remoteUrl.trim() ||
                            remoteUrl.trim() === status.remoteUrl
                          }
                          size="sm"
                        >
                          {isAddingRemote ? (
                            <>
                              <SpinnerIcon className="w-3 h-3 mr-2 animate-spin" />
                              Saving...
                            </>
                          ) : (
                            "Save"
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleCancelEditRemote}
                          disabled={isAddingRemote}
                        >
                          Cancel
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleRemoveRemote}
                          disabled={isAddingRemote}
                          className="ml-auto text-red-500 hover:text-red-600 hover:bg-red-500/10"
                        >
                          Remove remote
                        </Button>
                      </div>
                      <RemoteInstructions inputOpen />
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm text-text font-medium">
                        Remote
                      </span>
                      <div className="flex items-center gap-2 min-w-0">
                        {getRemoteWebUrl(status.remoteUrl) ? (
                          <button
                            onClick={() =>
                              openInBrowser(getRemoteWebUrl(status.remoteUrl)!)
                            }
                            className="flex items-center gap-0.75 text-sm text-text-muted hover:text-text truncate max-w-50 transition-colors cursor-pointer"
                            title={status.remoteUrl || undefined}
                          >
                            <span className="truncate">
                              {formatRemoteUrl(status.remoteUrl)}
                            </span>
                            <ExternalLinkIcon className="w-3.25 h-3.25 shrink-0" />
                          </button>
                        ) : (
                          <span
                            className="text-sm text-text-muted truncate max-w-50"
                            title={status.remoteUrl || undefined}
                          >
                            {formatRemoteUrl(status.remoteUrl)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={handleStartEditRemote}
                          className="text-sm text-text font-medium hover:text-text-muted transition-colors cursor-pointer"
                        >
                          Change
                        </button>
                      </div>
                    </div>
                  )}

                  {status.hasUpstream ? (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-sm text-text font-medium shrink-0">
                        Tracking
                      </span>
                      <span className="text-sm text-text-muted text-right">
                        origin/{status.currentBranch}
                      </span>
                    </div>
                  ) : (
                    status.currentBranch && (
                      <div className="pt-3 border-t border-border border-dashed space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="text-sm text-text font-medium">
                            Tracking
                          </span>
                          <span className="text-sm font-medium text-amber-500">
                            Not set up
                          </span>
                        </div>
                        <p className="text-sm text-text-muted mb-2">
                          Push your commits and set up tracking for the '
                          {status.currentBranch}' branch.
                        </p>
                        <Button
                          onClick={handlePushWithUpstream}
                          disabled={isPushing}
                          size="sm"
                          className="mb-1.5 max-w-full"
                          title={`Push & track '${status.currentBranch}'`}
                        >
                          {isPushing ? (
                            <>
                              <SpinnerIcon className="w-3.25 h-3.25 mr-2 animate-spin" />
                              Pushing...
                            </>
                          ) : (
                            <span className="truncate">
                              Push & track '{status.currentBranch}'
                            </span>
                          )}
                        </Button>
                      </div>
                    )
                  )}
                </>
              ) : (
                <div className="pt-3 border-t border-border border-dashed space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-text font-medium">
                      Remote
                    </span>
                    <span className="text-sm font-medium text-red-500">
                      Not connected
                    </span>
                  </div>

                  {showRemoteInput ? (
                    <div className="space-y-2">
                      <Input
                        type="text"
                        value={remoteUrl}
                        onChange={(e) => setRemoteUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleAddRemote();
                          if (e.key === "Escape") handleCancelRemote();
                        }}
                        placeholder="https://github.com/user/repo.git"
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- input only mounts after the user clicks "Add remote", so focusing it is the expected result
                        autoFocus
                      />
                      <div className="flex gap-2">
                        <Button
                          onClick={handleAddRemote}
                          disabled={isAddingRemote || !remoteUrl.trim()}
                          size="sm"
                        >
                          {isAddingRemote ? (
                            <>
                              <SpinnerIcon className="w-3 h-3 mr-2 animate-spin" />
                              Connecting...
                            </>
                          ) : (
                            "Connect"
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleCancelRemote}
                        >
                          Cancel
                        </Button>
                      </div>
                      <RemoteInstructions inputOpen />
                    </div>
                  ) : (
                    <>
                      <Button
                        onClick={() => setShowRemoteInput(true)}
                        variant="outline"
                        size="md"
                      >
                        <CloudPlusIcon className="w-4 h-4 stroke-[1.7] mr-1.5" />
                        Add remote
                      </Button>
                      <RemoteInstructions inputOpen={false} />
                    </>
                  )}
                </div>
              )}

              {lastError ? (
                <div className="flex items-center justify-between pt-3 border-t border-border border-dashed">
                  <span className="text-sm text-text font-medium">Status</span>
                  <span className="text-sm text-text-muted">
                    Last Git action failed
                  </span>
                </div>
              ) : (
                <>
                  {status.changedCount > 0 && (
                    <div className="flex items-center justify-between pt-3 border-t border-border border-dashed">
                      <span className="text-sm text-text font-medium">
                        Changes to commit
                      </span>
                      <span className="text-sm text-text-muted">
                        {plural(status.changedCount, "file")} changed
                      </span>
                    </div>
                  )}

                  {status.aheadCount > 0 && status.hasUpstream && (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-text font-medium">
                        Commits to push
                      </span>
                      <span className="text-sm text-text-muted">
                        {plural(status.aheadCount, "commit")}
                      </span>
                    </div>
                  )}

                  {status.behindCount > 0 && status.hasUpstream && (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-text font-medium">
                        Commits to pull
                      </span>
                      <span className="text-sm text-text-muted">
                        {plural(status.behindCount, "commit")}
                      </span>
                    </div>
                  )}
                </>
              )}

              {lastError && (
                <div className="pt-3 border-t border-border">
                  <div className="bg-red-500/10 rounded-md p-3">
                    <p className="text-sm text-red-500 first-letter:capitalize">
                      {lastError}
                    </p>
                    {(lastError.includes("Authentication") ||
                      lastError.includes("SSH")) && (
                      <a
                        href="https://docs.github.com/en/authentication/connecting-to-github-with-ssh"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-red-500 hover:text-red-600 underline font-medium mt-1 inline-block"
                      >
                        Learn more about SSH authentication
                      </a>
                    )}
                    <Button
                      onClick={clearError}
                      variant="link"
                      className="block text-sm h-auto p-0 mt-2 text-red-500 hover:text-red-600 font-medium"
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <div className="border-t border-border border-dashed" />

      {workspace && (
        <>
          <PrivatePagesSection />
          <div className="border-t border-border border-dashed" />
        </>
      )}

      <section className="pb-2">
        <h2 className="text-xl font-medium mb-0.5">Default Page Name</h2>
        <p className="text-sm text-text-muted mb-4">
          Customize the default name when creating a new page.
        </p>

        <div className="space-y-2">
          <div>
            <Input
              type="text"
              value={pageTemplate}
              onChange={(e) => {
                setPageTemplate(e.target.value);
                setTemplateEdited(true);
              }}
              onBlur={handleSaveTemplate}
              placeholder={UNTITLED}
            />
          </div>
          <div className="text-2xs text-text-muted font-mono p-2 rounded-md bg-bg-muted mb-4">
            Preview: {previewPageName}
          </div>

          <details className="text-sm">
            <summary className="cursor-pointer text-text-muted hover:text-text select-none flex items-center gap-1 font-medium">
              <ChevronRightIcon className="w-3.5 h-3.5 stroke-2 transition-transform [[open]>&]:rotate-90" />
              Add template tags to your name
            </summary>
            <div className="mt-2 space-y-1.5 pl-2 text-text-muted">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-xs">
                <code>{"{timestamp}"}</code>
                <span>1739586000</span>
                <code>{"{date}"}</code>
                <span>2026-02-15</span>
                <code>{"{time}"}</code>
                <span>14-30-45</span>
                <code>{"{year}"}</code>
                <span>2026</span>
                <code>{"{month}"}</code>
                <span>02</span>
                <code>{"{day}"}</code>
                <span>15</span>
                <code>{"{monthName}"}</code>
                <span>February</span>
                <code>{"{monthShort}"}</code>
                <span>Feb</span>
                <code>{"{weekday}"}</code>
                <span>Sunday</span>
                <code>{"{weekdayShort}"}</code>
                <span>Sun</span>
                <code>{"{dayOrdinal}"}</code>
                <span>15th</span>
                <code>{"{counter}"}</code>
                <span>1, 2, 3...</span>
              </div>
              <p className="text-xs mt-2 pt-2 border-t border-border">
                Example: <code>Page-{"{year}-{month}-{day}"}</code>
              </p>
            </div>
          </details>
        </div>
      </section>

      <div className="border-t border-border border-dashed" />

      <section className="pb-2">
        <h2 className="text-xl font-medium mb-0.5">Ignored Folders</h2>
        <p className="text-sm text-text-muted mb-4">
          Folders with these names never hold pages and stay out of search.
        </p>
        <IgnoredFoldersEditor key={workspace} />
      </section>
    </div>
  );
}

function IgnoredFoldersEditor() {
  const { settings, update } = useSettings();
  const [defaults, setDefaults] = useState<string[] | null>(null);
  const [newPattern, setNewPattern] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const patterns = defaults && (settings.ignoredPatterns ?? defaults);

  useEffect(() => {
    getDefaultIgnoredPatterns()
      .then(setDefaults)
      .catch((error: unknown) => {
        toast.error(
          errorMessage(
            error,
            "Could not load the ignored folders. Reopen Settings to try again.",
          ),
        );
        setDefaults([]);
      });
  }, []);

  const save = async (updated: string[] | null) => {
    setIsSaving(true);
    try {
      await update({ ignoredPatterns: updated });
    } catch (error) {
      toast.error(
        errorMessage(error, "Could not save the ignored folders. Try again."),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleAdd = () => {
    const trimmed = newPattern.trim();
    if (!trimmed || !patterns) return;
    if (/[/\\]/.test(trimmed)) {
      toast.error("Enter a folder name, not a path, such as node_modules.");
      return;
    }
    if (patterns.includes(trimmed)) {
      toast.error(`${trimmed} is already ignored.`);
      return;
    }
    setNewPattern("");
    void save([...patterns, trimmed]);
  };

  const handleRemove = (pattern: string) => {
    if (!patterns) return;
    void save(patterns.filter((p) => p !== pattern));
  };

  const handleReset = () => {
    void save(null);
  };

  const isDefault =
    patterns !== null &&
    defaults !== null &&
    patterns.length === defaults.length &&
    patterns.every((p, i) => p === defaults[i]);

  if (patterns === null) {
    return <div className="text-sm text-text-muted py-2">Loading...</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {patterns.map((pattern) => (
          <span
            key={pattern}
            className="inline-flex max-w-full items-center gap-1 pl-2 pr-1 py-0.75 rounded-md bg-bg-muted text-2xs font-mono"
          >
            <span className="truncate" title={pattern}>
              {pattern}
            </span>
            <button
              type="button"
              aria-label={`Remove ${pattern}`}
              onClick={() => handleRemove(pattern)}
              disabled={isSaving}
              className="p-0.5 rounded hover:bg-bg-hover text-text-muted hover:text-text cursor-pointer shrink-0"
            >
              <XIcon className="w-3 h-3 stroke-[1.7]" />
            </button>
          </span>
        ))}
        {patterns.length === 0 && (
          <span className="text-sm text-text-muted">
            No folders ignored. Every markdown file is a page, except in app
            folders such as .git.
          </span>
        )}
      </div>
      <div className="flex gap-2">
        <Input
          type="text"
          value={newPattern}
          onChange={(e) => setNewPattern(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder="node_modules"
          className="flex-1"
          disabled={isSaving}
        />
        <Button
          onClick={handleAdd}
          variant="outline"
          size="sm"
          className="h-10"
          disabled={isSaving || !newPattern.trim()}
        >
          Add
        </Button>
      </div>
      {!isDefault && (
        <button
          type="button"
          onClick={handleReset}
          disabled={isSaving}
          className="text-sm text-text-muted hover:text-text cursor-pointer font-medium"
        >
          Reset to defaults
        </button>
      )}
    </div>
  );
}

function RemoteInstructions({ inputOpen }: { inputOpen: boolean }) {
  return (
    <div className="text-sm text-text-muted space-y-1.5 pt-2 pb-1.5">
      <p className="font-medium">To get your remote URL:</p>
      <ol className="list-decimal list-inside space-y-0.5 pl-1">
        <li>Create a repository on GitHub, GitLab, or another host.</li>
        <li>Copy the repository URL (HTTPS or SSH).</li>
        <li>
          {inputOpen
            ? "Paste the URL in the field above."
            : "Choose Add remote and paste the URL."}
        </li>
      </ol>
      <p className="text-text-muted/70 pt-1">
        Example: https://github.com/username/my-notes.git
      </p>
    </div>
  );
}
