//! The git work through libgit2, for Android, which has no `git` program.
//! Each function does what the `git` command of its namesake in `git.rs`
//! does, so `git.rs` can pick either. libgit2 runs no hooks, reads no
//! `init.defaultBranch`, and moves no branch on a fast-forward by itself, so
//! all three are done here by hand.

use super::{GitStatus, CONFLICTS, NO_REMOTE, REMOTE_EXISTS, UNCOMMITTED};
use crate::vault::KeyStore;
use git2::build::{CheckoutBuilder, RepoBuilder};
use git2::{
    ConfigLevel, Cred, ErrorClass, ErrorCode, FetchOptions, IndexAddOption, MergeFileInput,
    MergeFileOptions, Oid, ProxyOptions, PushOptions, RemoteCallbacks, Repository,
    RepositoryInitOptions, ResetType, StatusOptions,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::Path;

/// The key store id of the access token for HTTPS remotes.
pub const TOKEN_ID: &str = "git-token";

/// The branch a new repository starts on. Named here because a phone has no
/// git config to name it.
const BRANCH: &str = "main";

const NO_TOKEN: &str = "This remote needs an access token. Add one in Settings, then sync again.";
const AUTH_FAILED: &str = "Authentication failed. Check your access token.";

fn err(e: git2::Error) -> String {
    e.message().to_string()
}

fn open(root: &Path) -> Result<Repository, String> {
    Repository::open(root).map_err(err)
}

pub fn init(root: &Path) -> Result<(), String> {
    let mut opts = RepositoryInitOptions::new();
    opts.initial_head(BRANCH);
    Repository::init_opts(root, &opts).map(drop).map_err(err)
}

fn current_branch(repo: &Repository) -> Option<String> {
    let head = repo.find_reference("HEAD").ok()?;
    let target = head.symbolic_target().ok()??;
    target.strip_prefix("refs/heads/").map(str::to_string)
}

/// The commit `branch`'s upstream points to, when both exist.
fn upstream(repo: &Repository, branch: &str) -> Option<Oid> {
    let name = repo
        .branch_upstream_name(&format!("refs/heads/{branch}"))
        .ok()?;
    repo.refname_to_id(name.as_str().ok()?).ok()
}

pub fn status(root: &Path) -> GitStatus {
    let mut status = GitStatus {
        is_repo: true,
        ahead_count: -1,
        behind_count: -1,
        ..Default::default()
    };
    let Ok(repo) = open(root) else {
        return status;
    };
    status.current_branch = current_branch(&repo);
    status.has_remote = repo.remotes().is_ok_and(|remotes| !remotes.is_empty());
    if status.has_remote {
        status.remote_url = repo
            .find_remote("origin")
            .ok()
            .and_then(|r| r.url().ok().map(str::to_string));
    }
    // `git status --porcelain`: untracked folders count once, ignored files not at all.
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .include_ignored(false)
        .recurse_untracked_dirs(false)
        .renames_head_to_index(true);
    if let Ok(statuses) = repo.statuses(Some(&mut opts)) {
        status.changed_count = statuses.len();
    }
    let counts = status.current_branch.as_deref().and_then(|branch| {
        let local = repo.refname_to_id("HEAD").ok()?;
        repo.graph_ahead_behind(local, upstream(&repo, branch)?)
            .ok()
    });
    if let (true, Some((ahead, behind))) = (status.has_remote, counts) {
        status.has_upstream = true;
        status.ahead_count = ahead.try_into().unwrap_or(i32::MAX);
        status.behind_count = behind.try_into().unwrap_or(i32::MAX);
    }
    status
}

/// `git add -A`, then `after_stage`, then `git commit -m message`.
pub fn commit_all(
    root: &Path,
    message: &str,
    after_stage: impl FnOnce() -> Result<(), String>,
) -> Result<String, String> {
    let stage = || {
        let repo = open(root)?;
        let mut index = repo.index().map_err(err)?;
        index
            .add_all(["*"], IndexAddOption::DEFAULT, None)
            .and_then(|()| index.update_all(["*"], None))
            .and_then(|()| index.write())
            .map_err(err)
    };
    stage()
        .map_err(|e| format!("Could not stage the changes: {e}"))
        .and_then(|()| after_stage())?;
    // Opened again: `after_stage` may have changed the index on disk.
    let repo = open(root)?;
    let tree_id = repo.index().and_then(|mut i| i.write_tree()).map_err(err)?;
    let parent = repo.head().and_then(|h| h.peel_to_commit()).ok();
    let unchanged = match &parent {
        Some(parent) => parent.tree_id() == tree_id,
        None => repo.find_tree(tree_id).map_err(err)?.is_empty(),
    };
    if unchanged {
        return Ok("Nothing to commit".to_string());
    }
    let tree = repo.find_tree(tree_id).map_err(err)?;
    let sig = signature(&repo)?;
    let parents: Vec<_> = parent.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parents)
        .map_err(err)?;
    Ok("Changes committed".to_string())
}

fn signature(repo: &Repository) -> Result<git2::Signature<'static>, String> {
    repo.signature()
        .map_err(|_| "Set your name and email for commits in Settings first.".to_string())
}

/// Offers the token from `token` when the remote asks, once: a second ask
/// means the remote refused it.
fn callbacks<'a>(token: impl Fn() -> Result<Option<String>, String> + 'a) -> RemoteCallbacks<'a> {
    let mut asked = false;
    let mut callbacks = RemoteCallbacks::new();
    callbacks.credentials(move |_, _, _| {
        if std::mem::replace(&mut asked, true) {
            return Err(git2::Error::from_str(AUTH_FAILED));
        }
        match token() {
            Ok(Some(token)) => Cred::userpass_plaintext("x-access-token", &token),
            Ok(None) => Err(git2::Error::from_str(NO_TOKEN)),
            Err(e) => Err(git2::Error::from_str(&e)),
        }
    });
    callbacks
}

fn stored_token(store: &dyn KeyStore) -> impl Fn() -> Result<Option<String>, String> + '_ {
    move || store.get(TOKEN_ID)
}

/// The proxy from the environment, as the `git` program uses it; libgit2
/// uses none unless asked.
fn proxy() -> ProxyOptions<'static> {
    let mut proxy = ProxyOptions::new();
    proxy.auto();
    proxy
}

fn remote_error(e: git2::Error) -> String {
    let message = e.message();
    if e.code() == ErrorCode::Auth {
        AUTH_FAILED.to_string()
    } else if message.contains("failed to resolve address") || message.contains("failed to connect")
    {
        "Could not connect to remote. Check your internet connection.".to_string()
    } else if message.contains("status code: 404") {
        "Remote repository not found. Check the URL.".to_string()
    } else {
        message.to_string()
    }
}

fn fetch_origin(repo: &Repository, store: &dyn KeyStore) -> Result<(), String> {
    let mut remote = repo.find_remote("origin").map_err(err)?;
    let mut opts = FetchOptions::new();
    opts.remote_callbacks(callbacks(stored_token(store)))
        .proxy_options(proxy());
    remote
        .fetch(&[] as &[&str], Some(&mut opts), None)
        .map_err(remote_error)
}

pub fn fetch(root: &Path, store: &dyn KeyStore) -> Result<(), String> {
    fetch_origin(&open(root)?, store)
}

/// Pushes `branch` to the same name on origin. A refused update is no error
/// to libgit2: it only shows in `push_update_reference`.
fn push_branch(repo: &Repository, branch: &str, store: &dyn KeyStore) -> Result<(), String> {
    let mut remote = repo.find_remote("origin").map_err(err)?;
    let mut refused = None;
    let mut callbacks = callbacks(stored_token(store));
    callbacks.push_update_reference(|_, status| {
        refused = status.map(str::to_string);
        Ok(())
    });
    let mut opts = PushOptions::new();
    opts.remote_callbacks(callbacks).proxy_options(proxy());
    let spec = format!("refs/heads/{branch}:refs/heads/{branch}");
    remote
        .push(&[spec], Some(&mut opts))
        .map_err(remote_error)?;
    drop(opts);
    match refused {
        Some(reason) => Err(format!(
            "The remote refused the push ({reason}). Sync again to pull its changes first."
        )),
        None => Ok(()),
    }
}

pub fn push(root: &Path, store: &dyn KeyStore) -> Result<(), String> {
    let repo = open(root)?;
    let branch = current_branch(&repo)
        .ok_or("You are not on a branch. Check out a branch, then sync again.")?;
    push_branch(&repo, &branch, store)
}

/// `git push -u origin branch`.
pub fn push_with_upstream(root: &Path, branch: &str, store: &dyn KeyStore) -> Result<(), String> {
    let repo = open(root)?;
    push_branch(&repo, branch, store)?;
    let mut config = repo.config().map_err(err)?;
    config
        .set_str(&format!("branch.{branch}.remote"), "origin")
        .and_then(|()| {
            config.set_str(
                &format!("branch.{branch}.merge"),
                &format!("refs/heads/{branch}"),
            )
        })
        .map_err(err)
}

/// A merge or checkout that would overwrite uncommitted work is a conflict
/// to libgit2.
fn merge_error(e: git2::Error) -> String {
    if e.code() == ErrorCode::Conflict || e.class() == ErrorClass::Checkout {
        UNCOMMITTED.to_string()
    } else {
        err(e)
    }
}

/// `git pull`: fetch, then merge the upstream. A fast-forward moves the
/// branch by hand. With `no_commit`, a real merge stops before its commit.
pub fn pull(root: &Path, no_commit: bool, store: &dyn KeyStore) -> Result<bool, String> {
    let repo = open(root)?;
    let branch = current_branch(&repo)
        .ok_or("You are not on a branch. Check out a branch, then sync again.")?;
    fetch_origin(&repo, store)?;
    let upstream = upstream(&repo, &branch)
        .ok_or("This branch has no upstream on the remote yet. Push it first, then sync again.")?;
    let theirs = repo.find_annotated_commit(upstream).map_err(err)?;
    let (analysis, _) = repo.merge_analysis(&[&theirs]).map_err(err)?;
    if analysis.is_up_to_date() {
        return Ok(false);
    }
    if analysis.is_fast_forward() || analysis.is_unborn() {
        let target = repo.find_object(upstream, None).map_err(err)?;
        repo.checkout_tree(&target, Some(CheckoutBuilder::new().safe()))
            .map_err(merge_error)?;
        repo.reference(
            &format!("refs/heads/{branch}"),
            upstream,
            true,
            "pull: fast-forward",
        )
        .map_err(err)?;
        return Ok(true);
    }
    repo.merge(&[&theirs], None, Some(CheckoutBuilder::new().safe()))
        .map_err(merge_error)?;
    if repo.index().map_err(err)?.has_conflicts() {
        return Err(CONFLICTS.to_string());
    }
    if !no_commit {
        finish_merge(root)?;
    }
    Ok(true)
}

pub fn merge_in_progress(root: &Path) -> bool {
    open(root).is_ok_and(|repo| repo.refname_to_id("MERGE_HEAD").is_ok())
}

/// `git commit --no-edit` of the merge in progress.
pub fn finish_merge(root: &Path) -> Result<(), String> {
    let repo = open(root)?;
    let mut index = repo.index().map_err(err)?;
    if index.has_conflicts() {
        return Err("Committing is not possible because you have unmerged files.".to_string());
    }
    let tree = index
        .write_tree()
        .and_then(|id| repo.find_tree(id))
        .map_err(err)?;
    let ours = repo.head().and_then(|h| h.peel_to_commit()).map_err(err)?;
    let theirs = repo
        .refname_to_id("MERGE_HEAD")
        .and_then(|id| repo.find_commit(id))
        .map_err(err)?;
    // libgit2 lists the conflicts in MERGE_MSG as `#` lines, which `git commit` drops.
    let message = repo
        .message()
        .and_then(|m| git2::message_prettify(m, Some(b'#')))
        .map_err(err)?;
    let sig = signature(&repo)?;
    repo.commit(Some("HEAD"), &sig, &sig, &message, &tree, &[&ours, &theirs])
        .map_err(err)?;
    repo.cleanup_state().map_err(err)
}

/// libgit2 has no `merge --abort`. A hard reset to HEAD is the nearest: it
/// also drops uncommitted edits to tracked files, but a sync commits first.
/// `git merge --abort`: the files the merge staged or left in conflict go
/// back to HEAD, and the user's edits to other files stay. A hard reset would
/// drop what they wrote while the conflicts waited.
pub fn abort_merge(root: &Path) -> Result<(), String> {
    let repo = open(root)?;
    let head = repo.head().and_then(|h| h.peel_to_commit()).map_err(err)?;
    let index = repo.index().map_err(err)?;
    let mut paths: BTreeSet<String> = unmerged_paths(root)?.into_iter().collect();
    let staged = repo
        .diff_tree_to_index(Some(&head.tree().map_err(err)?), Some(&index), None)
        .map_err(err)?;
    for delta in staged.deltas() {
        for file in [delta.old_file(), delta.new_file()] {
            paths.extend(file.path().map(|p| p.to_string_lossy().into_owned()));
        }
    }
    repo.reset(head.as_object(), ResetType::Mixed, None)
        .map_err(err)?;
    if !paths.is_empty() {
        // remove_untracked: files the merge added are untracked after the reset.
        let mut checkout = CheckoutBuilder::new();
        checkout
            .force()
            .remove_untracked(true)
            .disable_pathspec_match(true);
        for path in &paths {
            checkout.path(path);
        }
        repo.checkout_head(Some(&mut checkout)).map_err(err)?;
    }
    repo.cleanup_state().map_err(err)
}

pub fn add_remote(root: &Path, url: &str) -> Result<(), String> {
    match open(root)?.remote("origin", url) {
        Err(e) if e.code() == ErrorCode::Exists => Err(REMOTE_EXISTS.to_string()),
        result => result.map(drop).map_err(err),
    }
}

pub fn set_remote_url(root: &Path, url: &str) -> Result<(), String> {
    let repo = open(root)?;
    if repo.find_remote("origin").is_err() {
        return Err(NO_REMOTE.to_string());
    }
    repo.remote_set_url("origin", url).map_err(err)
}

pub fn remove_remote(root: &Path) -> Result<(), String> {
    match open(root)?.remote_delete("origin") {
        Err(e) if e.code() != ErrorCode::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

pub fn stage(root: &Path, n: u8, file: &str) -> Option<Vec<u8>> {
    let repo = open(root).ok()?;
    let entry = repo.index().ok()?.get_path(Path::new(file), n.into())?;
    let blob = repo.find_blob(entry.id).ok()?;
    Some(blob.content().to_vec())
}

pub fn in_head(root: &Path, file: &str) -> bool {
    let Ok(repo) = open(root) else {
        return false;
    };
    repo.head()
        .and_then(|h| h.peel_to_tree())
        .is_ok_and(|tree| tree.get_path(Path::new(file)).is_ok())
}

fn entry_path(path: &[u8]) -> String {
    String::from_utf8_lossy(path).into_owned()
}

pub fn unmerged_paths(root: &Path) -> Result<Vec<String>, String> {
    let repo = open(root)?;
    let index = repo.index().map_err(err)?;
    let mut paths = BTreeSet::new();
    for conflict in index.conflicts().map_err(err)? {
        let conflict = conflict.map_err(err)?;
        for entry in [conflict.ancestor, conflict.our, conflict.their]
            .into_iter()
            .flatten()
        {
            paths.insert(entry_path(&entry.path));
        }
    }
    Ok(paths.into_iter().collect())
}

/// In memory, so no text touches the disk. Its output matches
/// `git merge-file -p` byte for byte (spikes/git2-sync).
pub fn merge_file(labels: [&str; 3], texts: [&str; 3]) -> Result<String, String> {
    let [ours, base, theirs] = texts;
    fn side<'a>(text: &'a str, label: &str) -> MergeFileInput<'a> {
        let mut side = MergeFileInput::new();
        side.content(text.as_bytes()).path(label);
        side
    }
    let mut opts = MergeFileOptions::new();
    opts.our_label(labels[0])
        .ancestor_label(labels[1])
        .their_label(labels[2]);
    let merged = git2::merge_file(
        &side(base, labels[1]),
        &side(ours, labels[0]),
        &side(theirs, labels[2]),
        Some(&mut opts),
    )
    .map_err(err)?;
    Ok(String::from_utf8_lossy(merged.content()).into_owned())
}

/// `git add -A` of exactly `files`. Literal: a `[` in a page name is no glob.
pub fn add(root: &Path, files: &[String]) -> Result<(), String> {
    let repo = open(root)?;
    let mut index = repo.index().map_err(err)?;
    index
        .add_all(files, IndexAddOption::DISABLE_PATHSPEC_MATCH, None)
        .map_err(err)?;
    let under = |path: &str| {
        files.iter().any(|f| {
            path == f
                || path
                    .strip_prefix(f.as_str())
                    .is_some_and(|rest| rest.starts_with('/'))
        })
    };
    let gone: BTreeSet<String> = index
        .iter()
        .map(|entry| entry_path(&entry.path))
        .filter(|path| under(path) && root.join(path).symlink_metadata().is_err())
        .collect();
    for path in gone {
        index.remove_path(Path::new(&path)).map_err(err)?;
    }
    index.write().map_err(err)
}

pub fn remove(root: &Path, file: &str) -> Result<(), String> {
    untrack(root, &[file.to_string()])?;
    match std::fs::remove_file(root.join(file)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

pub fn tracked_files(root: &Path) -> Result<BTreeSet<String>, String> {
    let repo = open(root)?;
    let index = repo.index().map_err(err)?;
    Ok(index.iter().map(|entry| entry_path(&entry.path)).collect())
}

pub fn untrack(root: &Path, files: &[String]) -> Result<(), String> {
    let repo = open(root)?;
    let mut index = repo.index().map_err(err)?;
    for file in files {
        index.remove_path(Path::new(file)).map_err(err)?;
    }
    index.write().map_err(err)
}

pub const FOLDER_NOT_EMPTY: &str =
    "This device already has a workspace. Remove it in Settings, then clone again.";

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub name: String,
    pub email: String,
}

/// Clones `url` into `into`, which must be empty or missing, then keeps
/// `token` for later syncs and `author` for this repository's commits.
pub fn clone(
    url: &str,
    into: &Path,
    token: &str,
    author: &Author,
    store: &dyn KeyStore,
) -> Result<(), String> {
    if std::fs::read_dir(into).is_ok_and(|mut entries| entries.next().is_some()) {
        return Err(FOLDER_NOT_EMPTY.to_string());
    }
    let offered = (!token.is_empty()).then(|| token.to_string());
    let mut opts = FetchOptions::new();
    opts.remote_callbacks(callbacks(move || Ok(offered.clone())))
        .proxy_options(proxy());
    let repo = RepoBuilder::new()
        .fetch_options(opts)
        .clone(url, into)
        .map_err(remote_error)?;
    // An empty remote names no branch, and libgit2 would fall back to
    // `init.defaultBranch` or `master` and write tracking config for it.
    if repo.is_empty().map_err(err)? {
        let head = repo.find_reference("HEAD").map_err(err)?;
        let fallback = head
            .symbolic_target()
            .map_err(err)?
            .and_then(|target| target.strip_prefix("refs/heads/"))
            .filter(|name| *name != BRANCH);
        if let Some(name) = fallback {
            let mut config = repo
                .config()
                .and_then(|c| c.open_level(ConfigLevel::Local))
                .map_err(err)?;
            for key in ["remote", "merge"] {
                config
                    .remove(&format!("branch.{name}.{key}"))
                    .map_err(err)?;
            }
        }
        repo.set_head(&format!("refs/heads/{BRANCH}"))
            .map_err(err)?;
    }
    set_author(into, &author.name, &author.email)?;
    if !token.is_empty() {
        store.set(TOKEN_ID, token)?;
    }
    Ok(())
}

/// The name and email in this repository's own config, not the device's.
pub fn author(root: &Path) -> Option<Author> {
    let repo = open(root).ok()?;
    let config = repo.config().ok()?.open_level(ConfigLevel::Local).ok()?;
    Some(Author {
        name: config.get_string("user.name").ok()?,
        email: config.get_string("user.email").ok()?,
    })
}

pub fn set_author(root: &Path, name: &str, email: &str) -> Result<(), String> {
    let (name, email) = (name.trim(), email.trim());
    if name.is_empty() || email.is_empty() {
        return Err("Enter both a name and an email for your commits.".to_string());
    }
    let mut config = open(root)?
        .config()
        .and_then(|c| c.open_level(ConfigLevel::Local))
        .map_err(err)?;
    config
        .set_str("user.name", name)
        .and_then(|()| config.set_str("user.email", email))
        .map_err(err)
}

/// Whether HEAD points at a commit: an empty clone has none to lose.
pub fn has_commits(root: &Path) -> bool {
    open(root).is_ok_and(|repo| repo.head().is_ok())
}

/// Hands the system's CA certificates to libgit2's OpenSSL, which finds none
/// on Android by itself, so HTTPS remotes verify. Returns how many it added.
#[cfg(target_os = "android")]
pub fn load_android_cas() -> Result<usize, String> {
    use foreign_types::ForeignType;
    // Android 14+ ships updatable CAs in the conscrypt APEX; older releases use /system.
    let dirs = [
        "/apex/com.android.conscrypt/cacerts",
        "/system/etc/security/cacerts",
    ];
    let dir = dirs
        .iter()
        .find(|d| Path::new(d).is_dir())
        .ok_or("No system CA directory found")?;
    // git_libgit2_init creates the SSL_CTX the certs go into; adding before it segfaults.
    libgit2_sys::init();
    let mut added = 0;
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let pem =
            std::fs::read(entry.map_err(|e| e.to_string())?.path()).map_err(|e| e.to_string())?;
        let Ok(cert) = openssl::x509::X509::from_pem(&pem) else {
            continue;
        };
        // libgit2 adds the cert to its X509_STORE, which takes its own reference.
        let rc = unsafe {
            libgit2_sys::git_libgit2_opts(
                libgit2_sys::GIT_OPT_ADD_SSL_X509_CERT as std::ffi::c_int,
                cert.as_ptr(),
            )
        };
        if rc != 0 {
            return Err(format!("git_libgit2_opts failed: {rc}"));
        }
        added += 1;
    }
    Ok(added)
}

pub fn hooks_path_set(root: &Path) -> bool {
    open(root)
        .and_then(|repo| repo.config().map_err(err))
        .is_ok_and(|config| config.get_string("core.hooksPath").is_ok())
}
