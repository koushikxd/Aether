import { useState } from "react";
import { toast } from "sonner";
import {
  check as checkForUpdate,
  type Update,
} from "@tauri-apps/plugin-updater";

/** Checks for an update and offers it in a toast: at startup, and from About. */
export async function showUpdateToast(): Promise<
  "update" | "no-update" | "offline" | "error"
> {
  try {
    const update = await checkForUpdate();
    if (update) {
      toast(<UpdateToast update={update} toastId="update-toast" />, {
        id: "update-toast",
        duration: Infinity,
        closeButton: true,
      });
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

function UpdateToast({
  update,
  toastId,
}: {
  update: Update;
  toastId: string | number;
}) {
  const [installing, setInstalling] = useState(false);

  const handleUpdate = async () => {
    setInstalling(true);
    try {
      await update.downloadAndInstall();
      toast.dismiss(toastId);
      toast.success("Update installed. Restart Aether to use it.", {
        duration: Infinity,
        closeButton: true,
      });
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
      <button
        onClick={handleUpdate}
        disabled={installing}
        className="self-start mt-1 text-xs font-medium px-3 py-1.5 rounded-md bg-text text-bg hover:opacity-90 disabled:opacity-50 transition-opacity"
      >
        {installing ? "Installing..." : "Update now"}
      </button>
    </div>
  );
}
