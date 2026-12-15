# Git sync

Optional git sync moves a workspace between devices. Aether commits, pulls with a merge, pushes, and resolves conflicts in its own merge editor. Private pages ride along encrypted: see [private-pages.md](private-pages.md).

## Behavior

- Settings, Version Control: Aether can run `git init`, add or change the `origin` remote, and push with upstream.
- The footer shows the branch, uncommitted changes, and a sync button. The command menu has "Git: Quick commit" and "Git: Sync (pull and push)".
- Commit stages everything and commits. It is refused while a sync is stopped on conflicts: finish it in the merge editor, or cancel it.
- Sync pulls, then pushes when the local branch is ahead. A toast says what happened: "Synced: pulled and pushed", "Pulled latest changes", "Pushed to remote", or "Already up to date". When the pull landed but the push failed: "Changes pulled, but not pushed. <error>".
- With a remote set, Aether fetches every 60 seconds to show incoming changes.
- Every commit that changed a page is a version in that page's history, in the page menu. Commits that arrive with a pull count too. See [project-spec.md](project-spec.md).

### On a phone

The phone layout has no footer. Home's header shows the sync state instead, under the title, with a Sync now button: "Syncing...", "Sync failed" (tap for the reason and Try again), "Changes waiting", "Synced <time>", or "Not synced yet". While a merge is unfinished, "Resolve conflicts" replaces both. A page's app bar shows only "Sync failed" and "Resolve conflicts". With no remote, the header shows neither.

- A sync commits first ("Sync from Aether"), then pulls and pushes. A clone of an empty remote has no upstream, so its first sync commits and pushes with upstream instead.
- On Android, a sync runs when the app opens, when it comes back to the foreground, 5 seconds after the last file change unless the last sync failed, and when it goes to the background with changes waiting. A failed sync moves private pages out of the workspace and back, which the watcher reports, so retrying on file changes would loop. There are no background jobs.
- One sync runs at a time. A trigger during one queues a single run after it, which sends what changed meanwhile.
- No sync runs while a merge is unfinished. Conflicts do not open the merge editor on their own: the header's "Resolve conflicts" opens it full screen, a page and a conflict at a time, and Back hides it with the picks kept.

### Merge editor

When a pull conflicts, a "Resolve conflicts" dialog lists the conflicting pages, public and private.

- For each conflict, keep "This device", "Other device", or "Both", and edit the result by hand.
- Binary files and files deleted on one side can only keep one side.
- Finishing commits the merge and pushes, then shows "Merged and pushed", "Merged", or "Merged, but not pushed. <error>". "Cancel sync" aborts the merge and restores the state before the pull.
- If the workspace opens in the middle of a merge, the dialog opens again.
- A sync from the CLI that stops on conflicts opens the dialog in the running app.

## Implementation

| File                                     | Role                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------- |
| `src-tauri/src/git.rs`                   | git CLI wrappers: one runner, status, `commit_all`, pull, push, remotes, merge helpers |
| `src-tauri/src/git/libgit.rs`            | the same work through libgit2 on Android; clone, access token, commit author           |
| `src-tauri/src/git/sync.rs`              | commit, pull, finish and abort a merge, and the whole sync, for the app and the CLI    |
| `src-tauri/src/git/conflict_markers.rs`  | git's conflict markers: writing them and finding them                                  |
| `src-tauri/src/commands/git.rs`          | the `git_*` commands and the agent request handler                                     |
| `src-tauri/src/vault.rs`                 | encryption, the private set, and the vault steps `git::sync` calls                     |
| `src-tauri/src/merge.rs`                 | Conflicts of an unfinished merge, public and private                                   |
| `src/context/GitContext.tsx`             | Status, commit, sync, the conflicts the merge editor shows                             |
| `src/components/git/MergeEditor.tsx`     | The merge editor, mounted by App while there are conflicts; `mobile` for the phone     |
| `src/components/mobile/useMobileSync.ts` | The phone's sync: commit, pull, push; its triggers and the one-at-a-time queue         |
| `src/components/mobile/SyncStatus.tsx`   | The sync state in the phone header, and Sync now                                       |

Every `git_*` command runs through `with_git`, which holds `AppState.git_lock`. With no workspace open, each one that needs it rejects with the error "Open a workspace first." Agent requests from the CLI take the same lock, so the app and the CLI never run git in one workspace at once. The page commands that write pages hold it as well, so a save or rename never changes the private marks mid-commit. `GitContext` refreshes status 1000 ms after a `file-change` event, and on `git-state-changed` (after an agent request) it refreshes status and conflicts.

### Android: libgit2

Android has no `git` program, so each function in `git.rs` that runs git starts with `if libgit(root) { return libgit::...; }`. `libgit` is `cfg!(target_os = "android")`, so desktop builds still compile and lint the libgit2 code. Where libgit2 differs from the CLI:

- No hooks run. `vault::commit` and `vault::commit_merge` refuse in Rust when a file of the private set is in the index after untracking: "Private pages are staged to be committed without encryption. Enter this workspace's key, then commit again." The check runs on desktop too.
- New repositories and empty clones start on `main` by name, whatever `init.defaultBranch` says.
- A fast-forward pull checks out the upstream tree and moves the branch by hand. A pull with no upstream fails with "This branch has no upstream on the remote yet. Push it first, then sync again."
- `git merge --abort` puts back only the files the merge staged or left in conflict, plus `cleanup_state`; other edits stay, as with git.
- Conflict chunks come from libgit2's in-memory merge-file, byte for byte what `git merge-file -p` writes, with no temp files.
- HTTPS remotes authenticate as `x-access-token` with the token stored in the key store under `git-token`. A refused push shows only in libgit2's push callback, and becomes "The remote refused the push (...). Sync again to pull its changes first."
- At startup, `load_android_cas` hands the system CA certificates to libgit2's OpenSSL.

Commands for a device with no folder to pick:

- `git_clone_workspace(url, token, authorName, authorEmail)` clones an `https://` remote into `<app data>/workspace`, writes the author to that repository's `.git/config`, stores the token, and returns the path for `set_workspace`. It refuses a folder that is not empty. After cloning an empty remote, the first push needs `git_push_with_upstream`.
- `git_has_token`, `git_set_token`, `git_remove_token`; `git_get_author` (`{ name, email }` or null, from the repository's own config) and `git_set_author`.
- `remove_workspace` deletes the cloned workspace, its archive included, and the token. `git::sync::check_removable` refuses while changes, private ones included, are uncommitted, or commits are not on the upstream: "This workspace has changes your repository does not have yet. Sync, then remove it." It also refuses, with the vault's sentence, when `.git/aether-vault.json` cannot be read, since then nobody can tell whether private edits are uncommitted, and when git cannot read the workspace's changes.

`git_get_status` is `git::sync::status`: git's status with `vault::pending_count` added to `changedCount`. `git_is_enabled` says whether git is on for the open workspace: the `gitEnabled` setting, and when unset, whether the workspace is a git repository (`Settings::git_is_enabled`). The agent request handler uses the same rule.

### Commit (`git_commit` calls `git::sync::commit`)

1. Refused while a merge is in progress: "A sync is stopped on conflicts. Finish or cancel it, then commit." (the CLI gets the same refusal, worded with `aether sync --continue` and `--abort`). Then `settings::resplit_private` moves pins and sidebar ranks of pages that are private now out of `.aether/settings.json`, whatever changed the marks since the last commit.
2. `vault::before_commit` refuses if a public page links to a private page, encrypts changed private files into blobs, deletes blobs of files no longer private, writes root blobs for new marks, rewrites the exclude block, and returns the private file set.
3. `git::commit_all` runs `git add -A`, then `vault::untrack` removes the private files from the index and `vault::refuse_staged` refuses if any file of the private set is still there (staged by hand on a device without the key), then `git commit -m`.

### Pull and sync (`git_sync` calls `git::sync::sync`)

The pull is `git::sync::pull`:

1. Without a key, a plain `git pull`.
2. With a key: refuse while `pending_count > 0`, move private plaintext into `.git/aether-stash/`, then `git pull --no-commit` (merge, not rebase).
3. `sync_plaintext` decrypts changed blobs back to their paths and marks, restores stashed files, and removes files whose blobs are gone. A local edit is kept. If both sides changed a page, it gets both versions between conflict markers.
4. If a merge is in progress: when two blobs decrypt to the same path, return a conflict. Otherwise `commit_merge` updates blobs, stages `.aether/vault` and files made public, untracks private files, and commits with `git commit --no-edit`.

If the stash, `merge::has_duplicates`, or `sync_plaintext` fails (for instance on a damaged blob), `vault::unstash_all` moves every stashed file back and removes `.git/aether-stash/`, so the private pages never vanish from the workspace. The pull returns the step's error.

`git::sync::sync` pulls, then runs `git::push_if_ahead`, which pushes only when the branch has an upstream and is ahead of it. It returns a `SyncOutcome`: `{ kind: "synced", pulled, pushed }`, `{ kind: "conflicts" }` when the pull stopped on conflicts and a merge is in progress, or `{ kind: "failed", pulled, error }` (`pulled` true when only the push failed). The app's `git_sync` command and the CLI's `sync` both run it; the app opens the merge editor on conflicts, the CLI lists the public ones or hands off.

### Merge editor

When a sync returns `conflicts`, `GitContext` calls `git_conflicts` and shows the editor if the list is not empty. Conflicts come from unmerged index paths. A private blob conflict is decrypted from index stages 1 to 3. Chunks come from `git merge-file` run in a temp dir inside `.git`, so private text never leaves the workspace. Each file is saved with `git_resolve_conflict` (re-encrypted when private). Then `git_finish_merge` calls `git::sync::finish`: `git::sync::finish_merge` refuses while a conflict is left, commits the merge (`vault::commit_merge`) and decrypts after, the opposite order to a pull, which decrypts and then commits. Then it pushes when ahead, and returns a `SyncOutcome` like a sync. The CLI's `sync --continue` runs the same function. `git_abort_merge` runs `git::sync::abort`: `git merge --abort`, then decrypts again.

## Tests

`src-tauri/src/vault_tests.rs` covers commit, pull, and merge across real clones. It runs twice: as `vault_tests` with the `git` program, and as `vault_tests_libgit` with libgit2 (`TestWorkspace::with_libgit` picks libgit2 for that root). Clone tests in `tests.rs` run on libgit2 against local bare remotes. `tests/e2e/merge-editor.spec.ts` drives the editor against `tests/e2e/fake-merge.ts` (`window.aetherFakeConflicts`). `fake-merge.ts` answers `git_sync` with `conflicts` and `git_finish_merge` with `synced`; with no conflicting files it pulls cleanly, and it counts changes since the last `git_commit` and handles the first push of an empty remote. `tests/e2e/mobile/sync.spec.ts` covers the phone's triggers, header, and merge editor.
