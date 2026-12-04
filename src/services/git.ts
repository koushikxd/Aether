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

export type SyncOutcome =
  | { kind: "synced"; pulled: boolean; pushed: boolean }
  | { kind: "conflicts" }
  | { kind: "failed"; pulled: boolean; error: string };

export async function gitSync(): Promise<SyncOutcome> {
  return invoke("git_sync");
}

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

export type ConflictChunk =
  | { kind: "same"; text: string }
  | { kind: "conflict"; ours: string; theirs: string };

export interface ConflictFile {
  path: string;
  isPrivate: boolean;
  pickOnly: boolean;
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

export async function getConflicts(): Promise<ConflictFile[]> {
  return invoke("git_conflicts");
}

export async function resolveConflict(
  path: string,
  resolution: ConflictResolution,
): Promise<void> {
  return invoke("git_resolve_conflict", { path, resolution });
}

export async function finishMerge(): Promise<SyncOutcome> {
  return invoke("git_finish_merge");
}

export async function abortMerge(): Promise<GitResult> {
  return invoke("git_abort_merge");
}

export interface CommitAuthor {
  name: string;
  email: string;
}

export interface CloneRequest {
  url: string;
  token: string;
  authorName: string;
  authorEmail: string;
}

export async function cloneWorkspace(request: CloneRequest): Promise<string> {
  return invoke("git_clone_workspace", { ...request });
}

export async function hasToken(): Promise<boolean> {
  return invoke("git_has_token");
}

export async function setToken(token: string): Promise<void> {
  return invoke("git_set_token", { token });
}

export async function removeToken(): Promise<void> {
  return invoke("git_remove_token");
}

export async function getAuthor(): Promise<CommitAuthor | null> {
  return invoke("git_get_author");
}

export async function setAuthor(author: CommitAuthor): Promise<void> {
  return invoke("git_set_author", { ...author });
}
