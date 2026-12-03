//! Git work on a workspace with private pages, for the app's commands and
//! the agent CLI's requests alike: commit, pull, finishing or canceling a
//! merge, and a whole sync. Each step keeps the vault and the pins in step
//! with git, so no caller has to remember to.

use super::{GitResult, GitStatus};
use crate::{git, merge, settings, vault};
use serde::Serialize;
use std::path::Path;
use vault::KeyStore;

pub const MERGING: &str = "A sync is stopped on conflicts. Finish or cancel it, then commit.";

/// How a sync, or the merge that finishes one, ended.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SyncOutcome {
    /// `pulled`: the other side's changes landed here. `pushed`: local
    /// commits went to the upstream.
    Synced { pulled: bool, pushed: bool },
    /// The pull stopped on conflicts, and a merge is in progress.
    Conflicts,
    /// `pulled`: the pull or merge landed, and only the push failed.
    Failed { pulled: bool, error: String },
}

/// git's status, with the private changes git cannot see counted as changes.
pub fn status(root: &Path, ignored: &[String]) -> GitStatus {
    let mut status = git::get_status(root);
    if status.is_repo {
        status.changed_count += vault::pending_count(root, ignored);
    }
    status
}

pub const UNSYNCED: &str =
    "This workspace has changes your repository does not have yet. Sync, then remove it.";

/// Refuses unless deleting the workspace loses nothing the remote lacks.
pub fn check_removable(root: &Path, ignored: &[String]) -> Result<(), String> {
    let status = status(root, ignored);
    let pushed = (status.has_upstream && status.ahead_count == 0) || !git::has_commits(root);
    if status.is_repo && status.changed_count == 0 && pushed {
        Ok(())
    } else {
        Err(UNSYNCED.to_string())
    }
}

/// Commits every change, private pages encrypted and their pins and ranks
/// out of the settings file, whatever changed the marks since the last commit.
pub fn commit(root: &Path, ignored: &[String], store: &dyn KeyStore, message: &str) -> GitResult {
    if git::merge_in_progress(root) {
        return GitResult::err(MERGING);
    }
    if let Err(error) = settings::resplit_private(root) {
        return GitResult::err(error);
    }
    vault::commit(root, ignored, store, message)
}

/// `git pull` that keeps private pages working: it refuses while private
/// changes are uncommitted, and decrypts what the pull brought. A merge that
/// gave two blobs the same path stops before its commit, as a conflict.
/// Returns whether anything came in.
pub fn pull(root: &Path, ignored: &[String], store: &dyn KeyStore) -> Result<bool, String> {
    let Some(key) = vault::key_for(root, store)? else {
        return git::pull(root, false, store);
    };
    if vault::pending_count(root, ignored) > 0 {
        return Err(git::UNCOMMITTED.to_string());
    }
    let stashed = || {
        vault::stash(root)?;
        let pulled = git::pull(root, true, store);
        let merging = pulled.is_ok() && git::merge_in_progress(root);
        let duplicates = merging && merge::has_duplicates(root, &key)?;
        // Before the merge commit, so it sees the plaintext and marks the pull brought.
        vault::sync_plaintext(root, ignored, &key)?;
        Ok::<_, String>((pulled, merging, duplicates))
    };
    // Else the private pages would wait in the stash, gone from the workspace.
    let (pulled, merging, duplicates) =
        stashed().map_err(|error| match vault::unstash_all(root) {
            Ok(()) => error,
            Err(e) => format!(
                "{}. Private pages could not be moved back from .git/aether-stash: {}. Move everything in .git/aether-stash back into the workspace folder, keeping its folders.",
                error.trim_end_matches('.'),
                e.trim_end_matches('.')
            ),
        })?;
    if duplicates {
        return Err(git::CONFLICTS.to_string());
    }
    if merging {
        vault::commit_merge(root, ignored, Some(&key))?;
    }
    pulled
}

/// Commits the merge that the merge editor or an agent resolved. Unlike
/// `pull`, the plaintext is brought up to date after the commit: the
/// resolutions are on disk and in their blobs already.
pub fn finish_merge(root: &Path, ignored: &[String], store: &dyn KeyStore) -> Result<(), String> {
    let key = vault::key_for(root, store)?;
    if merge::has_conflicts(root, key.as_ref())? {
        return Err("Resolve every conflict, then finish the sync.".to_string());
    }
    vault::commit_merge(root, ignored, key.as_ref())?;
    match key {
        Some(key) => vault::sync_plaintext(root, ignored, &key),
        None => Ok(()),
    }
}

/// `git merge --abort`, then the private plaintext from before the pull.
pub fn abort(root: &Path, ignored: &[String], store: &dyn KeyStore) -> Result<GitResult, String> {
    let result = git::abort_merge(root);
    vault::decrypt(root, ignored, store)?;
    Ok(result)
}

/// Pulls, then pushes when the branch is ahead. Stops on conflicts.
pub fn sync(root: &Path, ignored: &[String], store: &dyn KeyStore) -> SyncOutcome {
    match pull(root, ignored, store) {
        Ok(pulled) => push_if_ahead(root, store, pulled),
        Err(_) if git::merge_in_progress(root) => SyncOutcome::Conflicts,
        Err(error) => SyncOutcome::Failed {
            pulled: false,
            error,
        },
    }
}

/// Finishes the merge a sync stopped on, then pushes when the branch is ahead.
pub fn finish(root: &Path, ignored: &[String], store: &dyn KeyStore) -> SyncOutcome {
    match finish_merge(root, ignored, store) {
        Ok(()) => push_if_ahead(root, store, true),
        Err(error) => SyncOutcome::Failed {
            pulled: false,
            error,
        },
    }
}

fn push_if_ahead(root: &Path, store: &dyn KeyStore, pulled: bool) -> SyncOutcome {
    match git::push_if_ahead(root, store) {
        None => SyncOutcome::Synced {
            pulled,
            pushed: false,
        },
        Some(Ok(())) => SyncOutcome::Synced {
            pulled,
            pushed: true,
        },
        Some(Err(error)) => SyncOutcome::Failed { pulled, error },
    }
}
