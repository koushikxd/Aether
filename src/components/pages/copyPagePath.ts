import { toast } from "sonner";
import { errorMessage } from "../../lib/errors";
import { pagePath } from "../../services/pages";
import { copyToClipboard } from "../../services/system";

export async function copyPagePath(id: string) {
  try {
    await copyToClipboard(await pagePath(id));
    toast.success("File path copied");
  } catch (error) {
    toast.error(
      errorMessage(error, "Could not copy the file path. Try again."),
    );
  }
}
