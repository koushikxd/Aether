import { useCallback } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { errorMessage } from "../../lib/errors";
import { usePagesActions } from "../../context/PagesContext";

/** Asks for a folder and opens it as the workspace, for the welcome screen and Settings. */
export function useChooseWorkspace(current?: string | null) {
  const { setWorkspace } = usePagesActions();
  return useCallback(async () => {
    let selected: string | string[] | null;
    try {
      selected = await open({
        directory: true,
        multiple: false,
        title: "Choose workspace folder",
        defaultPath: current ?? undefined,
        canCreateDirectories: true,
      });
    } catch (err) {
      toast.error(
        errorMessage(err, "Could not open the folder picker. Try again."),
      );
      return;
    }
    if (typeof selected === "string") await setWorkspace(selected);
  }, [current, setWorkspace]);
}
