pub mod conflict_markers;
pub mod sync;

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::{Command, Output, Stdio};

/// git in `path`, without a console window on Windows.
fn command(path: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.current_dir(path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd
}

/// git for talking to a remote, in `path`. A stalled transfer or SSH
/// connection fails after 10 seconds instead of hanging the sync.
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

/// Runs `cmd` with `input` on stdin. Every git process goes through here.
fn exec(cmd: &mut Command, input: &[u8]) -> Result<Output, String> {
    use std::io::Write;
    let failed = |e: std::io::Error| format!("Failed to run git: {e}");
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

/// git's stdout, or its stderr as the error when it fails.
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

/// `run`'s stdout as trimmed text.
fn run_text(path: &Path, args: &[&str]) -> Result<String, String> {
    run(path, args).map(|out| text(&out).trim().to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub is_repo: bool,
    pub has_remote: bool,
    pub has_upstream: bool,
    pub remote_url: Option<String>, // URL of the 'origin' remote
    pub changed_count: usize,
    pub ahead_count: i32,  // -1 if no upstream tracking
    pub behind_count: i32, // -1 if no upstream tracking
    pub current_branch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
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

/// `cmd`'s outcome: `read` turns a finished git into a result, and a git
/// that could not start is an error.
fn outcome(cmd: &mut Command, read: impl FnOnce(Output) -> Result<String, String>) -> GitResult {
    exec(cmd, b"").and_then(read).into()
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

pub fn is_available() -> bool {
    output(Path::new("."), &["--version"], b"").is_ok_and(|o| o.status.success())
}

pub fn is_git_repo(path: &Path) -> bool {
    path.join(crate::paths::GIT_DIR).exists()
}

pub fn git_init(path: &Path) -> Result<(), String> {
    run(path, &["init"]).map(drop)
}

pub fn get_status(path: &Path) -> GitStatus {
    if !is_git_repo(path) {
        return GitStatus::default();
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
    if let Ok(changes) = run(path, &["status", "--porcelain"]) {
        status.changed_count = text(&changes).lines().filter(|l| !l.is_empty()).count();
    }
    if status.has_remote && status.current_branch.is_some() {
        let counts = run_text(
            path,
            &["rev-list", "--left-right", "--count", "@{upstream}...HEAD"],
        );
        // Fails when the branch has no upstream.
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

/// The paths `git status` reports as changed, untracked files one by one.
/// Takes no optional lock, so it never gets in the way of the app's git work.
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
        // A rename or copy is followed by the old path.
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
            "Failed to stage changes: {}{stdout}",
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
            // Not really an error. Git prints it on stdout.
            Ok("Nothing to commit".to_string())
        } else {
            Err(text(&output.stderr))
        }
    })
}

fn push(path: &Path) -> Result<(), String> {
    let output = exec(network(path).arg("push"), b"")?;
    if output.status.success() {
        Ok(())
    } else {
        Err(parse_push_error(&text(&output.stderr)))
    }
}

/// Pushes when the branch has commits its upstream lacks: the end of a sync.
/// None when there was nothing to push.
pub fn push_if_ahead(path: &Path) -> Option<Result<(), String>> {
    let status = get_status(path);
    (status.has_upstream && status.ahead_count > 0).then(|| push(path))
}

pub fn fetch(path: &Path) -> GitResult {
    outcome(network(path).args(["fetch", "--quiet"]), |output| {
        if output.status.success() {
            Ok("Fetched successfully".to_string())
        } else {
            Err(parse_pull_error(&text(&output.stderr)))
        }
    })
}

/// Pulls from the remote, and returns whether anything came in. With
/// `no_commit`, a merge that is not a fast-forward stops before its commit.
pub fn pull(path: &Path, no_commit: bool) -> Result<bool, String> {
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
    run(path, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).is_ok()
}

/// Commits a merge that `pull` left unfinished.
pub fn finish_merge(path: &Path) -> Result<(), String> {
    run(path, &["commit", "--no-edit"]).map(drop)
}

pub fn abort_merge(path: &Path) -> GitResult {
    run(path, &["merge", "--abort"])
        .map(|_| "Sync canceled".to_string())
        .into()
}

const INVALID_URL: &str =
    "Invalid remote URL format. URL must start with https://, http://, or git@";

pub fn add_remote(path: &Path, url: &str) -> GitResult {
    if !is_valid_remote_url(url) {
        return GitResult::err(INVALID_URL);
    }
    run(path, &["remote", "add", "origin", url])
        .map(|_| "Remote added successfully".to_string())
        .map_err(|stderr| {
            if stderr.contains("already exists") {
                "Remote 'origin' already exists".to_string()
            } else {
                stderr
            }
        })
        .into()
}

pub fn set_remote_url(path: &Path, url: &str) -> GitResult {
    let url = url.trim();
    if !is_valid_remote_url(url) {
        return GitResult::err(INVALID_URL);
    }
    run(path, &["remote", "set-url", "origin", url])
        .map(|_| "Remote URL updated".to_string())
        .map_err(|stderr| {
            if stderr.contains("No such remote") {
                "No 'origin' remote configured".to_string()
            } else {
                stderr
            }
        })
        .into()
}

pub fn remove_remote(path: &Path) -> GitResult {
    match run(path, &["remote", "remove", "origin"]) {
        // An already-missing 'origin' converges on "not connected".
        Err(stderr) if !stderr.contains("No such remote") => GitResult::err(stderr),
        _ => GitResult::ok("Remote removed"),
    }
}

/// Pushes the current branch and makes `origin` its upstream.
pub fn push_with_upstream(path: &Path) -> GitResult {
    let Some(branch) = get_status(path).current_branch else {
        return GitResult::err("No current branch found");
    };
    // So a branch name never reads as a refspec.
    let plain = branch
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.'));
    if !plain {
        return GitResult::err("Invalid branch name");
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
    } else if stderr.contains("not possible to fast-forward") {
        "Pull failed: local and remote have diverged. Try pulling with rebase or merging manually."
            .to_string()
    } else if stderr.contains("unrelated histories") {
        "Pull failed: repositories have unrelated histories. Merge them manually or re-run with --allow-unrelated-histories.".to_string()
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
