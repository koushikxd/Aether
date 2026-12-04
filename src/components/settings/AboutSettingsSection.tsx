import { useState, useEffect } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { toast } from "sonner";
import {
  WAITING_FOR_CHOICE,
  isDownloaded,
  restartToUpdate,
  showUpdateToast,
  useUpdateState,
} from "./UpdateToast";
import { usePagesActions } from "../../context/PagesContext";
import { Button } from "../ui";
import { RefreshCwIcon, SpinnerIcon, GithubIcon } from "../icons";
import { openInBrowser } from "../editor/links";

export function AboutSettingsSection() {
  const [appVersion, setAppVersion] = useState<string>("");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const update = useUpdateState();
  const { settleEdits } = usePagesActions();
  const downloaded = update !== null && isDownloaded(update.phase);

  useEffect(() => {
    getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion("unknown"));
  }, []);

  const handleCheckForUpdates = async () => {
    setCheckingUpdate(true);
    const result = await showUpdateToast();
    setCheckingUpdate(false);
    if (result === "no-update") {
      toast.success("Aether is up to date");
    } else if (result === "offline") {
      toast.error(
        "Could not reach the update server. Check your connection and try again.",
      );
    } else if (result === "error") {
      toast.error("Could not check for updates. Try again later.");
    }
  };

  return (
    <div className="space-y-8 py-8">
      <section className="pb-2">
        <h2 className="text-xl font-medium mb-0.5">Version</h2>
        <p className="text-sm text-text-muted mb-4">
          You are currently using Aether v{appVersion || "..."}.
        </p>
        {downloaded ? (
          <>
            <p className="text-sm mb-4">
              {update.phase === "waitingForChoice"
                ? WAITING_FOR_CHOICE
                : `Aether ${update.update.version} is downloaded. Restart to finish updating.`}
            </p>
            <Button
              onClick={() => restartToUpdate(update.update, settleEdits)}
              disabled={update.phase !== "ready"}
              variant="outline"
              size="md"
              className="gap-1.25"
            >
              <RefreshCwIcon className="w-4.5 h-4.5 stroke-[1.5]" />
              {update.phase === "ready" ? "Restart now" : "Restarting..."}
            </Button>
          </>
        ) : (
          <Button
            onClick={handleCheckForUpdates}
            disabled={checkingUpdate}
            variant="outline"
            size="md"
            className="gap-1.25"
          >
            {checkingUpdate ? (
              <>
                <SpinnerIcon className="w-4.5 h-4.5 stroke-[1.5] animate-spin" />
                Checking...
              </>
            ) : (
              <>
                <RefreshCwIcon className="w-4.5 h-4.5 stroke-[1.5]" />
                Check for updates
              </>
            )}
          </Button>
        )}
      </section>

      <div className="border-t border-border border-dashed" />

      <section className="pb-2">
        <h2 className="text-xl font-medium mb-1">About Aether</h2>
        <p className="text-sm text-text-muted mb-4">
          Aether is an agent-first, local markdown alternative to Notion. Your
          pages are plain .md files in a folder you pick, with no account and no
          cloud. AI agents read and edit the same pages through the aether CLI,
          and git sync moves them between your devices.
        </p>
        <div className="flex items-center gap-1">
          <Button
            onClick={() => openInBrowser("https://github.com/koushikxd/Aether")}
            variant="outline"
            size="md"
            className="gap-1.25"
          >
            <GithubIcon className="w-4.5 h-4.5 stroke-[1.5]" />
            View on GitHub
          </Button>
          <Button
            onClick={() =>
              openInBrowser("https://github.com/koushikxd/Aether/issues")
            }
            variant="ghost"
            size="md"
            className="gap-1.25 text-text"
          >
            Submit feedback
          </Button>
        </div>
      </section>
    </div>
  );
}
