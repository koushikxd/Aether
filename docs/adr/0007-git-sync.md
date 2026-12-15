# Git sync and merging

Sync commits, merges, and pushes the workspace with git or libgit2, and resolves conflicts in the app. These decisions cover where the two git paths differ and why each step runs in its order.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `spikes/git2-sync/src/lib.rs`

- spikes/git2-sync is a throwaway crate whose tests/ops.rs proves libgit2 (git2) can perform every git CLI operation Aether's sync uses, which justified using libgit2 on Android where there is no git program.

## `spikes/git2-sync/tests/device.rs`

- HTTPS credentials for GitHub use a fixed username (`x-access-token`) with the token as password, because GitHub ignores the username for token auth and any non-empty one works.
- When committing into an empty repository, libgit2 sees an unborn HEAD, so the first commit has no parent and HEAD must be pointed at refs/heads/main by hand before committing.

## `spikes/git2-sync/tests/ops.rs`

- A non-fast-forward rejection is not an Err from git2's Remote::push; it only shows in the push_update_reference callback, so push code (spikes/git2-sync tests/ops.rs push and src-tauri/src/git/libgit.rs push_branch) records the status there and turns it into an error.
- libgit2's merge never moves HEAD itself, so emulating `git pull --no-commit` (merge_upstream in the spike, libgit.rs pull) performs fast-forwards by hand: checkout the target tree, then move the branch reference.
- Conflict markers written by libgit2 label the incoming side with the branch name (`>>>>>>> main`), while the git CLI's pull labels it with the fetched commit, so code must not depend on the exact closing label.
- `git rev-list --left-right --count @{upstream}...HEAD` prints behind then ahead, while git2's graph_ahead_behind(local, upstream) returns (ahead, behind); git.rs get_status and libgit.rs status each parse their own order.
- libgit2 ignores proxy environment variables unless ProxyOptions::auto is set, while the git CLI honours them, so libgit.rs proxy() sets auto on every fetch and push to match the CLI.

## `src-tauri/src/agent_git.rs`

- src-tauri/src/agent_git.rs runs the agent CLI's commit and sync inside the app, because only the app holds the vault key: the CLI (ask) writes a request into a mailbox in the app data folder, starts the app with `--agent-request <id>`, and waits for the reply the app (serve) writes back. Replies name public pages only and give private ones as a count.
- agent_git REPLY_WAIT lets the CLI wait up to ten minutes for the app's reply, because a pull or push on a slow network can legitimately take that long.
- agent_git write_json writes to a temporary file then renames it into place so the other process never reads half a file, and creates mailbox folders with mode 0700 on Unix so other users cannot read requests or replies.
- agent_git::ask removes its request and reply files, except a reply the app writes after the CLI stopped waiting; prune_mailbox, spawned at app start, deletes such leftovers later.
- agent_git::ask deletes its request file after waiting and ignores failure, because the file is still there only when the app never took it, and normally the app already removed it.
- agent_git::serve takes a `run` callback, and the app's run_agent_request takes the shared git lock before calling agent_git::answer, so an agent's commit or sync never interleaves with the app's own git work.
- agent_git::Open, the app's open workspace, is read while holding the git lock (commands/git.rs run_agent_request), so a request that waited for the lock sees the workspace open now, not the one open when it arrived.
- agent_git continue_sync refuses to finish a merge when a conflicted page is missing from its path or spelled differently on disk, because staging would record a deletion and drop the resolution, and a case-only rename would be lost the same way on a case-insensitive disk.

## `src-tauri/src/bin/aether-cli/cli.rs`

## `src-tauri/src/commands/git.rs`

- All git work in commands/git.rs, the app's and the agent CLI's, runs under one git lock so the two never interleave.
- commands/git.rs lock_git recovers a poisoned git lock, so a panic during git work does not block all later git work.
- commands/git.rs run_agent_request takes the git lock before reading the open workspace, so a request that waited sees the workspace open now.
- commands/git.rs remove_workspace checks that the remote has everything and deletes the cloned workspace and token under the git lock, so no sync can land between the check and the delete.

## `src-tauri/src/git.rs`

- git.rs command runs every git with `LC_ALL=C`, because the wrappers read git's English output ("nothing to commit", "Already up to date", "CONFLICT"); on a system set to another language, git translated it and a clean commit or pull read as a failure.
- git.rs libgit() picks libgit2 instead of the git program on Android, which has no git to run; it uses cfg! rather than #[cfg] so desktop builds still compile and lint the libgit2 code the tests exercise.
- git.rs network() sets http.lowSpeedLimit/lowSpeedTime and an SSH ConnectTimeout of 10 seconds, so a stalled transfer or connection fails instead of hanging the sync.
- git.rs get_status infers has_upstream from whether `rev-list @{upstream}...HEAD` succeeds, since it fails when the branch has no upstream.
- git.rs changed_paths and changed_count run `git --no-optional-locks status`, so a status from the CLI never takes the index lock and gets in the way of the app's git work, which may be committing at the same moment.
- In `git status --porcelain -z` a rename or copy entry is followed by a separate NUL-terminated old path, so git.rs changed_paths skips the next entry after R or C codes.
- git.rs commit_all treats a failed `git commit` whose stdout says "nothing to commit" as success, since git reports that case with a failing exit code on stdout.
- git.rs remove_remote treats "No such remote" as success, so removing an already-missing origin converges on the not-connected state.
- git.rs push_with_upstream returns early when HEAD has no commits, the state of a clone of an empty remote, since there is nothing to push yet.
- git.rs merge_file treats exit codes 0 to 127 as success, because `git merge-file` exits with the number of conflicts, so only stdout tells the result.

## `src-tauri/src/git/conflict_markers.rs`

- git/conflict_markers.rs models git's conflict markers: an opening `<<<<<<< label`, a `=======` separator, and a closing `>>>>>>> label`, with this device's side first.
- git/conflict_markers.rs SIZE is git's default marker length of 7, which a conflict-marker-size attribute can make longer, so detection accepts longer markers.
- git/conflict_markers.rs any_line counts markers inside fenced code and markers longer than 7, because git writes conflict markers there too.

## `src-tauri/src/git/libgit.rs`

- libgit.rs status configures StatusOptions so untracked folders count once and ignored files not at all, matching `git status --porcelain` counts on desktop.
- libgit.rs commit_all reopens the repository after after_stage, because after_stage (vault untrack) may have changed the index on disk and a stale in-memory index would commit the wrong tree.
- libgit.rs callbacks offer the stored token only once, because libgit2 calls the credentials callback again when the remote refuses, and a second ask means authentication failed.
- libgit.rs proxy() enables ProxyOptions::auto, because libgit2 uses no proxy unless asked while the git program uses the environment's proxy.
- libgit.rs push_branch watches push_update_reference, because libgit2 does not return an error for a refused update; it only shows in that callback.
- libgit.rs merge_error maps libgit2's Conflict code and Checkout class errors to UNCOMMITTED, because libgit2 reports a merge or checkout that would overwrite uncommitted work as a conflict.
- libgit.rs pull fetches then merges the upstream, moving the branch reference by hand on a fast-forward, and with no_commit stops a real merge before its commit, as `git pull --no-commit` does.
- libgit.rs finish_merge prettifies MERGE_MSG with `#` as the comment character, because libgit2 lists conflicts there as `#` lines that `git commit` would drop.
- libgit.rs abort_merge emulates `git merge --abort`, which libgit2 lacks: it resets the index to HEAD and checks out only the paths the merge staged or left in conflict, so the user's edits to other files survive. A hard reset would drop what they wrote while the conflicts waited.
- libgit.rs abort_merge checks out with remove_untracked, because files the merge added become untracked after the mixed reset and must be removed to restore the pre-merge state.
- libgit.rs add (and git.rs add with --literal-pathspecs) stages exactly the given files with pathspec matching disabled, because a `[` in a page name must not be read as a glob.
- libgit.rs clone of an empty remote removes the tracking config libgit2 writes for its fallback branch and points HEAD at main, because an empty remote names no branch and libgit2 would fall back to init.defaultBranch or master.
- libgit.rs author reads user.name and user.email from the repository's own local config, not the device's global config, so the author shown is the one set for this workspace.

## `src-tauri/src/pages/versions.rs`

- Page history reads the repository through libgit2 on every platform, not through `git log` on desktop. The walk has to open encrypted blobs and compare texts at each commit, which `git log --follow` cannot do, and with two paths the phone and the desktop would disagree on which versions exist.
- The walk follows every parent of a merge, not only the first. When a conflict was resolved by keeping one side, the text of the other side is only on its own branch, and that is a text someone looks for.
- A commit counts as a version when its text differs from the text in each of its parents, after links are rewritten to the page's current place. So a move alone, which only changes relative links, adds no version, and neither does a merge that took one side as it was.
- A renamed page is looked for only among the files its commit removed: first the same path (a change of case, or Make private and Make public, which swap the page for its encrypted file), then the one page with the same created time in `.aether/created.tsv`, then the most similar text, if at least half of it is shared. Git's own rename detection cannot compare encrypted files, and a rename here also changes the first line. A page is never matched to one that still exists.
- Known limit: when a page is renamed and a new page takes its old name within one commit, the new page gets the old history. Telling them apart would need an id inside each page.
- Known limit: when a private page is renamed and more than about half of its text is replaced within one commit, its older versions are not found. Created times of private pages never reach git, so only the text is left to compare. Keeping the encrypted file's id across a rename would fix it, but `vault::sync_plaintext` on the other devices would then keep the page under its old name too.
- A link whose target is at neither place is left as written. Rewriting it would break the links between two pages that moved together, which work as they are, and would list a move as a new version.

## `src-tauri/src/git/sync.rs`

- git/sync.rs is the single place for git work on a workspace with private pages, used by both app commands and agent requests; each step keeps the vault and pins in step with git so no caller has to.

## `src-tauri/src/merge.rs`

- `merge::duplicates` reports a conflict when two encrypted file blobs decrypt to the same plaintext path, such as one new private page made on each device: git merges them cleanly because the blob ids differ. The blob already in HEAD is treated as ours, and resolving keeps ours and removes theirs.

## `src-tauri/src/state.rs`

- `AppState::git_lock` is held by all git work, including requests the `aether` CLI hands to the app through the mailbox, so the app's and the agent's git operations never interleave. The page commands that write (`create_page`, `save_page`, `move_page`, `duplicate_page`, `delete_page`) take it too, because their vault follow-ups (`follow_moves`, `prune_marks`, `page_saved`) load and save `.git/aether-vault.json` and the exclude block. A rename saved while `before_commit` was encrypting got its new mark overwritten by the commit's older copy, and the renamed private page was staged. A save now waits for a running fetch or sync. Because the `aether` CLI is a separate process, `with_git` and `run_agent_request` also take an OS file lock on `.git/aether-lock` (`vault::lock_state`). The CLI's `create`, `append`, `edit`, and `move` take it before they load the private set, so a CLI rename waits for an app commit. The lock is released when the holder exits, even after a crash. A wait gives up after a minute with a sentence rather than hanging an agent. The CLI never holds it while it waits for the app to answer a commit or sync request.

## `src-tauri/src/tests.rs`

- Cloning a workspace (git_clone_workspace in src-tauri/src/commands/git.rs) always goes through libgit2 via libgit::clone, on every platform, not the git program. Clone tests therefore run with a libgit2 workspace.

## `src-tauri/src/vault.rs`

- vault::load treats a missing state file as empty, and also any read error when `.git` is not a directory, because in a git worktree or submodule `.git` is a pointer file and there is no device-local vault state.
- vault::before_commit drops cache entries for files no longer private without staging them, because the commit's own `git add -A` stages their public copies.
- vault::stash moves private plaintext into `.git/aether-stash` before `git pull`, because git refuses to overwrite an untracked file with one that another device made public, which would make the pull fail.
- vault::unstash moves a stashed private file back only if nothing is at its path; a file saved there while the pull ran is newer, so the stashed copy is dropped.
- vault::sync_plaintext keeps a private file edited here since the last commit, since the next commit encrypts it over the incoming blob. When the blob changed too, as after a pull from the terminal, a markdown page gets conflict markers holding both versions.
- vault::commit_merge commits a merge in progress with private files untracked and their blobs updated, since a resolution or the other clone may have staged them. git::sync::pull calls it after sync_plaintext, while git::sync::finish_merge calls it before sync_plaintext because the resolutions are already on disk and in their blobs.
- vault::commit_merge computes the private set from the resolved pages, so a file the resolution made public is no longer excluded and can be staged in the merge commit.
- vault::commit_merge saves the vault state right after update_blobs and before staging, so a retry after a failure reuses the new blob ids and still finds the files that are no longer private.
- vault::commit_merge stages each file that is no longer private as its public copy, together with `.aether/vault`, so the merge commit replaces the file's blob with the plain file.
- vault::generate_key writes `.aether/vault/.gitattributes` with `*.enc binary`, so git never tries to merge encrypted blobs as text, which would corrupt them.

## `src/components/git/MergeEditor.tsx`

- In src/components/git/MergeEditor.tsx, `pickText` inserts a newline between ours and theirs when keeping both, because the last line of a file can lack its newline and the two sides would otherwise merge into one line.
- In src/components/git/MergeEditor.tsx, the action runner only resets `busy` on failure, because a successful finish or cancel ends the merge and unmounts the editor.

## `src/components/layout/Footer.tsx`

- The Footer and the Git section of GeneralSettingsSection hide the changed-files status while `lastError` is set, because the status may be stale after a failed git action and would contradict the error shown beside it.

## `src/components/mobile/useMobileSync.ts`

- On the phone, `useMobileSync` syncs 5 s after edits stop (`EDIT_SYNC_DELAY_MS`), long enough to span a pause between sentences so a burst of typing makes one commit, not one per word.
- `useMobileSync` checks for unresolved conflicts before each sync and stops there, because a merge left unfinished, perhaps when the app last closed, would be run over by a new pull.
- `useMobileSync` pushes with upstream when the status has no upstream, because a clone of an empty remote has no upstream until its first push.
- `useMobileSync` runs one sync at a time; triggers during a sync set a flag for a single rerun after it, which sends what changed during the first.
- `useMobileSync`'s loop stops on conflicts, because nothing should sync until the merge is finished or canceled.
- After a file change, `useMobileSync` syncs only if GitContext's status (read 1 s after the change) shows waiting changes and the last sync did not fail. Pulled changes are already committed and leave nothing waiting; after a failure only coming back or Sync now retries, because a failed sync moves private pages out and back, which would otherwise retrigger a sync every few seconds.

## `src/components/settings/GeneralSettingsSection.tsx`

- The Footer and the Git section of GeneralSettingsSection hide the changed-files status while `lastError` is set, because the status may be stale after a failed git action and would contradict the error shown beside it.

## `src/context/GitContext.tsx`

- In src/context/GitContext.tsx, `SyncResult` reports a sync that stopped on conflicts as `ok: true` with `conflicts: true`, not as a failure. The conflicts are loaded into the merge editor, which finishes the sync, so callers must not show an error.
- In src/context/GitContext.tsx, `sync` stops at conflicts and loads them into the merge editor; it does not push. The merge editor's `finishMerge` commits the merge and pushes, completing the sync.
- In src/context/GitContext.tsx, `finishMerge` resolves conflicted files one at a time, awaiting each `resolveConflict`, because every call stages into the same git index and parallel calls would contend for the index lock.
- In src/context/GitContext.tsx, `finishMerge` returns the error and keeps `conflicts` when the outcome is `failed` with `pulled` false, because nothing was merged yet and the merge editor must stay open. Only once the merge landed does it clear conflicts and report a push failure as a toast.
- In src/context/GitContext.tsx, `GitProvider` treats a failed `isGitAvailable` call the same as git being absent, so git UI stays hidden instead of surfacing an error at startup.
- In src/context/GitContext.tsx, `GitProvider` loads conflicts whenever a repo workspace opens, not only after a sync, because the repo can already be mid-merge from a previous session and the merge editor must reappear.
- In src/context/GitContext.tsx, `GitProvider` runs `gitFetch` on its own 60 second poll, apart from status refreshes, which stay local, fast, and work offline. Each poll schedules the next with `setTimeout` instead of `setInterval`, so a slow fetch never overlaps another.
- In src/context/GitContext.tsx, the background fetch poll swallows `gitFetch` errors because being offline is normal; the next poll tries again and the user sees errors only from actions they trigger.
- In src/context/GitContext.tsx, `GitProvider` listens for `git-state-changed`, which the backend emits after answering an agent CLI commit or sync request from the mailbox, and refreshes status and conflicts so a CLI sync stopped on conflicts opens the merge editor.

## `src/services/git.ts`

- In src/services/git.ts, a `SyncOutcome` of kind `failed` with `pulled` true means the pull or merge already landed and only the push failed. src/context/GitContext.tsx relies on this to close the merge editor and report a push failure instead of keeping the merge open.
- In src/services/git.ts, `ConflictFile.pickOnly` is true for binary files and files deleted on one side; the user can only keep one side for those, and `chunks` is empty because there is no text to merge.

## `tests/e2e/fake-merge.ts`

- GitStatus.aheadCount and behindCount are -1 when the branch has no upstream, as libgit::status and git::GitStatus report, so callers distinguish no upstream from zero commits. The fake git_get_status in tests/e2e/fake-merge.ts copies this.

## `tests/e2e/mobile/sync.spec.ts`

- useMobileSync in src/components/mobile/useMobileSync.ts does not retry a failed sync from the file-change timer: a failed sync moves private pages out and back, which the watcher reports as edits and would retry the sync every few seconds. Coming back to the app or Sync now retries.
