// Fake git conflict commands (merge editor). Wired into fake-backend.ts.
import type {
  ConflictFile,
  GitResult,
  GitStatus,
  SyncOutcome,
} from "../../src/services/git";
import type { FakeContext } from "./fake-vault";

type Args = Record<string, unknown>;
type Handler = (args: Args) => unknown;

/** A repo with a remote whose next pull conflicts on `files`. */
export interface FakeConflicts {
  files: ConflictFile[];
  /** Mid-merge: when the workspace opens, or once a test sets it, as an agent sync does. */
  midMerge?: boolean;
}

declare global {
  interface Window {
    aetherFakeConflicts?: FakeConflicts;
  }
}

export function mergeHandlers(ctx: FakeContext): Record<string, Handler> {
  const seed = window.aetherFakeConflicts;
  if (!seed) return {};
  const resolved = new Set<string>();
  return {
    git_is_available: () => true,
    git_is_enabled: () => ctx.readSettings().gitEnabled ?? true,
    git_get_status: (): GitStatus => ({
      isRepo: true,
      hasRemote: true,
      hasUpstream: true,
      remoteUrl: "https://github.com/me/notes.git",
      changedCount: 0,
      aheadCount: 0,
      behindCount: seed.midMerge ? 0 : 1,
      currentBranch: "main",
    }),
    git_sync: (): SyncOutcome => {
      seed.midMerge = true;
      resolved.clear();
      return { kind: "conflicts" };
    },
    git_conflicts: () => (seed.midMerge ? seed.files : []),
    // Mirrors merge::resolve for a text result: it is written to the file.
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
    // Mirrors sync::finish: it refuses while a conflict is unresolved, then
    // pushes the merge commit at once.
    git_finish_merge: (): SyncOutcome => {
      if (seed.files.some((file) => !resolved.has(file.path))) {
        return {
          kind: "failed",
          pulled: false,
          error: "Resolve every conflict first",
        };
      }
      seed.midMerge = false;
      return { kind: "synced", pulled: true, pushed: true };
    },
    git_abort_merge: (): GitResult => {
      seed.midMerge = false;
      return { message: "Sync canceled", error: null };
    },
  };
}
