pub mod conflict_markers;
pub mod libgit;
pub mod sync;

use crate::key_store::KeyStore;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::Path;
use std::process::{Command, Output, Stdio};

fn libgit(_root: &Path) -> bool {
    #[cfg(test)]
    if crate::test_support::uses_libgit(_root) {
        return true;
    }
    cfg!(target_os = "android")
}

fn command(path: &Path) -> Command {
    let mut cmd = crate::process::command("git");
    cmd.current_dir(path).env("LC_ALL", "C");
    cmd
}

fn network(path: &Path) -> Command {
    let mut cmd = command(path);
    cmd.args([
        "-c",
        "http.lowSpeedLimit=1000",
        "-c",
        "http.lowSpeedTime=10",
    ])
    .env("GIT_SSH_COMMAND", "ssh -o ConnectTimeout=10");
    cmd
}

fn exec(cmd: &mut Command, input: &[u8]) -> Result<Output, String> {
    use std::io::Write;
    let failed =
        |e: std::io::Error| format!("Could not run Git: {e}. Install Git, then restart Aether.");
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(failed)?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(input).map_err(failed)?;
    }
    child.wait_with_output().map_err(failed)
}

pub fn output(path: &Path, args: &[&str], input: &[u8]) -> Result<Output, String> {
    exec(command(path).args(args), input)
}

pub fn run_with_input(path: &Path, args: &[&str], input: &[u8]) -> Result<Vec<u8>, String> {
    let output = output(path, args, input)?;
    if output.status.success() {
        Ok(output.stdout)
    } else {
        Err(text(&output.stderr).trim().to_string())
    }
}

pub fn run(path: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    run_with_input(path, args, b"")
}

fn run_text(path: &Path, args: &[&str]) -> Result<String, String> {
    run(path, args).map(|out| text(&out).trim().to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct GitStatus {
    pub is_repo: bool,
    pub has_remote: bool,
    pub has_upstream: bool,
    pub remote_url: Option<String>,
    pub changed_count: usize,
    pub ahead_count: i32,
    pub behind_count: i32,
    pub current_branch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct GitResult {
    pub success: bool,
    pub message: Option<String>,
    pub error: Option<String>,
}

impl GitResult {
    pub fn ok(message: impl Into<String>) -> Self {
        GitResult {
            success: true,
            message: Some(message.into()),
            error: None,
        }
    }

    pub fn err(error: impl Into<String>) -> Self {
        GitResult {
            success: false,
            message: None,
            error: Some(error.into()),
        }
    }
}

impl From<Result<String, String>> for GitResult {
    fn from(result: Result<String, String>) -> Self {
        result.map_or_else(GitResult::err, GitResult::ok)
    }
}

pub const UNCOMMITTED: &str = "Commit your changes before syncing";

pub const CONFLICTS: &str = "Sync found conflicts. Resolve them to finish.";

fn outcome(cmd: &mut Command, read: impl FnOnce(Output) -> Result<String, String>) -> GitResult {
    exec(cmd, b"").and_then(read).into()
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

pub fn is_available() -> bool {
    cfg!(target_os = "android")
        || output(Path::new("."), &["--version"], b"").is_ok_and(|o| o.status.success())
}

pub fn is_git_repo(path: &Path) -> bool {
    path.join(crate::paths::GIT_DIR).exists()
}

pub fn git_init(path: &Path) -> Result<(), String> {
    if libgit(path) {
        return libgit::init(path);
    }
    run(path, &["init"]).map(drop)
}

pub fn get_status(path: &Path) -> GitStatus {
    if !is_git_repo(path) {
        return GitStatus::default();
    }
    if libgit(path) {
        return libgit::status(path);
    }
    let mut status = GitStatus {
        is_repo: true,
        ahead_count: -1,
        behind_count: -1,
        ..Default::default()
    };
    status.current_branch = run_text(path, &["branch", "--show-current"])
        .ok()
        .filter(|branch| !branch.is_empty());
    status.has_remote = run_text(path, &["remote"]).is_ok_and(|remotes| !remotes.is_empty());
    if status.has_remote {
        status.remote_url = run_text(path, &["remote", "get-url", "origin"]).ok();
    }
    status.changed_count = changed_count(path).unwrap_or_default();
    if status.has_remote && status.current_branch.is_some() {
        let counts = run_text(
            path,
            &["rev-list", "--left-right", "--count", "@{upstream}...HEAD"],
        );
        if let Ok(counts) = counts {
            status.has_upstream = true;
            if let Some((behind, ahead)) = counts.split_once('\t') {
                status.behind_count = behind.parse().unwrap_or(0);
                status.ahead_count = ahead.parse().unwrap_or(0);
            }
        }
    }
    status
}

pub fn changed_count(path: &Path) -> Result<usize, String> {
    if libgit(path) {
        return libgit::changed_count(path);
    }
    let changes = run(path, &["--no-optional-locks", "status", "--porcelain"])?;
    Ok(text(&changes).lines().filter(|l| !l.is_empty()).count())
}

pub fn changed_paths(path: &Path) -> Result<Vec<String>, String> {
    let args = [
        "--no-optional-locks",
        "status",
        "--porcelain",
        "-z",
        "--untracked-files=all",
    ];
    let out = run(path, &args)?;
    let text = String::from_utf8_lossy(&out);
    let mut entries = text.split('\0').filter(|e| !e.is_empty());
    let mut paths = Vec::new();
    while let Some(entry) = entries.next() {
        let (Some(code), Some(changed)) = (entry.get(..2), entry.get(3..)) else {
            continue;
        };
        if code.contains(['R', 'C']) {
            entries.next();
        }
        paths.push(changed.to_string());
    }
    Ok(paths)
}

pub fn commit_all(
    path: &Path,
    message: &str,
    after_stage: impl FnOnce() -> Result<(), String>,
) -> GitResult {
    if libgit(path) {
        return libgit::commit_all(path, message, after_stage).into();
    }
    let staged = output(path, &["add", "-A"], b"").and_then(|output| {
        if output.status.success() {
            return Ok(());
        }
        let stdout = text(&output.stdout);
        let stdout = if stdout.is_empty() {
            stdout
        } else {
            format!("\n{stdout}")
        };
        Err(format!(
            "Could not stage the changes: {}{stdout}",
            text(&output.stderr)
        ))
    });
    if let Err(error) = staged.and_then(|()| after_stage()) {
        return GitResult::err(error);
    }
    outcome(command(path).args(["commit", "-m", message]), |output| {
        if output.status.success() {
            Ok("Changes committed".to_string())
        } else if text(&output.stdout).contains("nothing to commit") {
            Ok("Nothing to commit".to_string())
        } else {
            Err(text(&output.stderr))
        }
    })
}

fn push(path: &Path, store: &dyn KeyStore) -> Result<(), String> {
    if libgit(path) {
        return libgit::push(path, store);
    }
    let output = exec(network(path).arg("push"), b"")?;
    if output.status.success() {
        Ok(())
    } else {
        Err(parse_push_error(&text(&output.stderr)))
    }
}

pub fn push_if_ahead(path: &Path, store: &dyn KeyStore) -> Option<Result<(), String>> {
    let status = get_status(path);
    (status.has_upstream && status.ahead_count > 0).then(|| push(path, store))
}

pub fn fetch(path: &Path, store: &dyn KeyStore) -> GitResult {
    if libgit(path) {
        return libgit::fetch(path, store)
            .map(|()| "Fetched successfully".to_string())
            .into();
    }
    outcome(network(path).args(["fetch", "--quiet"]), |output| {
        if output.status.success() {
            Ok("Fetched successfully".to_string())
        } else {
            Err(parse_pull_error(&text(&output.stderr)))
        }
    })
}

pub fn pull(path: &Path, no_commit: bool, store: &dyn KeyStore) -> Result<bool, String> {
    if libgit(path) {
        return libgit::pull(path, no_commit, store);
    }
    let mut cmd = network(path);
    cmd.args(["-c", "pull.rebase=false", "pull"])
        .args(no_commit.then_some("--no-commit"));
    let output = exec(&mut cmd, b"")?;
    let stdout = text(&output.stdout);
    if !output.status.success() {
        return Err(parse_pull_error(&(stdout + &text(&output.stderr))));
    }
    Ok(!stdout.contains("Already up to date"))
}

pub fn merge_in_progress(path: &Path) -> bool {
    if libgit(path) {
        return libgit::merge_in_progress(path);
    }
    run(path, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).is_ok()
}

pub fn finish_merge(path: &Path) -> Result<(), String> {
    if libgit(path) {
        return libgit::finish_merge(path);
    }
    run(path, &["commit", "--no-edit"]).map(drop)
}

pub fn abort_merge(path: &Path) -> GitResult {
    let aborted = if libgit(path) {
        libgit::abort_merge(path)
    } else {
        run(path, &["merge", "--abort"]).map(drop)
    };
    aborted.map(|()| "Sync canceled".to_string()).into()
}

const REMOTE_EXISTS: &str = "This workspace already has a remote. Change its URL instead.";
const NO_REMOTE: &str = "This workspace has no remote yet. Add one first.";

const INVALID_URL: &str = "Enter a remote URL that starts with https://, http://, or git@, like https://github.com/you/notes.git.";

pub fn add_remote(path: &Path, url: &str) -> GitResult {
    if !is_valid_remote_url(url) {
        return GitResult::err(INVALID_URL);
    }
    let added = if libgit(path) {
        libgit::add_remote(path, url)
    } else {
        run(path, &["remote", "add", "origin", url])
            .map(drop)
            .map_err(|stderr| {
                if stderr.contains("already exists") {
                    REMOTE_EXISTS.to_string()
                } else {
                    stderr
                }
            })
    };
    added
        .map(|()| "Remote added successfully".to_string())
        .into()
}

pub fn set_remote_url(path: &Path, url: &str) -> GitResult {
    let url = url.trim();
    if !is_valid_remote_url(url) {
        return GitResult::err(INVALID_URL);
    }
    let set = if libgit(path) {
        libgit::set_remote_url(path, url)
    } else {
        run(path, &["remote", "set-url", "origin", url])
            .map(drop)
            .map_err(|stderr| {
                if stderr.contains("No such remote") {
                    NO_REMOTE.to_string()
                } else {
                    stderr
                }
            })
    };
    set.map(|()| "Remote URL updated".to_string()).into()
}

pub fn remove_remote(path: &Path) -> GitResult {
    let removed = if libgit(path) {
        libgit::remove_remote(path)
    } else {
        match run(path, &["remote", "remove", "origin"]) {
            Err(stderr) if !stderr.contains("No such remote") => Err(stderr),
            _ => Ok(()),
        }
    };
    removed.map(|()| "Remote removed".to_string()).into()
}

pub fn push_with_upstream(path: &Path, store: &dyn KeyStore) -> GitResult {
    if !has_commits(path) {
        return GitResult::ok("Nothing to push yet");
    }
    let Some(branch) = get_status(path).current_branch else {
        return GitResult::err("You are not on a branch. Check out a branch, then push again.");
    };
    let plain = branch
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.'));
    if !plain {
        return GitResult::err(
            "Aether can't push a branch whose name has spaces or special characters. Rename the branch, then push again.",
        );
    }
    if libgit(path) {
        return libgit::push_with_upstream(path, &branch, store)
            .map(|()| format!("Pushed and tracking origin/{branch}"))
            .into();
    }
    outcome(
        network(path).args(["push", "-u", "origin", &branch]),
        |output| {
            if output.status.success() {
                Ok(format!("Pushed and tracking origin/{branch}"))
            } else {
                Err(parse_push_error(&text(&output.stderr)))
            }
        },
    )
}

pub fn stage(root: &Path, n: u8, file: &str) -> Option<Vec<u8>> {
    if libgit(root) {
        return libgit::stage(root, n, file);
    }
    run(root, &["show", &format!(":{n}:{file}")]).ok()
}

pub fn in_head(root: &Path, file: &str) -> bool {
    if libgit(root) {
        return libgit::in_head(root, file);
    }
    run(root, &["cat-file", "-e", &format!("HEAD:{file}")]).is_ok()
}

pub fn unmerged_paths(root: &Path) -> Result<Vec<String>, String> {
    if libgit(root) {
        return libgit::unmerged_paths(root);
    }
    let out = run(root, &["diff", "--name-only", "-z", "--diff-filter=U"])?;
    Ok(nul_separated(&out))
}

fn nul_separated(out: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(out)
        .split('\0')
        .filter(|p| !p.is_empty())
        .map(str::to_string)
        .collect()
}

pub fn merge_file(root: &Path, labels: [&str; 3], texts: [&str; 3]) -> Result<String, String> {
    if libgit(root) {
        return libgit::merge_file(labels, texts);
    }
    let failed = |e: std::io::Error| {
        format!("Could not compare the conflicting versions: {e}. Check that you can write to the workspace folder, then try again.")
    };
    let dir = tempfile::tempdir_in(root.join(crate::paths::GIT_DIR)).map_err(failed)?;
    let mut paths = Vec::new();
    for (name, text) in ["ours", "base", "theirs"].into_iter().zip(texts) {
        let path = dir.path().join(name);
        std::fs::write(&path, text).map_err(failed)?;
        paths.push(path.to_string_lossy().into_owned());
    }
    let mut args = vec!["-c", "merge.conflictStyle=merge", "merge-file", "-p"];
    for label in labels {
        args.extend(["-L", label]);
    }
    args.extend(paths.iter().map(String::as_str));
    let out = output(root, &args, b"")?;
    if !out.status.code().is_some_and(|c| (0..128).contains(&c)) {
        return Err(text(&out.stderr).trim().to_string());
    }
    Ok(text(&out.stdout))
}

pub fn add(root: &Path, files: &[String]) -> Result<(), String> {
    if libgit(root) {
        return libgit::add(root, files);
    }
    let args = [
        "--literal-pathspecs",
        "add",
        "-A",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
    ];
    run_with_input(root, &args, files.join("\0").as_bytes()).map(drop)
}

pub fn remove(root: &Path, file: &str) -> Result<(), String> {
    if libgit(root) {
        return libgit::remove(root, file);
    }
    let args = [
        "--literal-pathspecs",
        "rm",
        "--quiet",
        "--force",
        "--",
        file,
    ];
    run(root, &args).map(drop)
}

pub fn tracked_files(root: &Path) -> Result<BTreeSet<String>, String> {
    if libgit(root) {
        return libgit::tracked_files(root);
    }
    let out = run(root, &["ls-files", "-z"])?;
    Ok(nul_separated(&out).into_iter().collect())
}

pub fn untrack(root: &Path, files: &[String]) -> Result<(), String> {
    if libgit(root) {
        return libgit::untrack(root, files);
    }
    let args = [
        "--literal-pathspecs",
        "rm",
        "--cached",
        "--quiet",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
    ];
    run_with_input(root, &args, files.join("\0").as_bytes()).map(drop)
}

pub fn has_commits(root: &Path) -> bool {
    if libgit(root) {
        return libgit::has_commits(root);
    }
    run(root, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_ok()
}

pub fn hooks_path_set(root: &Path) -> bool {
    if libgit(root) {
        return libgit::hooks_path_set(root);
    }
    run(root, &["config", "core.hooksPath"]).is_ok()
}

fn is_valid_remote_url(url: &str) -> bool {
    let url = url.trim();
    url.starts_with("git@") || url.starts_with("https://") || url.starts_with("http://")
}

fn parse_remote_error(stderr: &str) -> Option<String> {
    if stderr.contains("Permission denied") || stderr.contains("publickey") {
        Some("Authentication failed. Check your SSH keys or credentials.".to_string())
    } else if stderr.contains("Could not resolve host") {
        Some("Could not connect to remote. Check your internet connection.".to_string())
    } else {
        None
    }
}

fn parse_pull_error(stderr: &str) -> String {
    if let Some(msg) = parse_remote_error(stderr) {
        msg
    } else if stderr.contains("local changes") || stderr.contains("unstaged changes") {
        UNCOMMITTED.to_string()
    } else if stderr.contains("CONFLICT") || stderr.contains("Merge conflict") {
        CONFLICTS.to_string()
    } else if stderr.contains("Not possible to fast-forward") {
        "Could not sync: your Git settings allow only fast-forward pulls. Run git config pull.ff true in the workspace folder, then sync again."
            .to_string()
    } else if stderr.contains("unrelated histories") {
        "Could not sync: this workspace and the remote share no history. Connect an empty repository instead.".to_string()
    } else {
        stderr.trim().to_string()
    }
}

fn parse_push_error(stderr: &str) -> String {
    if let Some(msg) = parse_remote_error(stderr) {
        msg
    } else if stderr.contains("Repository not found") || stderr.contains("does not exist") {
        "Remote repository not found. Check the URL.".to_string()
    } else {
        stderr.trim().to_string()
    }
}
