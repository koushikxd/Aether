import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  check as checkForUpdate,
  type Update,
} from "@tauri-apps/plugin-updater";
import { usePagesActions, type EditsSettler } from "../../context/PagesContext";

type UpdatePhase =
  | "available"
  | "downloading"
  | "ready"
  | "restarting"
  | "waitingForChoice";

interface UpdateState {
  update: Update;
  phase: UpdatePhase;
}

// Module state, not React state, so the toast and Settings show one download
// and the download outlives the toast being closed.
let updateState: UpdateState | null = null;
const listeners = new Set<() => void>();

function setPhase(update: Update, phase: UpdatePhase) {
  updateState = { update, phase };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The update is downloaded, so Restart now installs it. */
export function isDownloaded(phase: UpdatePhase) {
  return phase !== "available" && phase !== "downloading";
}

export function useUpdateState() {
  return useSyncExternalStore(subscribe, () => updateState);
}

function openToast() {
  toast(<UpdateToast />, {
    id: "update-toast",
    duration: Infinity,
    closeButton: true,
  });
}

/** Checks for an update and offers it in a toast: at startup, and from About. */
export async function showUpdateToast(): Promise<
  "update" | "no-update" | "offline" | "error"
> {
  // A check would replace the update whose download is underway or done
  if (updateState && updateState.phase !== "available") {
    openToast();
    return "update";
  }
  try {
    const update = await checkForUpdate();
    if (update) {
      setPhase(update, "available");
      openToast();
      return "update";
    }
    return "no-update";
  } catch (err) {
    // The updater plugin rejects with a bare message and no error kind, so
    // only its text tells a missing release (404, no release published yet)
    // or an offline machine from a real failure
    const msg = String(err);
    if (msg.includes("404")) return "no-update";
    if (msg.includes("network") || msg.includes("Could not fetch")) {
      return "offline";
    }
    console.error("Update check failed:", err);
    return "error";
  }
}

async function downloadUpdate(update: Update) {
  setPhase(update, "downloading");
  try {
    await update.download();
    setPhase(update, "ready");
  } catch (err) {
    console.error("Update download failed:", err);
    toast.error("Could not download the update. Try again later.");
    setPhase(update, "available");
  }
}

export async function restartToUpdate(
  update: Update,
  settleEdits: EditsSettler,
) {
  setPhase(update, "restarting");
  try {
    // Before install: on Windows, install quits Aether itself
    await settleEdits(() => setPhase(update, "waitingForChoice"));
    setPhase(update, "restarting");
    await update.install();
    await relaunch();
  } catch (err) {
    console.error("Update failed:", err);
    toast.error("Could not install the update. Try again later.");
    // A failed install may have consumed the downloaded bytes
    setPhase(update, "available");
  }
}

export const WAITING_FOR_CHOICE =
  "Choose which version to keep, then Aether restarts.";

function UpdateToast() {
  const state = useUpdateState();
  const { settleEdits } = usePagesActions();
  if (!state) return null;
  const { update, phase } = state;
  const downloaded = isDownloaded(phase);

  return (
    <div className="flex flex-col gap-1">
      <div className="font-medium text-sm">
        {downloaded
          ? `Aether ${update.version} is ready`
          : `Aether ${update.version} is available`}
      </div>
      {downloaded ? (
        <div className="text-xs text-text-muted">
          Restart now, or later from Settings, About.
        </div>
      ) : (
        update.body && (
          <div className="text-xs text-text-muted line-clamp-3">
            {update.body}
          </div>
        )
      )}
      {phase === "waitingForChoice" ? (
        <div className="text-xs">{WAITING_FOR_CHOICE}</div>
      ) : downloaded ? (
        <ToastButton
          onClick={() => restartToUpdate(update, settleEdits)}
          disabled={phase === "restarting"}
        >
          {phase === "restarting" ? "Restarting..." : "Restart now"}
        </ToastButton>
      ) : (
        <ToastButton
          onClick={() => downloadUpdate(update)}
          disabled={phase === "downloading"}
        >
          {phase === "downloading" ? "Downloading..." : "Download"}
        </ToastButton>
      )}
    </div>
  );
}

function ToastButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  children: string;
}) {
  return (
    <button
      // Focus stays in the editor: once focus enters the toaster, Sonner
      // sends the next click elsewhere back to what was focused before
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      className="self-start mt-1 text-xs font-medium px-3 py-1.5 rounded-md bg-text text-bg hover:opacity-90 disabled:opacity-50 transition-opacity"
    >
      {children}
    </button>
  );
}
