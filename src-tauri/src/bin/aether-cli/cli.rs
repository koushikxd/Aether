//! `aether`: the command line for reading and writing an Aether
//! workspace with the app closed. Installed on PATH as `aether`.
//!
//! Private pages do not exist for the CLI: they never show in output, and
//! any command that touches one fails with "path unavailable", naming
//! nothing private.

use aether_lib::agent_git::{self, Action, Outcome, Reply, Request};
use aether_lib::install;
use aether_lib::pages::{self, PageError};
use aether_lib::paths::{self, parent_of};
use aether_lib::vault::{self, PrivateSet};
use aether_lib::{relink, settings, workspace};
use clap::{Parser, Subcommand};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::Duration;

#[derive(Parser)]
#[command(
    name = "aether",
    bin_name = "aether",
    version,
    about = "Read and write Aether pages from the shell",
    after_help = "A page is named by its id: its path in the workspace, with / separators \
and no .md (for example Components/Buttons).\n\n\
Exit codes: 0 ok, 1 error, 2 not found or unavailable, 3 conflict (a page changed \
since it was read, or a sync stopped on conflicts), 4 handed to the app."
)]
struct Cli {
    /// Workspace folder. Default: the nearest folder above the current directory
    /// holding .aether/, else the folder open in the app.
    #[arg(long, global = true, value_name = "PATH")]
    workspace: Option<PathBuf>,

    /// Print one JSON object on stdout. Errors too, as {"error": {"code", "message"}}.
    #[arg(long, global = true)]
    json: bool,

    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand)]
enum Command {
    #[command(flatten)]
    Page(PageCommand),
    /// Open a folder (as the workspace) or a .md file in the app. `aether
    /// <path>` does the same, and `aether` alone starts the app
    Open { path: PathBuf },
    #[command(external_subcommand)]
    Path(Vec<OsString>),
}

/// The commands that work on the workspace.
#[derive(Subcommand)]
enum PageCommand {
    /// List pages with their ids and titles
    List {
        /// Only the sub-pages of this page, at every depth
        #[arg(long, value_name = "PAGE")]
        under: Option<String>,
    },
    /// Search page titles, then their content
    Search {
        #[arg(required = true)]
        query: Vec<String>,
        /// Most results to print
        #[arg(long, default_value_t = 20)]
        limit: usize,
    },
    /// Print a page's markdown, hash, title, and sub-pages
    Read { page: String },
    /// Report broken links, leftover conflict markers, links to unavailable
    /// pages, and file names that no longer follow the first heading
    Check,
    /// Create a page titled TITLE, with its body from stdin; prints its id
    Create {
        title: String,
        /// Make it a sub-page of this page
        #[arg(long, value_name = "PAGE")]
        under: Option<String>,
    },
    /// Append stdin to a page, after a blank line
    Append { page: String },
    /// Replace a page's markdown with stdin. A new first heading renames the page
    Edit {
        page: String,
        /// The hash from `read`. Fails with exit code 3 if the page changed since
        #[arg(long, value_name = "HASH")]
        if_match: String,
    },
    /// Move a page and its sub-pages under another page, or to the top level with /
    Move {
        page: String,
        /// The new parent page, or / for the top level
        #[arg(long, value_name = "PAGE")]
        to: String,
    },
    /// Show the branch, changed pages, private changes as a count, and any merge in progress
    Status,
    /// Commit every change through the app, which encrypts the private pages
    Commit {
        /// The commit message. Default: "Quick commit from Aether"
        #[arg(short, long)]
        message: Option<String>,
    },
    /// Pull, merge, and push through the app
    Sync {
        /// Finish a sync stopped on conflicts, once their markers are gone
        #[arg(long = "continue", conflicts_with = "abort")]
        resume: bool,
        /// Cancel a sync stopped on conflicts
        #[arg(long)]
        abort: bool,
    },
}

enum Failure {
    NotFound,
    Unavailable,
    Conflict,
    Invalid(String),
    Other(String),
    /// A sync stopped on conflicts, or handed to the app.
    Sync(Reply),
}

impl Failure {
    fn code(&self) -> &'static str {
        match self {
            Failure::NotFound => "not_found",
            Failure::Unavailable => "unavailable",
            Failure::Conflict => "conflict",
            Failure::Invalid(_) => "invalid",
            Failure::Other(_) => "error",
            Failure::Sync(reply) if reply.outcome == Outcome::HandedOff => "handed_off",
            Failure::Sync(_) => "merge_conflicts",
        }
    }

    fn exit_code(&self) -> u8 {
        match self {
            Failure::NotFound | Failure::Unavailable => 2,
            Failure::Conflict => 3,
            Failure::Invalid(_) | Failure::Other(_) => 1,
            Failure::Sync(reply) if reply.outcome == Outcome::HandedOff => 4,
            Failure::Sync(_) => 3,
        }
    }

    fn message(&self) -> String {
        match self {
            Failure::NotFound => "page not found".to_string(),
            Failure::Unavailable => "path unavailable".to_string(),
            Failure::Conflict => {
                "the page changed since it was read: read it again and redo the edit".to_string()
            }
            Failure::Invalid(message) | Failure::Other(message) => message.clone(),
            Failure::Sync(reply) => reply.message.clone(),
        }
    }
}

impl From<PageError> for Failure {
    fn from(e: PageError) -> Self {
        match e {
            PageError::NotFound => Failure::NotFound,
            PageError::Unavailable => Failure::Unavailable,
            PageError::Invalid(message) | PageError::Failed(message) => Failure::Other(message),
        }
    }
}

/// What a command prints: `json` with `--json`, else `text`.
struct Report {
    json: Value,
    text: String,
}

struct Workspace {
    root: PathBuf,
    ignored: Vec<String>,
    private: PrivateSet,
}

impl Workspace {
    fn open(flag: Option<PathBuf>) -> Result<Self, Failure> {
        let root = workspace_root(flag)?;
        let root = dunce::canonicalize(&root).unwrap_or(root);
        // Marks live at the workspace's root, so a folder inside one would show its private pages.
        if let Some(outer) = root
            .ancestors()
            .skip(1)
            .find(|d| vault::state_file(d).is_file())
        {
            return Err(Failure::Other(format!(
                "{} is inside the workspace {}: use that folder instead",
                root.display(),
                outer.display()
            )));
        }
        let ignored = settings::ignored_dirs(&root);
        let private = vault::current_private_set(&root, &ignored).map_err(Failure::Other)?;
        Ok(Workspace {
            root,
            ignored,
            private,
        })
    }

    /// Whether `id` is private, or reached through a symlink, which could
    /// lead to a private page here or in another workspace.
    fn is_private(&self, id: &str) -> bool {
        self.private.hides_page(&self.root, id)
    }

    fn check(&self, id: &str) -> Result<(), Failure> {
        paths::abs_path_from_id(&self.root, id).map_err(|e| Failure::Invalid(e.0))?;
        if !paths::spelled_as_on_disk(&self.root, &paths::page_file(id))
            || !paths::spelled_as_on_disk(&self.root, id)
        {
            return Err(Failure::NotFound);
        }
        if self.is_private(id) {
            return Err(Failure::Unavailable);
        }
        if paths::in_hidden_folder(&self.ignored, id) {
            return Err(Failure::NotFound);
        }
        Ok(())
    }

    fn read(&self, id: &str) -> Result<pages::Page, Failure> {
        self.check(id)?;
        Ok(pages::read(&self.root, &self.ignored, id)?)
    }

    /// Whether a new or renamed page may not take name `id`, nor pass over
    /// it to the next free name: it is private, under this spelling or the
    /// one the file system matches it to.
    fn forbids(&self, id: &str) -> bool {
        self.is_private(id) || self.is_private(&self.as_on_disk(id))
    }

    /// `id` respelled as the entries a case-insensitive file system matches
    /// it to, so a mark under another spelling still applies.
    fn as_on_disk(&self, id: &str) -> String {
        let mut dir = self.root.clone();
        let mut parts = Vec::new();
        for part in id.split('/') {
            let found = std::fs::read_dir(&dir).ok().and_then(|entries| {
                entries.flatten().find_map(|entry| {
                    let name = entry.file_name().into_string().ok()?;
                    let stem = paths::id_or_path(&name);
                    (stem.to_lowercase() == part.to_lowercase()).then(|| stem.to_string())
                })
            });
            let part = found.unwrap_or_else(|| part.to_string());
            dir.push(&part);
            parts.push(part);
        }
        parts.join("/")
    }

    fn save(&self, id: &str, content: &str) -> Result<Report, Failure> {
        let forbids = |id: &str| self.forbids(id);
        let saved = pages::save(&self.root, &self.ignored, Some(id), content, &forbids)?;
        Ok(written(&saved.page))
    }

    fn pages(&self) -> Vec<pages::PageMetadata> {
        let mut listed: Vec<_> = pages::list(&self.root, &self.ignored)
            .into_iter()
            .filter(|p| !self.is_private(&p.id))
            .collect();
        listed.sort_by(|a, b| a.id.cmp(&b.id));
        listed
    }
}

fn workspace_root(flag: Option<PathBuf>) -> Result<PathBuf, Failure> {
    if let Some(folder) = flag {
        return dunce::canonicalize(&folder)
            .ok()
            .filter(|f| f.is_dir())
            .ok_or_else(|| Failure::Other(format!("workspace not found: {}", folder.display())));
    }
    let cwd = std::env::current_dir().map_err(|e| Failure::Other(e.to_string()))?;
    if let Some(dir) = cwd.ancestors().find(|d| d.join(paths::APP_DIR).is_dir()) {
        return Ok(dir.to_path_buf());
    }
    app_workspace().ok_or_else(|| {
        Failure::Other(
            "no workspace: pass --workspace, run inside a workspace, or open one in the app"
                .to_string(),
        )
    })
}

/// The workspace open in the app.
fn app_workspace() -> Option<PathBuf> {
    let saved = workspace::load_config(&agent_git::app_data_dir()?).workspace?;
    let root = workspace::normalize_path(&saved).ok()?;
    root.is_dir().then_some(root)
}

fn hash(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn depth(id: &str) -> usize {
    id.matches('/').count()
}

fn list(workspace: &Workspace, under: Option<&str>) -> Result<Report, Failure> {
    let mut pages = workspace.pages();
    let base = match under {
        Some(id) => {
            workspace.read(id)?;
            pages.retain(|p| p.id.starts_with(&format!("{id}/")));
            depth(id) + 1
        }
        None => 0,
    };
    let text = pages
        .iter()
        .map(|p| {
            let indent = "  ".repeat(depth(&p.id) - base);
            format!("{indent}{}  ({})\n", p.title, p.id)
        })
        .collect();
    let json = json!({
        "pages": pages
            .iter()
            .map(|p| json!({ "id": p.id, "title": p.title }))
            .collect::<Vec<_>>(),
    });
    Ok(Report { json, text })
}

fn snippet(line: &str, query: &str) -> String {
    const MAX: usize = 200;
    let chars: Vec<char> = line.chars().collect();
    if chars.len() <= MAX {
        return line.to_string();
    }
    let lower = line.to_lowercase();
    let at = lower
        .find(&query.to_lowercase())
        .map_or(0, |byte| lower[..byte].chars().count());
    let start = at.saturating_sub(MAX / 4).min(chars.len() - MAX);
    let mut out: String = chars[start..start + MAX].iter().collect();
    if start > 0 {
        out.insert_str(0, "...");
    }
    if start + MAX < chars.len() {
        out.push_str("...");
    }
    out
}

fn search(workspace: &Workspace, query: &str, limit: usize) -> Report {
    let mut results = pages::search(&workspace.root, &workspace.ignored, None, query, usize::MAX);
    results.retain(|r| !workspace.is_private(&r.id));
    results.truncate(limit);
    let results: Vec<_> = results
        .into_iter()
        .map(|r| (r.id, r.title, snippet(&r.preview, query)))
        .collect();
    let text = results
        .iter()
        .map(|(id, title, snippet)| format!("{title}  ({id})\n    {snippet}\n"))
        .collect();
    let json = json!({
        "results": results
            .iter()
            .map(|(id, title, snippet)| json!({ "id": id, "title": title, "snippet": snippet }))
            .collect::<Vec<_>>(),
    });
    Report { json, text }
}

fn read(workspace: &Workspace, id: &str) -> Result<Report, Failure> {
    let page = workspace.read(id)?;
    let hash = hash(&page.content);
    let sub_pages: Vec<String> = workspace
        .pages()
        .into_iter()
        .filter(|p| parent_of(&p.id) == id)
        .map(|p| p.id)
        .collect();
    let text = format!(
        "id: {}\ntitle: {}\nhash: {hash}\nsub-pages: {}\n\n{}",
        page.id,
        page.title,
        sub_pages.join(", "),
        page.content
    );
    let json = json!({
        "id": page.id,
        "title": page.title,
        "hash": hash,
        "markdown": page.content,
        "subPages": sub_pages,
    });
    Ok(Report { json, text })
}

fn written(page: &pages::Page) -> Report {
    let hash = hash(&page.content);
    Report {
        text: format!("{}\nhash: {hash}\n", page.id),
        json: json!({ "id": page.id, "hash": hash }),
    }
}

/// How long stdin may stay open with nothing on it. Some agent shells leave
/// it open and never write, and reading would wait forever.
const STDIN_WAIT: Duration = Duration::from_secs(5);

fn stdin() -> Result<String, Failure> {
    use std::io::{IsTerminal, Read};
    if std::io::stdin().is_terminal() {
        return Ok(String::new());
    }
    let (started, first_read) = std::sync::mpsc::channel();
    let reader = std::thread::spawn(move || {
        let mut stdin = std::io::stdin().lock();
        let mut bytes = Vec::new();
        let first = stdin.by_ref().take(1).read_to_end(&mut bytes);
        let _ = started.send(());
        first
            .and_then(|_| stdin.read_to_end(&mut bytes))
            .map(|_| bytes)
    });
    if first_read.recv_timeout(STDIN_WAIT).is_err() {
        return Err(Failure::Invalid(format!(
            "nothing arrived on stdin in {} seconds: pipe the markdown in, or for a page with no body use < /dev/null",
            STDIN_WAIT.as_secs()
        )));
    }
    let bytes = reader
        .join()
        .map_err(|_| Failure::Other("could not read stdin".to_string()))?
        .map_err(|e| Failure::Other(format!("could not read stdin: {e}")))?;
    String::from_utf8(bytes)
        .map_err(|_| Failure::Other("could not read stdin: it is not UTF-8".to_string()))
}

fn required_stdin() -> Result<String, Failure> {
    let text = stdin()?;
    if text.is_empty() {
        return Err(Failure::Invalid("pipe the markdown on stdin".to_string()));
    }
    Ok(text)
}

fn with_newline(text: &str) -> String {
    format!("{}\n", text.trim_end_matches(['\n', '\r']))
}

fn create(workspace: &Workspace, title: &str, under: Option<&str>) -> Result<Report, Failure> {
    if let Some(parent) = under {
        workspace.read(parent)?;
    }
    let body = stdin()?;
    let forbids = |id: &str| workspace.forbids(id);
    let page = pages::create(
        &workspace.root,
        &workspace.ignored,
        under,
        title,
        &body,
        &forbids,
    )?;
    Ok(written(&page))
}

fn append(workspace: &Workspace, id: &str) -> Result<Report, Failure> {
    let text = required_stdin()?;
    let page = workspace.read(id)?;
    let content = format!(
        "{}\n\n{}",
        page.content.trim_end_matches(['\n', '\r']),
        with_newline(&text)
    );
    workspace.save(id, &content)
}

fn edit(workspace: &Workspace, id: &str, if_match: &str) -> Result<Report, Failure> {
    let content = required_stdin()?;
    let page = workspace.read(id)?;
    if hash(&page.content) != if_match {
        return Err(Failure::Conflict);
    }
    workspace.save(id, &content)
}

fn move_page(workspace: &Workspace, id: &str, to: &str) -> Result<Report, Failure> {
    workspace.read(id)?;
    let target = if to == "/" {
        ""
    } else {
        workspace.read(to)?;
        to
    };
    let forbids = |id: &str| workspace.forbids(id);
    let (new_id, _) = pages::move_page(&workspace.root, &workspace.ignored, id, target, &forbids)?;
    Ok(Report {
        text: format!("{new_id}\n"),
        json: json!({ "id": new_id }),
    })
}

fn check(workspace: &Workspace) -> Result<Report, Failure> {
    let mut problems: Vec<(String, &str, String)> = Vec::new();
    for page in workspace.pages() {
        let path = paths::page_file(&page.id);
        // A bare page has no file to check.
        let Ok(markdown) = std::fs::read_to_string(paths::abs_path(&workspace.root, &path)) else {
            continue;
        };
        for target in relink::linked_paths(&markdown, &path) {
            if !workspace.private.contains(&target)
                && !paths::abs_path(&workspace.root, &target).exists()
            {
                problems.push((
                    page.id.clone(),
                    "broken_link",
                    format!("links to {target}, which does not exist"),
                ));
            }
        }
        if let Some(line) = aether_lib::git::conflict_markers::first_outside_code(&markdown) {
            problems.push((
                page.id.clone(),
                "conflict_markers",
                format!("has a git conflict marker on line {line}"),
            ));
        }
        if workspace.private.linked_from_public(&path) {
            problems.push((
                page.id.clone(),
                "links_to_unavailable_page",
                "links to an unavailable page".to_string(),
            ));
        }
        if !pages::follows_title(&workspace.root, &workspace.ignored, &page.id, &markdown)? {
            problems.push((
                page.id.clone(),
                "title_mismatch",
                format!(
                    "the first heading is \"{}\", so the app renames the page on its next save",
                    pages::text::extract_title(&markdown)
                ),
            ));
        }
    }
    let text = if problems.is_empty() {
        "no problems\n".to_string()
    } else {
        problems
            .iter()
            .map(|(id, _, message)| format!("{id}: {message}\n"))
            .collect()
    };
    let json = json!({
        "problems": problems
            .iter()
            .map(|(id, kind, message)| json!({ "id": id, "kind": kind, "message": message }))
            .collect::<Vec<_>>(),
    });
    Ok(Report { json, text })
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

fn status(workspace: &Workspace) -> Result<Report, Failure> {
    // The app may be committing: a status that refreshed the index could get in its way.
    std::env::set_var("GIT_OPTIONAL_LOCKS", "0");
    let status = agent_git::status(&workspace.root, &workspace.ignored).map_err(Failure::Other)?;
    let mut lines = vec![match (&status.branch, status.ahead, status.behind) {
        (Some(branch), Some(ahead), Some(behind)) => {
            format!("on {branch}, {ahead} ahead and {behind} behind")
        }
        (Some(branch), _, _) => format!("on {branch}, with no upstream"),
        (None, _, _) => "on no branch".to_string(),
    }];
    if !status.changed_pages.is_empty() {
        lines.push(format!(
            "changed pages: {}",
            status.changed_pages.join(", ")
        ));
    }
    if status.other_changes > 0 {
        lines.push(plural(
            status.other_changes,
            "other changed file",
            "other changed files",
        ));
    }
    if status.private_changes > 0 {
        lines.push(plural(
            status.private_changes,
            "private change",
            "private changes",
        ));
    }
    if status.merge_in_progress {
        lines.push("a sync is stopped on conflicts: fix them, then run aether sync --continue, or aether sync --abort".to_string());
    }
    if status.sync_blocked {
        lines.push(
            "sync waits until the private changes are committed: run aether commit".to_string(),
        );
    }
    let json = serde_json::to_value(&status).map_err(|e| Failure::Other(e.to_string()))?;
    Ok(Report {
        json,
        text: lines.iter().map(|line| format!("{line}\n")).collect(),
    })
}

/// The app's executable, next to the real CLI binary (inside the bundle on
/// macOS) whatever symlink on PATH started it, or named by the file beside a copy.
fn app_executable() -> Result<PathBuf, Failure> {
    let cli = std::env::current_exe()
        .and_then(|exe| exe.canonicalize())
        .map_err(|e| Failure::Other(format!("could not find the aether binary: {e}")))?;
    let names: &[&str] = if cfg!(windows) {
        &["Aether.exe"]
    } else {
        &["Aether", "aether"]
    };
    let dir = cli.parent().unwrap_or(Path::new(""));
    // A copied CLI (the Windows install) finds the app through the file beside it.
    let named = std::fs::read_to_string(dir.join(install::APP_PATH_FILE))
        .ok()
        .map(PathBuf::from);
    names
        .iter()
        .map(|name| dir.join(name))
        .chain(named)
        .find(|app| app.is_file() && app.canonicalize().is_ok_and(|a| a != cli))
        .ok_or_else(|| {
            Failure::Other(format!(
                "could not find the Aether app in {}",
                dir.display()
            ))
        })
}

fn open(path: Option<&Path>) -> Result<Report, Failure> {
    let path = path
        .map(|p| {
            dunce::canonicalize(p)
                .map_err(|_| Failure::Invalid(format!("no such file or folder: {}", p.display())))
        })
        .transpose()?;
    spawn_app(path.iter().map(|p| p.as_os_str()))?;
    let opened = path.as_deref().map(|p| p.display().to_string());
    Ok(Report {
        text: opened
            .as_ref()
            .map_or(String::new(), |p| format!("opening {p}\n")),
        json: json!({ "opened": opened }),
    })
}

/// Starts the app with `args`, detached from this terminal. A running app
/// gets them through its single-instance handler.
fn spawn_app<I: AsRef<std::ffi::OsStr>>(args: impl IntoIterator<Item = I>) -> Result<(), Failure> {
    let mut app = std::process::Command::new(app_executable()?);
    app.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut app, 0);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        app.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    app.spawn()
        .map(drop)
        .map_err(|e| Failure::Other(format!("could not start the Aether app: {e}")))
}

/// Sends `action` to the app, which holds the key that private pages
/// need, and waits for its reply.
fn ask_app(
    workspace: &Workspace,
    action: Action,
    message: Option<String>,
) -> Result<Report, Failure> {
    let request = Request {
        workspace: workspace.root.clone(),
        action,
        message,
    };
    let reply = agent_git::ask(&request, |args| spawn_app(args).map_err(|f| f.message()))
        .map_err(Failure::Other)?;
    match reply {
        Reply {
            outcome: Outcome::Ok,
            message,
            ..
        } => Ok(Report {
            text: format!("{message}\n"),
            json: json!({ "message": message }),
        }),
        Reply {
            outcome: Outcome::Error,
            message,
            ..
        } => Err(Failure::Other(message)),
        reply => Err(Failure::Sync(reply)),
    }
}

/// `aether <path>`: opens `path` when it exists. Anything else is a typo'd command.
fn open_bare(args: &[OsString]) -> Result<Report, Failure> {
    let [path] = args else {
        let first = args
            .first()
            .map(|a| a.to_string_lossy())
            .unwrap_or_default();
        return Err(Failure::Invalid(format!(
            "unknown command: {first} (see aether --help)"
        )));
    };
    let path = Path::new(path);
    if !path.exists() {
        return Err(Failure::Invalid(format!(
            "unknown command or path: {} (see aether --help)",
            path.display()
        )));
    }
    open(Some(path))
}

fn run(cli: Cli) -> Result<Report, Failure> {
    let command = match cli.command {
        None => return open(None),
        Some(Command::Open { path }) => return open(Some(&path)),
        Some(Command::Path(args)) => return open_bare(&args),
        Some(Command::Page(command)) => command,
    };
    let workspace = Workspace::open(cli.workspace)?;
    let result = match command {
        PageCommand::List { under } => list(&workspace, under.as_deref()),
        PageCommand::Search { query, limit } => Ok(search(&workspace, &query.join(" "), limit)),
        PageCommand::Read { page } => read(&workspace, &page),
        PageCommand::Check => check(&workspace),
        PageCommand::Create { title, under } => create(&workspace, &title, under.as_deref()),
        PageCommand::Append { page } => append(&workspace, &page),
        PageCommand::Edit { page, if_match } => edit(&workspace, &page, &if_match),
        PageCommand::Move { page, to } => move_page(&workspace, &page, &to),
        PageCommand::Status => status(&workspace),
        PageCommand::Commit { message } => ask_app(&workspace, Action::Commit, message),
        PageCommand::Sync { resume, abort } => {
            let action = match (resume, abort) {
                (true, _) => Action::SyncContinue,
                (_, true) => Action::SyncAbort,
                _ => Action::Sync,
            };
            ask_app(&workspace, action, None)
        }
    };
    result.map_err(|failure| withhold_private(&workspace, failure))
}

/// `failure` with its message withheld when it names a private page or
/// file, as git's errors from the vault can. Page commands refuse private
/// pages, so the names after the command cover the ones before it.
fn withhold_private(workspace: &Workspace, failure: Failure) -> Failure {
    let Failure::Other(message) = failure else {
        return failure;
    };
    let names = vault::private_names(&workspace.root, &workspace.ignored);
    if agent_git::names_private(&message, &[names]) {
        Failure::Other(
            "Aether could not finish this, for a reason that names a private page. \
             Do it in the app to see why."
                .to_string(),
        )
    } else {
        Failure::Other(message)
    }
}

fn fail(failure: &Failure, as_json: bool) -> ExitCode {
    eprintln!("aether: {}", failure.message());
    let mut error = json!({ "code": failure.code(), "message": failure.message() });
    if let Failure::Sync(reply) = failure {
        for conflict in &reply.conflicts {
            match &conflict.page {
                Some(page) => eprintln!("  {page} ({})", conflict.path),
                None => eprintln!("  {}", conflict.path),
            }
        }
        error["conflicts"] = json!(reply.conflicts);
        error["privateConflicts"] = json!(reply.private_conflicts);
    }
    if as_json {
        println!("{}", json!({ "error": error }));
    }
    ExitCode::from(failure.exit_code())
}

pub(crate) fn main() -> ExitCode {
    let cli = match Cli::try_parse() {
        Ok(cli) => cli,
        Err(e) if !e.use_stderr() => {
            // --help and --version
            let _ = e.print();
            return ExitCode::SUCCESS;
        }
        Err(e) => {
            // clap exits 2 on usage errors, which means "not found" here.
            let as_json = std::env::args().any(|a| a == "--json");
            if !as_json {
                let _ = e.print();
                return ExitCode::from(1);
            }
            let rendered = e.render().to_string();
            let first = rendered.lines().next().unwrap_or_default();
            let message = first.strip_prefix("error: ").unwrap_or(first).to_string();
            return fail(&Failure::Invalid(message), true);
        }
    };
    let as_json = cli.json;
    match run(cli) {
        Ok(report) if as_json => {
            println!("{}", report.json);
            ExitCode::SUCCESS
        }
        Ok(report) => {
            print!("{}", report.text);
            ExitCode::SUCCESS
        }
        Err(failure) => fail(&failure, as_json),
    }
}
