import type { FakeFiles } from "./fake-backend";
import { isInside } from "../../src/lib/pageIds";
import type { GitStatus, SyncOutcome } from "../../src/services/git";
import type { VaultStatus } from "../../src/services/vault";
import type { Settings } from "../../src/types/page";

type Args = Record<string, unknown>;
type Handler = (args: Args) => unknown;

export interface FakeContext {
  files: FakeFiles;
  writeFile: (path: string, content: string) => void;
  createBarePageFile: (id: string) => void;
  readSettings: () => Settings;
  settingsForUpdate: () => Settings;
  pageIds: () => string[];
}

export interface FakeVaultSeed {
  key: string;
  unlocked: boolean;
  privateRoots?: string[];
  lockedFiles?: FakeFiles;
  arrivesOnPull?: boolean;
}

declare global {
  interface Window {
    aetherFakeVault?: FakeVaultSeed;
  }
}

const FAKE_KEY = "aether-key-Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FycGw";

export function isKeyText(text: string): boolean {
  return /^aether-key-[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(text.trim());
}

function inside(path: string, dir: string): boolean {
  return path.startsWith(`${dir}/`);
}

export function vaultHandlers(ctx: FakeContext): Record<string, Handler> {
  const seed = window.aetherFakeVault;
  let key = seed?.arrivesOnPull ? null : (seed?.key ?? null);
  let unlocked = seed?.unlocked ?? false;
  let lockedFiles: FakeFiles = unlocked ? {} : { ...seed?.lockedFiles };
  let roots = [...(seed?.privateRoots ?? [])];

  const status = (): VaultStatus => {
    const none: VaultStatus = {
      hasVault: key !== null,
      unlocked: false,
      lockedCount: 0,
      privateRoots: [],
      privatePageIds: [],
    };
    if (key === null) return none;
    if (!unlocked) {
      return { ...none, lockedCount: Object.keys(lockedFiles).length };
    }
    const privateRoots = [...roots];
    privateRoots.sort();
    const privatePageIds = ctx
      .pageIds()
      .filter((id) => roots.some((root) => isInside(id, root)));
    privatePageIds.sort();
    return { ...none, unlocked: true, privateRoots, privatePageIds };
  };

  let pulled = false;
  const remote: Record<string, Handler> = {
    git_is_available: () => true,
    git_is_enabled: () => ctx.readSettings().gitEnabled ?? true,
    git_get_status: (): GitStatus => ({
      isRepo: true,
      hasRemote: true,
      hasUpstream: true,
      remoteUrl: "https://github.com/me/notes.git",
      changedCount: 0,
      aheadCount: 0,
      behindCount: pulled ? 0 : 1,
      currentBranch: "main",
    }),
    git_sync: (): SyncOutcome => {
      pulled = true;
      key = seed?.key ?? null;
      return { kind: "synced", pulled: true, pushed: false };
    },
    git_conflicts: () => [],
  };

  return {
    ...(seed?.arrivesOnPull ? remote : {}),
    vault_status: status,
    vault_generate_key: () => {
      if (key !== null)
        return Promise.reject(
          "This workspace already has a key. Enter that key instead.",
        );
      key = FAKE_KEY;
      unlocked = true;
      return key;
    },
    vault_enter_key: (args) => {
      const text = String(args.key);
      if (key === null) {
        return Promise.reject(
          "This workspace has no private pages yet. Sync first, or generate a key.",
        );
      }
      if (!isKeyText(text)) {
        return Promise.reject(
          "That is not a valid key. Paste the whole key, starting with aether-key-.",
        );
      }
      if (text.trim() !== key) {
        return Promise.reject(
          "That key does not match this workspace's private pages. Copy the key from a device that has them, then paste it again.",
        );
      }
      unlocked = true;
      for (const [path, content] of Object.entries(lockedFiles)) {
        ctx.writeFile(path, content);
      }
      lockedFiles = {};
      return status();
    },
    vault_show_key: () => {
      if (key === null) {
        return Promise.reject(
          "This workspace has no key yet. Generate one first.",
        );
      }
      return unlocked
        ? key
        : Promise.reject("This device does not have the key. Enter it first.");
    },
    vault_set_private: (args) => {
      if (key === null || !unlocked) {
        return Promise.reject("Generate or enter a key first.");
      }
      const ids = Array.isArray(args.ids) ? args.ids.map(String) : [];
      if (args.isPrivate) ids.forEach(ctx.createBarePageFile);
      let marks = [...roots];
      for (const id of ids.filter(Boolean)) {
        if (args.isPrivate) {
          if (marks.some((m) => m === id || inside(id, m))) continue;
          marks = [...marks.filter((m) => !inside(m, id)), id];
        } else if (marks.some((m) => inside(id, m))) {
          return Promise.reject(
            "This page is inside a private page. Make that page public first.",
          );
        } else {
          marks = marks.filter((m) => m !== id);
        }
      }
      roots = marks;
      ctx.settingsForUpdate();
      return status();
    },
  };
}
