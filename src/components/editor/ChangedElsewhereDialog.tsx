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

interface ChangedElsewhereDialogProps {
  open: boolean;
  onLoad: () => void;
  onKeep: () => void;
}

/** Asks which version wins when the open page's file changed under unsaved edits. */
export function ChangedElsewhereDialog({
  open,
  onLoad,
  onKeep,
}: ChangedElsewhereDialogProps) {
  return (
    <AlertDialog open={open}>
      <AlertDialogContent
        // It opens mid-typing: a focused button would take the next Space or Enter
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>This page changed elsewhere</AlertDialogTitle>
          <AlertDialogDescription>
            Its file was saved outside the editor while you had unsaved edits.
            Keep your edits and replace that change, or load the new version and
            lose your edits.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onLoad}>
            Load the new version
          </AlertDialogCancel>
          <AlertDialogAction onClick={onKeep}>Keep my edits</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
