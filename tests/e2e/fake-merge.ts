import type {
  ConflictFile,
  GitResult,
  GitStatus,
  SyncOutcome,
} from "../../src/services/git";
import type { FakeFiles } from "./fake-backend";
import type { FakeContext } from "./fake-vault";

type Args = Record<string, unknown>;
type Handler = (args: Args) => unknown;

export interface FakeConflicts {
  files: ConflictFile[];
  midMerge?: boolean;
  uncommitted?: string[];
  emptyRemote?: boolean;
}

declare global {
  interface Window {
    aetherFakeConflicts?: FakeConflicts;
  }
}

const MERGING =
  "A sync is stopped on conflicts. Finish or cancel it, then commit.";
const NO_UPSTREAM =
  "This branch has no upstream on the remote yet. Push it first, then sync again.";

export function mergeHandlers(ctx: FakeContext): Record<string, Handler> {
  const seed = window.aetherFakeConflicts;
  if (!seed) return {};
  const resolved = new Set<string>();
  let committed: FakeFiles = { ...ctx.files };
  for (const path of seed.uncommitted ?? []) delete committed[path];
  let ahead = 0;
  let hasUpstream = !seed.emptyRemote;
  let incoming = seed.files.length > 0;

  const changedCount = () => {
    const paths = new Set([
      ...Object.keys(ctx.files),
      ...Object.keys(committed),
    ]);
    return [...paths].filter((path) => ctx.files[path] !== committed[path])
      .length;
  };

  return {
    git_is_available: () => true,
    git_is_enabled: () => ctx.readSettings().gitEnabled ?? true,
    git_get_status: (): GitStatus => ({
      isRepo: true,
      hasRemote: true,
      hasUpstream,
      remoteUrl: "https://github.com/me/notes.git",
      changedCount: changedCount(),
      aheadCount: hasUpstream ? ahead : -1,
      behindCount: hasUpstream ? Number(incoming && !seed.midMerge) : -1,
      currentBranch: "main",
    }),
    git_commit: (): GitResult => {
      if (seed.midMerge)
        return { success: false, message: null, error: MERGING };
      if (changedCount() === 0) {
        return { success: true, message: "Nothing to commit", error: null };
      }
      committed = { ...ctx.files };
      ahead += 1;
      return { success: true, message: "Changes committed", error: null };
    },
    git_sync: (): SyncOutcome => {
      if (!hasUpstream) {
        return { kind: "failed", pulled: false, error: NO_UPSTREAM };
      }
      if (incoming) {
        seed.midMerge = true;
        resolved.clear();
        return { kind: "conflicts" };
      }
      const pushed = ahead > 0;
      ahead = 0;
      return { kind: "synced", pulled: false, pushed };
    },
    git_push_with_upstream: (): GitResult => {
      if (!hasUpstream && ahead === 0) {
        return { success: true, message: "Nothing to push yet", error: null };
      }
      hasUpstream = true;
      ahead = 0;
      return {
        success: true,
        message: "Pushed and tracking origin/main",
        error: null,
      };
    },
    git_conflicts: () => (seed.midMerge ? seed.files : []),
    git_resolve_conflict: (args) => {
      const { resolution } = args;
      if (
        typeof resolution === "object" &&
        resolution !== null &&
        "content" in resolution &&
        typeof resolution.content === "string"
      ) {
        ctx.writeFile(String(args.path), resolution.content);
      }
      resolved.add(String(args.path));
      return null;
    },
    git_finish_merge: (): SyncOutcome => {
      if (seed.files.some((file) => !resolved.has(file.path))) {
        return {
          kind: "failed",
          pulled: false,
          error: "Resolve every conflict, then finish the sync.",
        };
      }
      seed.midMerge = false;
      incoming = false;
      committed = { ...ctx.files };
      ahead = 0;
      return { kind: "synced", pulled: true, pushed: true };
    },
    git_abort_merge: (): GitResult => {
      seed.midMerge = false;
      return { success: true, message: "Sync canceled", error: null };
    },
  };
}
