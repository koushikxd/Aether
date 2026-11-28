//! Git for the agent CLI. `commit` and `sync` run in the app, which holds
//! the vault key: the CLI writes a request into a mailbox in the app data
//! folder, starts the app with `--agent-request <id>`, and waits for the
//! reply the app writes back. `ask` is the CLI's half, `serve` the app's.
//! Replies name public pages only and give private ones as a count.

use crate::git::sync::{self, SyncOutcome};
use crate::git::{self, conflict_markers, GitResult};
use crate::merge::{self, ConflictFile};
use crate::paths;
use crate::vault::{self, KeyStore};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// The app's bundle identifier, which names its data folder (`tauri.conf.json`).
pub const APP_IDENTIFIER: &str = "com.aether.app";

const REQUEST_FLAG: &str = "--agent-request";

/// How long `ask` waits for the app's reply. A pull or push can be slow.
const REPLY_WAIT: Duration = Duration::from_secs(600);

const MAX_AGE: Duration = Duration::from_secs(3600);

const WRONG_WORKSPACE: &str =
    "Aether has a different workspace open: open this one in Aether first";
const GIT_OFF: &str = "Git is turned off for this workspace in Aether's settings";
/// The message of the app's own quick commit.
const DEFAULT_MESSAGE: &str = "Quick commit from Aether";
/// `sync::MERGING`, with the CLI's way out.
const MERGING: &str = "A sync is stopped on conflicts: finish it with aether sync --continue, or cancel it with aether sync --abort";
const WITHHELD: &str =
    "Aether could not finish this, for a reason that names a private page: see the app";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Action {
    Commit,
    Sync,
    SyncContinue,
    SyncAbort,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    /// The workspace, canonical.
    pub workspace: PathBuf,
    pub action: Action,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Ok,
    Error,
    /// Public conflicts for the agent to resolve.
    Conflicts,
    /// Private conflicts, handed to the user in the app.
    HandedOff,
}

/// A public file of an unfinished merge.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub path: String,
    /// The page id when the file is a page.
    pub page: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub outcome: Outcome,
    pub message: String,
    #[serde(default)]
    pub conflicts: Vec<Conflict>,
    #[serde(default)]
    pub private_conflicts: usize,
}

/// The app's data folder, the one Tauri's `app_data_dir` gives for
/// `APP_IDENTIFIER`.
pub fn app_data_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join(APP_IDENTIFIER))
}

pub(crate) fn mailbox() -> Result<PathBuf, String> {
    app_data_dir()
        .map(|dir| dir.join("agent"))
        .ok_or_else(|| "could not find the app data folder".to_string())
}

pub(crate) fn request_file(mailbox: &Path, id: &str) -> PathBuf {
    mailbox.join("requests").join(format!("{id}.json"))
}

pub(crate) fn reply_file(mailbox: &Path, id: &str) -> PathBuf {
    mailbox.join("responses").join(format!("{id}.json"))
}

/// Whether `id` could come from `new_id`, so it names no other file.
fn is_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Writes `value` as JSON under a temporary name, then renames it into
/// place, so a reader never sees half a file. The folders it creates are
/// readable by this user only on Unix.
pub(crate) fn write_json(path: &Path, value: &impl Serialize) -> Result<(), String> {
    let dir = path.parent().expect("a mailbox file has a folder");
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
    let temp = path.with_extension("tmp");
    std::fs::write(&temp, text).map_err(|e| e.to_string())?;
    std::fs::rename(temp, path).map_err(|e| e.to_string())
}

/// The CLI's half: writes `request` to the mailbox, starts the app with
/// `launch`, given the arguments that name the request, and waits for the
/// reply. Leaves neither file behind, unless the app writes its reply after
/// the wait ran out; `prune_mailbox` deletes that one later.
pub fn ask(
    request: &Request,
    launch: impl FnOnce([&str; 2]) -> Result<(), String>,
) -> Result<Reply, String> {
    let mailbox = mailbox()?;
    let id = vault::new_id();
    let request_file = request_file(&mailbox, &id);
    write_json(&request_file, request)?;
    let reply =
        launch([REQUEST_FLAG, &id]).and_then(|()| wait_for_reply(&reply_file(&mailbox, &id)));
    // Still there when the app never took it.
    let _ = std::fs::remove_file(&request_file);
    reply
}

/// `REPLY_WAIT`, or `AETHER_REPLY_TIMEOUT_MS`, which tests set so they need
/// not wait ten minutes.
fn reply_wait() -> Duration {
    std::env::var("AETHER_REPLY_TIMEOUT_MS")
        .ok()
        .and_then(|ms| ms.parse().ok())
        .map_or(REPLY_WAIT, Duration::from_millis)
}

fn wait_for_reply(file: &Path) -> Result<Reply, String> {
    let deadline = Instant::now() + reply_wait();
    loop {
        if let Ok(text) = std::fs::read_to_string(file) {
            let _ = std::fs::remove_file(file);
            return serde_json::from_str(&text)
                .map_err(|e| format!("could not read Aether's reply: {e}"));
        }
        if Instant::now() >= deadline {
            return Err("Aether did not answer: check the app".to_string());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

pub fn request_id(args: &[String]) -> Option<&str> {
    let at = args.iter().position(|a| a == REQUEST_FLAG)?;
    args.get(at + 1).map(String::as_str).filter(|id| is_id(id))
}

/// Reads request `id` and deletes it, so it runs once.
pub(crate) fn take_request(mailbox: &Path, id: &str) -> Result<Request, String> {
    let file = request_file(mailbox, id);
    let text = std::fs::read_to_string(&file).map_err(|e| e.to_string())?;
    std::fs::remove_file(&file).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| format!("Aether could not read the request: {e}"))
}

/// The app's half: takes request `id` from `mailbox`, answers it with `run`,
/// which calls `answer` holding the app's git lock, and writes the reply.
/// Returns the reply, for the app to show a hand-off.
pub fn serve(mailbox: &Path, id: &str, run: impl FnOnce(&Request) -> Reply) -> Reply {
    let reply = match take_request(mailbox, id) {
        Ok(request) => run(&request),
        Err(e) => Reply::error(e),
    };
    if let Err(e) = write_json(&reply_file(mailbox, id), &reply) {
        eprintln!("Agent request {id}: could not reply: {e}");
    }
    reply
}

/// Deletes requests and replies older than `max_age`, left by a CLI that
/// gave up or an app that quit.
pub(crate) fn prune(mailbox: &Path, max_age: Duration) {
    for dir in ["requests", "responses"] {
        let Ok(entries) = std::fs::read_dir(mailbox.join(dir)) else {
            continue;
        };
        for entry in entries.flatten() {
            let old = entry
                .metadata()
                .and_then(|m| m.modified())
                .is_ok_and(|time| time.elapsed().is_ok_and(|age| age > max_age));
            if old {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

pub fn prune_mailbox() {
    if let Ok(mailbox) = mailbox() {
        prune(&mailbox, MAX_AGE);
    }
}

impl Reply {
    fn new(outcome: Outcome, message: impl Into<String>) -> Self {
        Reply {
            outcome,
            message: message.into(),
            conflicts: Vec::new(),
            private_conflicts: 0,
        }
    }

    pub fn error(message: impl Into<String>) -> Self {
        Reply::new(Outcome::Error, message)
    }
}

impl From<GitResult> for Reply {
    fn from(result: GitResult) -> Self {
        match result {
            GitResult {
                success: true,
                message,
                ..
            } => Reply::new(Outcome::Ok, message.unwrap_or_default()),
            GitResult { error, .. } => Reply::error(error.unwrap_or_default()),
        }
    }
}

/// The git state of a workspace, with private files left out of the
/// changes and counted instead.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub branch: Option<String>,
    /// Commits the upstream lacks; none without an upstream.
    pub ahead: Option<i32>,
    pub behind: Option<i32>,
    pub changed_pages: Vec<String>,
    /// Changed files that are not pages, such as assets and settings.
    pub other_changes: usize,
    pub private_changes: usize,
    pub merge_in_progress: bool,
    /// Whether `sync` refuses until the private changes are committed.
    pub sync_blocked: bool,
}

/// Needs no key, so the CLI computes it itself, with the app closed too.
pub fn status(root: &Path, ignored: &[String]) -> Result<Status, String> {
    let git = git::get_status(root);
    if !git.is_repo {
        return Err("the workspace has no git repository: set up git in Aether first".to_string());
    }
    let private = vault::current_private_set(root, ignored)?;
    let mut changed_pages = Vec::new();
    let mut other_changes = 0;
    for path in git::changed_paths(root)? {
        // Counted by `pending_count` instead.
        if private.contains(&path) {
            continue;
        }
        match page_id(root, ignored, &path) {
            Some(id) if !private.hides_page(root, &id) => changed_pages.push(id),
            _ => other_changes += 1,
        }
    }
    changed_pages.sort();
    changed_pages.dedup();
    let private_changes = vault::pending_count(root, ignored);
    let upstream = |count: i32| git.has_upstream.then_some(count);
    Ok(Status {
        branch: git.current_branch,
        ahead: upstream(git.ahead_count),
        behind: upstream(git.behind_count),
        changed_pages,
        other_changes,
        private_changes,
        merge_in_progress: git::merge_in_progress(root),
        sync_blocked: private_changes > 0,
    })
}

/// What the app has open when it answers a request, read holding its git
/// lock, so a request that waited sees the workspace open now.
pub struct Open<'a> {
    pub root: Option<&'a Path>,
    pub git_enabled: bool,
    pub ignored: &'a [String],
    pub store: &'a dyn KeyStore,
}

/// Runs `request` on the workspace open in the app and returns a reply that
/// names nothing private. A request for another workspace is refused before
/// anything about the open one is said.
pub fn answer(request: &Request, open: &Open) -> Reply {
    let Some(root) = open
        .root
        .filter(|root| same_workspace(root, &request.workspace))
    else {
        return Reply::error(WRONG_WORKSPACE);
    };
    if !open.git_enabled {
        return Reply::error(GIT_OFF);
    }
    let (ignored, store) = (open.ignored, open.store);
    // Before and after, since a pull can change what is private.
    let before = vault::private_names(root, ignored);
    let reply = match request.action {
        Action::Commit => {
            let message = request.message.as_deref().unwrap_or(DEFAULT_MESSAGE);
            match sync::commit(root, ignored, store, message) {
                refused if refused.error.as_deref() == Some(sync::MERGING) => Reply::error(MERGING),
                result => result.into(),
            }
        }
        Action::Sync => {
            let outcome = sync::sync(root, ignored, store);
            sync_reply(root, ignored, store, outcome, "Pulled the latest changes")
        }
        Action::SyncContinue => continue_sync(root, ignored, store),
        Action::SyncAbort => {
            sync::abort(root, ignored, store).map_or_else(Reply::error, Reply::from)
        }
    };
    let after = vault::private_names(root, ignored);
    redact(reply, &[before, after])
}

fn page_id(root: &Path, ignored: &[String], path: &str) -> Option<String> {
    paths::id_from_abs_path(root, &paths::abs_path(root, path), ignored)
}

fn same_workspace(a: &Path, b: &Path) -> bool {
    let canonical = |p: &Path| dunce::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    canonical(a) == canonical(b)
}

/// Whether `message` names a private page or file, or the private names
/// could not be read.
pub fn names_private(message: &str, names: &[Result<BTreeSet<String>, String>]) -> bool {
    names.iter().any(|names| match names {
        Ok(names) => names
            .iter()
            .any(|name| message.contains(name.as_str()) || message.contains(&git_quoted(name))),
        Err(_) => true,
    })
}

/// `reply` with its message withheld when it names a private page or file,
/// or when the private names could not be read.
pub(crate) fn redact(mut reply: Reply, names: &[Result<BTreeSet<String>, String>]) -> Reply {
    if names_private(&reply.message, names) {
        reply.message = WITHHELD.to_string();
    }
    reply
}

/// `name` the way git prints a path with bytes outside ASCII: quoted, with
/// those bytes in octal.
fn git_quoted(name: &str) -> String {
    let mut quoted = String::new();
    for byte in name.bytes() {
        match byte {
            b'"' | b'\\' => quoted.extend(['\\', byte as char]),
            0x80.. => quoted.push_str(&format!("\\{byte:03o}")),
            _ => quoted.push(byte as char),
        }
    }
    quoted
}

/// The reply to a sync, or to the merge that finishes one. `landed` says
/// what a pull or merge that brought changes did.
fn sync_reply(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
    outcome: SyncOutcome,
    landed: &str,
) -> Reply {
    match outcome {
        SyncOutcome::Synced { pulled, pushed } => {
            let done = if pulled { landed } else { "Already up to date" };
            let message = if pushed {
                format!("{done}, and pushed")
            } else {
                done.to_string()
            };
            Reply::new(Outcome::Ok, message)
        }
        SyncOutcome::Failed {
            pulled: true,
            error,
        } => Reply::error(format!("{landed}, but the push failed: {error}")),
        SyncOutcome::Failed { error, .. } => Reply::error(error),
        SyncOutcome::Conflicts => match conflicts(root, ignored, store) {
            Ok((public, private)) => conflict_reply(root, ignored, &public, private),
            Err(error) => Reply::error(error),
        },
    }
}

/// The public conflicts of the merge in progress, and how many are private.
/// A public path that is private on this device, or reached through a
/// symlink, counts as private.
fn conflicts(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
) -> Result<(Vec<ConflictFile>, usize), String> {
    let private_set = vault::current_private_set(root, ignored)?;
    let (private, public): (Vec<_>, Vec<_>) = merge::conflicts(root, store)?
        .into_iter()
        .partition(|f| f.is_private || private_set.hides(root, &f.path));
    Ok((public, private.len()))
}

fn private_count(n: usize) -> String {
    match n {
        1 => "1 private page needs you in Aether".to_string(),
        n => format!("{n} private pages need you in Aether"),
    }
}

fn conflict_reply(
    root: &Path,
    ignored: &[String],
    public: &[ConflictFile],
    private: usize,
) -> Reply {
    let mut message = "Sync stopped on conflicts. Remove the conflict markers from the files listed, then run aether sync --continue".to_string();
    if private > 0 {
        message.push_str(&format!(". After that, {}", private_count(private)));
    }
    Reply {
        conflicts: public
            .iter()
            .map(|f| Conflict {
                path: f.path.clone(),
                page: page_id(root, ignored, &f.path),
            })
            .collect(),
        private_conflicts: private,
        ..Reply::new(Outcome::Conflicts, message)
    }
}

fn has_markers(root: &Path, path: &str) -> bool {
    std::fs::read_to_string(paths::abs_path(root, path))
        .is_ok_and(|text| conflict_markers::any_line(&text))
}

fn continue_sync(root: &Path, ignored: &[String], store: &dyn KeyStore) -> Reply {
    if !git::merge_in_progress(root) {
        return Reply::error("There is no sync to continue");
    }
    let (public, private) = match conflicts(root, ignored, store) {
        Ok(found) => found,
        Err(error) => return Reply::error(error),
    };
    let unresolved: Vec<ConflictFile> = public
        .iter()
        .filter(|f| has_markers(root, &f.path))
        .map(|f| ConflictFile {
            path: f.path.clone(),
            is_private: false,
            pick_only: f.pick_only,
            ours_deleted: f.ours_deleted,
            theirs_deleted: f.theirs_deleted,
            chunks: Vec::new(),
        })
        .collect();
    if !unresolved.is_empty() {
        return conflict_reply(root, ignored, &unresolved, private);
    }
    // A conflicted page away from its path was renamed or moved, so staging
    // would delete it and leave the resolution out of the merge. A rename
    // that only changes case would be lost the same way on a case-insensitive disk.
    let away: Vec<&str> = public
        .iter()
        .filter(|f| !f.ours_deleted && !f.theirs_deleted)
        .map(|f| f.path.as_str())
        .filter(|path| {
            page_id(root, ignored, path).is_some()
                && (!paths::abs_path(root, path).exists() || !paths::spelled_as_on_disk(root, path))
        })
        .collect();
    if !away.is_empty() {
        return Reply::error(format!(
            "A page with conflicts was renamed or moved: put it back at {}, then run aether sync --continue",
            away.join(", ")
        ));
    }
    // Each file as the agent left it on disk, a removed one as deleted.
    for file in &public {
        if let Err(error) = merge::stage_resolved(root, &file.path) {
            return Reply::error(error);
        }
    }
    if private > 0 {
        return Reply {
            private_conflicts: private,
            ..Reply::new(Outcome::HandedOff, private_count(private))
        };
    }
    let outcome = sync::finish(root, ignored, store);
    sync_reply(root, ignored, store, outcome, "Merged")
}
