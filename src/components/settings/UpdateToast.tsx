import { useState } from "react";
import { toast } from "sonner";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  check as checkForUpdate,
  type Update,
} from "@tauri-apps/plugin-updater";
import { editorSave } from "../../context/editorSave";

const BACKGROUND_CHECK_INTERVAL_MS = 60 * 60_000;
const STARTUP_CHECK_DELAY_MS = 3000;

let offeredVersion: string | null = null;

function checkInBackground() {
  void showUpdateToast("background");
}

export function checkForUpdatesInBackground(): () => void {
  const startup = setTimeout(checkInBackground, STARTUP_CHECK_DELAY_MS);
  const hourly = setInterval(checkInBackground, BACKGROUND_CHECK_INTERVAL_MS);
  window.addEventListener("focus", checkInBackground);
  return () => {
    clearTimeout(startup);
    clearInterval(hourly);
    window.removeEventListener("focus", checkInBackground);
  };
}

export async function showUpdateToast(
  trigger: "manual" | "background" = "manual",
): Promise<"update" | "no-update" | "offline" | "error"> {
  try {
    const update = await checkForUpdate();
    if (update) {
      if (trigger === "manual" || update.version !== offeredVersion) {
        offeredVersion = update.version;
        toast(<UpdateToast update={update} />, {
          id: "update-toast",
          duration: Infinity,
          closeButton: true,
        });
      }
      return "update";
    }
    return "no-update";
  } catch (err) {
    const msg = String(err);
    if (msg.includes("404")) return "no-update";
    if (msg.includes("network") || msg.includes("Could not fetch")) {
      return "offline";
    }
    console.error("Update check failed:", err);
    return "error";
  }
}

function UpdateToast({ update }: { update: Update }) {
  const [installing, setInstalling] = useState(false);
  const [waitingForChoice, setWaitingForChoice] = useState(false);

  const handleUpdate = async () => {
    setInstalling(true);
    try {
      await update.download();
      await editorSave.current?.settle(() => setWaitingForChoice(true));
      await update.install();
      await relaunch();
    } catch (err) {
      console.error("Update failed:", err);
      toast.error("Could not install the update. Try again later.");
      setInstalling(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="font-medium text-sm">
        Aether {update.version} is available
      </div>
      {update.body && (
        <div className="text-xs text-text-muted line-clamp-3">
          {update.body}
        </div>
      )}
      {waitingForChoice ? (
        <div className="text-xs">
          Choose which version to keep, then Aether restarts.
        </div>
      ) : (
        <button
          onClick={handleUpdate}
          disabled={installing}
          className="self-start mt-1 text-xs font-medium px-3 py-1.5 rounded-md bg-text text-bg hover:opacity-90 disabled:opacity-50 transition-opacity"
        >
          {installing ? "Installing..." : "Update now"}
        </button>
      )}
    </div>
  );
}
