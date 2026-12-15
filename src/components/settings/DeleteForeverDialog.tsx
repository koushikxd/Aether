import type { ArchivedPage } from "../../services/pages";
import { plural } from "../../lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui";

interface DeleteForeverDialogProps {
  pages: ArchivedPage[] | null;
  onClose: () => void;
  onConfirm: (pages: ArchivedPage[]) => void;
}

export function DeleteForeverDialog({
  pages,
  onClose,
  onConfirm,
}: DeleteForeverDialogProps) {
  const count = (pages ?? []).reduce((sum, page) => sum + 1 + page.subPages, 0);
  return (
    <AlertDialog
      open={pages !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pages?.length === 1
              ? `Delete "${pages[0].title}" forever?`
              : "Empty the archive?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            This deletes {plural(count, "page")} from this device. This action
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => pages && onConfirm(pages)}>
            Delete forever
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
