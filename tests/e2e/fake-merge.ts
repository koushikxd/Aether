// Fake git commands for a repo with a remote: commit, sync, the first push,
// and the merge editor's conflict commands. Wired into fake-backend.ts.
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

/** A repo with a remote whose next pull conflicts on `files` (none: it pulls cleanly). */
export interface FakeConflicts {
  files: ConflictFile[];
  /** Mid-merge: when the workspace opens, or once a test sets it, as an agent sync does. */
  midMerge?: boolean;
  /** Paths the last commit does not have when the workspace opens. */
  uncommitted?: string[];
  /** The remote has no commits yet, as after cloning a new repository: no upstream until the first push. */
  emptyRemote?: boolean;
}

declare global {
  interface Window {
    aetherFakeConflicts?: FakeConflicts;
  }
}

// sync::MERGING and libgit::pull's sentence with no upstream.
const MERGING =
  "A sync is stopped on conflicts. Finish or cancel it, then commit.";
const NO_UPSTREAM =
  "This branch has no upstream on the remote yet. Push it first, then sync again.";

export function mergeHandlers(ctx: FakeContext): Record<string, Handler> {
  const seed = window.aetherFakeConflicts;
  if (!seed) return {};
  const resolved = new Set<string>();
  // The workspace as of the last commit
  let committed: FakeFiles = { ...ctx.files };
  for (const path of seed.uncommitted ?? []) delete committed[path];
  let ahead = 0;
  let hasUpstream = !seed.emptyRemote;
  // The remote holds commits that conflict with this device's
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
    // libgit::status reports -1 for the counts of a branch with no upstream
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
    // Mirrors sync::commit and git::commit_all.
    git_commit: (): GitResult => {
      if (seed.midMerge) return { message: null, error: MERGING };
      if (changedCount() === 0) {
        return { message: "Nothing to commit", error: null };
      }
      committed = { ...ctx.files };
      ahead += 1;
      return { message: "Changes committed", error: null };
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
    // Mirrors git::push_with_upstream: an unborn branch has nothing to push
    git_push_with_upstream: (): GitResult => {
      if (!hasUpstream && ahead === 0) {
        return { message: "Nothing to push yet", error: null };
      }
      hasUpstream = true;
      ahead = 0;
      return { message: "Pushed and tracking origin/main", error: null };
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
    // commits the merge and pushes it at once.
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
      return { message: "Sync canceled", error: null };
    },
  };
}
