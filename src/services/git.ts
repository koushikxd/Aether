import { invoke } from "@tauri-apps/api/core";

export interface GitStatus {
  isRepo: boolean;
  hasRemote: boolean;
  hasUpstream: boolean;
  remoteUrl: string | null;
  changedCount: number;
  aheadCount: number;
  behindCount: number;
  currentBranch: string | null;
}

export interface GitResult {
  message: string | null;
  error: string | null;
}

export async function isGitAvailable(): Promise<boolean> {
  return invoke("git_is_available");
}

export async function getGitStatus(): Promise<GitStatus> {
  return invoke("git_get_status");
}

export async function initGitRepo(): Promise<void> {
  return invoke("git_init_repo");
}

export async function gitCommit(message: string): Promise<GitResult> {
  return invoke("git_commit", { message });
}

export async function gitFetch(): Promise<GitResult> {
  return invoke("git_fetch");
}

/** How a sync, or the finished merge that continues one, ended. */
export type SyncOutcome =
  /** `pulled`: changes from the remote landed. `pushed`: local commits went up. */
  | { kind: "synced"; pulled: boolean; pushed: boolean }
  /** The pull stopped on conflicts; a merge is in progress. */
  | { kind: "conflicts" }
  /** `pulled` true: the pull or merge landed and only the push failed. */
  | { kind: "failed"; pulled: boolean; error: string };

/** Pulls (private pages included), then pushes if the branch is ahead. */
export async function gitSync(): Promise<SyncOutcome> {
  return invoke("git_sync");
}

/** The workspace's git setting, or when unset, whether it is a git repo. */
export async function isGitEnabled(): Promise<boolean> {
  return invoke("git_is_enabled");
}

export async function addRemote(url: string): Promise<GitResult> {
  return invoke("git_add_remote", { url });
}

export async function setRemoteUrl(url: string): Promise<GitResult> {
  return invoke("git_set_remote_url", { url });
}

export async function removeRemote(): Promise<GitResult> {
  return invoke("git_remove_remote");
}

export async function pushWithUpstream(): Promise<GitResult> {
  return invoke("git_push_with_upstream");
}

/** A piece of a conflicting text file: shared text, or the two sides of a conflict. */
export type ConflictChunk =
  | { kind: "same"; text: string }
  | { kind: "conflict"; ours: string; theirs: string };

export interface ConflictFile {
  /** Path relative to the workspace, e.g. `Finance/Bank.md`. */
  path: string;
  isPrivate: boolean;
  /**
   * The user can only keep one side: binary files, and files deleted on one
   * side. `chunks` is empty then.
   */
  pickOnly: boolean;
  /** True when that side deleted the file. */
  oursDeleted: boolean;
  theirsDeleted: boolean;
  chunks: ConflictChunk[];
}

export type ConflictResolution =
  | { kind: "text"; content: string }
  | { kind: "ours" }
  | { kind: "theirs" };

export interface ResolvedFile {
  path: string;
  resolution: ConflictResolution;
}

/** Conflicting files of an unfinished merge. Empty when no merge is in progress. */
export async function getConflicts(): Promise<ConflictFile[]> {
  return invoke("git_conflicts");
}

/** Writes and stages one file's resolution (encrypting it when private). */
export async function resolveConflict(
  path: string,
  resolution: ConflictResolution,
): Promise<void> {
  return invoke("git_resolve_conflict", { path, resolution });
}

/** Commits the merge once every file is resolved, then pushes if ahead. */
export async function finishMerge(): Promise<SyncOutcome> {
  return invoke("git_finish_merge");
}

/** `git merge --abort`: back to the state before the pull. */
export async function abortMerge(): Promise<GitResult> {
  return invoke("git_abort_merge");
}

export interface CommitAuthor {
  name: string;
  email: string;
}

export interface CloneRequest {
  /** The repository's HTTPS address. */
  url: string;
  /** A fine-grained personal access token with Contents read and write. */
  token: string;
  authorName: string;
  authorEmail: string;
}

/** Clones the repository into the app's data folder. Resolves to the workspace path. */
export async function cloneWorkspace(request: CloneRequest): Promise<string> {
  return invoke("git_clone_workspace", { ...request });
}

/** Whether this device has a token saved for the remote. */
export async function hasToken(): Promise<boolean> {
  return invoke("git_has_token");
}

export async function setToken(token: string): Promise<void> {
  return invoke("git_set_token", { token });
}

export async function removeToken(): Promise<void> {
  return invoke("git_remove_token");
}

/** The name and email commits are made with, or null when none is set. */
export async function getAuthor(): Promise<CommitAuthor | null> {
  return invoke("git_get_author");
}

export async function setAuthor(author: CommitAuthor): Promise<void> {
  return invoke("git_set_author", { ...author });
}
