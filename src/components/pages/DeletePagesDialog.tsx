import { useCallback, useRef, useState } from "react";
import { usePagesActions } from "../../context/PagesContext";
import { outermostIds } from "../../lib/pageIds";
import { createHandle, useProvideHandle } from "../../lib/handle";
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
import { useDeleteWarning } from "./useDeleteWarning";

interface Request {
  ids: string[];
  resolve: (confirmed: boolean) => void;
}

const confirmHandle = createHandle<(ids: string[]) => Promise<boolean>>();

export function confirmDeletePages(ids: string[]): Promise<boolean> {
  return confirmHandle.current?.(ids) ?? Promise.resolve(false);
}

export function DeletePagesDialog() {
  const { deletePage } = usePagesActions();
  const [request, setRequest] = useState<Request | null>(null);
  const [deleting, setDeleting] = useState(false);
  const warning = useDeleteWarning(request?.ids ?? null);
  const pendingRef = useRef<Request | null>(null);

  const finish = useCallback((confirmed: boolean) => {
    pendingRef.current?.resolve(confirmed);
    pendingRef.current = null;
    setRequest(null);
  }, []);

  const confirm = useCallback(
    (ids: string[]) =>
      new Promise<boolean>((resolve) => {
        pendingRef.current?.resolve(false);
        const next = { ids: outermostIds(ids), resolve };
        pendingRef.current = next;
        setRequest(next);
      }),
    [],
  );
  useProvideHandle(confirmHandle, confirm);

  const handleDelete = async () => {
    if (!request || deleting) return;
    setDeleting(true);
    for (const id of request.ids) await deletePage(id);
    setDeleting(false);
    if (pendingRef.current === request) finish(true);
  };

  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => !open && finish(false)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{warning.title}</AlertDialogTitle>
          <AlertDialogDescription>{warning.text}</AlertDialogDescription>
          {warning.error && (
            <p role="alert" className="text-sm text-text">
              {warning.error}
            </p>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting || !warning.ready}
            onClick={(e) => {
              e.preventDefault();
              void handleDelete();
            }}
          >
            {deleting ? "Deleting…" : warning.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
