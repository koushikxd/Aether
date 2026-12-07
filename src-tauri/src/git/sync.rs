use super::{GitResult, GitStatus};
use crate::key_store::KeyStore;
use crate::{git, merge, settings, vault};
use serde::Serialize;
use std::path::Path;

pub const MERGING: &str = "A sync is stopped on conflicts. Finish or cancel it, then commit.";

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum SyncOutcome {
    Synced { pulled: bool, pushed: bool },
    Conflicts,
    Failed { pulled: bool, error: String },
}

pub fn status(root: &Path, ignored: &[String]) -> Result<GitStatus, String> {
    let mut status = git::get_status(root);
    if status.is_repo {
        status.changed_count += vault::pending_count(root, ignored)?;
    }
    Ok(status)
}

pub const UNSYNCED: &str =
    "This workspace has changes your repository does not have yet. Sync, then remove it.";

pub fn check_removable(root: &Path, ignored: &[String]) -> Result<(), String> {
    let status = git::get_status(root);
    if !status.is_repo {
        return Err(UNSYNCED.to_string());
    }
    let committed = git::changed_count(root).map_err(|e| {
        format!("Could not read this workspace's changes, so it stays: {e}. Open the folder in a git tool to repair it.")
    })?;
    let changed = committed + vault::pending_count(root, ignored)?;
    let pushed = (status.has_upstream && status.ahead_count == 0) || !git::has_commits(root);
    if changed == 0 && pushed {
        Ok(())
    } else {
        Err(UNSYNCED.to_string())
    }
}

pub fn commit(root: &Path, ignored: &[String], store: &dyn KeyStore, message: &str) -> GitResult {
    if git::merge_in_progress(root) {
        return GitResult::err(MERGING);
    }
    if let Err(error) = settings::resplit_private(root) {
        return GitResult::err(error);
    }
    vault::commit(root, ignored, store, message)
}

pub fn pull(root: &Path, ignored: &[String], store: &dyn KeyStore) -> Result<bool, String> {
    crate::created::ensure_union_merge(root)?;
    let Some(key) = vault::key_for(root, store)? else {
        return git::pull(root, false, store);
    };
    if vault::pending_count(root, ignored)? > 0 {
        return Err(git::UNCOMMITTED.to_string());
    }
    let stashed = || {
        vault::stash(root)?;
        let pulled = git::pull(root, true, store);
        let merging = pulled.is_ok() && git::merge_in_progress(root);
        let duplicates = merging && merge::has_duplicates(root, &key)?;
        vault::sync_plaintext(root, ignored, &key)?;
        Ok::<_, String>((pulled, merging, duplicates))
    };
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

pub fn abort(root: &Path, ignored: &[String], store: &dyn KeyStore) -> Result<GitResult, String> {
    let result = git::abort_merge(root);
    vault::decrypt(root, ignored, store)?;
    Ok(result)
}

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
