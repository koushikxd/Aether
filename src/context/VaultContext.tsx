import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { useGit } from "./GitContext";
import { usePagesActions, usePagesData } from "./PagesContext";
import { errorMessage } from "../lib/errors";
import { isInside } from "../lib/pageIds";
import * as vault from "../services/vault";
import type { VaultStatus } from "../services/vault";
export type VaultDialog =
  | { kind: "generate"; key: string | null }
  | { kind: "enter" }
  | { kind: "show"; key: string }
  | { kind: "make-public"; id: string; title: string };

interface VaultContextValue {
  status: VaultStatus | null;
  privateIds: Set<string>;
  privateRoots: Set<string>;
  isPrivate: (id: string) => boolean;
  containsPrivate: (id: string) => boolean;
  generateKey: () => Promise<void>;
  enterKey: () => void;
  showKey: () => Promise<void>;
  makePrivate: (ids: string[]) => Promise<boolean>;
  makePublic: (id: string, title: string) => void;
  dialog: VaultDialog | null;
  generating: boolean;
  closeDialog: (keyReady: boolean) => void;
  unlock: (key: string) => Promise<string | null>;
  confirmMakePublic: () => void;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const { pages, workspace } = usePagesData();
  const { refreshPages, changePages } = usePagesActions();
  const { status: gitStatus } = useGit();
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [dialog, setDialog] = useState<VaultDialog | null>(null);
  const [generating, setGenerating] = useState(false);
  const keyWaiterRef = useRef<((ready: boolean) => void) | null>(null);

  const [prevWorkspace, setPrevWorkspace] = useState(workspace);
  if (workspace !== prevWorkspace) {
    setPrevWorkspace(workspace);
    setStatus(null);
  }

  useEffect(() => {
    if (!workspace) return undefined;
    let cancelled = false;
    vault
      .getVaultStatus()
      .then((next) => {
        if (cancelled) return;
        setStatus((prev) =>
          JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
        );
      })
      .catch((error: unknown) =>
        toast.error(
          errorMessage(
            error,
            "Could not read which pages are private. Restart Aether to try again.",
          ),
          { id: "vault-status" },
        ),
      );
    return () => {
      cancelled = true;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- pages and gitStatus are intentional refetch triggers: a sync or the backend's decrypt step can change the vault
  }, [workspace, pages, gitStatus]);

  const closeDialog = useCallback((keyReady: boolean) => {
    setDialog(null);
    keyWaiterRef.current?.(keyReady);
    keyWaiterRef.current = null;
  }, []);

  const generateKey = useCallback(async () => {
    setGenerating(true);
    try {
      const key = await vault.generateVaultKey();
      setDialog({ kind: "generate", key });
      setStatus(await vault.getVaultStatus());
    } catch (error) {
      toast.error(errorMessage(error, "Could not generate a key. Try again."));
    } finally {
      setGenerating(false);
    }
  }, []);

  const enterKey = useCallback(() => setDialog({ kind: "enter" }), []);

  const showKey = useCallback(async () => {
    try {
      setDialog({ kind: "show", key: await vault.showVaultKey() });
    } catch (error) {
      toast.error(errorMessage(error, "Could not read the key. Try again."));
    }
  }, []);

  const unlock = useCallback(
    async (key: string): Promise<string | null> => {
      try {
        setStatus(await vault.enterVaultKey(key));
      } catch (error) {
        return errorMessage(error, "Could not check the key. Try again.");
      }
      closeDialog(true);
      await refreshPages();
      return null;
    },
    [closeDialog, refreshPages],
  );

  const setPrivate = useCallback(
    async (
      ids: string[],
      isPrivate: boolean,
      keyReady: () => Promise<boolean> = async () => true,
    ): Promise<boolean> => {
      let marked = false;
      const changed = await changePages(
        isPrivate
          ? "Could not make the page private. Try again."
          : "Could not make the page public. Try again.",
        async (current) => {
          if (!(await keyReady())) return;
          setStatus(await vault.setPagesPrivate(ids.map(current), isPrivate));
          marked = true;
        },
      );
      return changed && marked;
    },
    [changePages],
  );

  const makePrivate = useCallback(
    (ids: string[]): Promise<boolean> =>
      setPrivate(ids, true, async () => {
        if (status?.hasVault && status.unlocked) return true;
        const keyReady = new Promise<boolean>((resolve) => {
          keyWaiterRef.current?.(false);
          keyWaiterRef.current = resolve;
        });
        setDialog(
          status?.hasVault
            ? { kind: "enter" }
            : { kind: "generate", key: null },
        );
        return keyReady;
      }),
    [status, setPrivate],
  );

  const makePublic = useCallback(
    (id: string, title: string) =>
      setDialog({ kind: "make-public", id, title }),
    [],
  );

  const confirmMakePublic = useCallback(() => {
    if (dialog?.kind !== "make-public") return;
    closeDialog(false);
    void setPrivate([dialog.id], false);
  }, [dialog, closeDialog, setPrivate]);

  const privateIds = useMemo(() => new Set(status?.privatePageIds), [status]);
  const privateRoots = useMemo(() => new Set(status?.privateRoots), [status]);
  const isPrivate = useCallback(
    (id: string) => [...privateRoots].some((root) => isInside(id, root)),
    [privateRoots],
  );
  const containsPrivate = useCallback(
    (id: string) =>
      isPrivate(id) || [...privateIds].some((page) => isInside(page, id)),
    [isPrivate, privateIds],
  );

  const value = useMemo<VaultContextValue>(
    () => ({
      status,
      privateIds,
      privateRoots,
      isPrivate,
      containsPrivate,
      generateKey,
      enterKey,
      showKey,
      makePrivate,
      makePublic,
      dialog,
      generating,
      closeDialog,
      unlock,
      confirmMakePublic,
    }),
    [
      status,
      privateIds,
      privateRoots,
      isPrivate,
      containsPrivate,
      generateKey,
      enterKey,
      showKey,
      makePrivate,
      makePublic,
      dialog,
      generating,
      closeDialog,
      unlock,
      confirmMakePublic,
    ],
  );

  return (
    <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
  );
}

export function useVault() {
  const context = useContext(VaultContext);
  if (!context) throw new Error("useVault must be used within a VaultProvider");
  return context;
}

export function useOptionalVault() {
  return useContext(VaultContext);
}
