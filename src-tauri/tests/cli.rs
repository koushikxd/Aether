use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tempfile::TempDir;

#[cfg(unix)]
use aether_lib::agent_git::{self, Action, Conflict, Outcome, Reply};

struct Output {
    stdout: String,
    stderr: String,
    code: i32,
}

struct Cli {
    name: String,
    home: TempDir,
    cwd: PathBuf,
    env: Vec<(&'static str, String)>,
    transcript: String,
}

impl Cli {
    fn new(name: &str) -> Self {
        let home = TempDir::new().expect("create temp home");
        let cwd = home.path().to_path_buf();
        Self {
            name: name.to_string(),
            home,
            cwd,
            env: Vec::new(),
            transcript: String::new(),
        }
    }

    fn run(&mut self, args: &[&str]) -> Output {
        self.run_with(args, None)
    }

    fn run_with(&mut self, args: &[&str], stdin: Option<&str>) -> Output {
        self.run_program_with(Path::new(env!("CARGO_BIN_EXE_aether-cli")), args, stdin)
    }

    #[cfg(unix)]
    fn run_program(&mut self, program: &Path, args: &[&str]) -> Output {
        self.run_program_with(program, args, None)
    }

    fn run_program_with(&mut self, program: &Path, args: &[&str], stdin: Option<&str>) -> Output {
        let home = self.home.path();
        let mut child = Command::new(program)
            .args(args)
            .current_dir(&self.cwd)
            .env("HOME", home)
            .env("XDG_DATA_HOME", home.join(".local/share"))
            .envs(self.env.iter().map(|(k, v)| (k, v)))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("run aether-cli");
        {
            let mut pipe = child.stdin.take().expect("stdin pipe");
            if let Some(text) = stdin {
                pipe.write_all(text.as_bytes()).expect("write stdin");
            }
        }
        let out = child.wait_with_output().expect("wait for aether-cli");
        self.record(args, stdin.unwrap_or(""), out)
    }

    fn run_with_idle_stdin(&mut self, args: &[&str]) -> Output {
        let home = self.home.path();
        let mut child = Command::new(env!("CARGO_BIN_EXE_aether-cli"))
            .args(args)
            .current_dir(&self.cwd)
            .env("HOME", home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("run aether-cli");
        let _idle = child.stdin.take();
        let deadline = Instant::now() + Duration::from_secs(30);
        while child.try_wait().expect("poll aether-cli").is_none() {
            if Instant::now() > deadline {
                child.kill().expect("kill aether-cli");
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let out = child.wait_with_output().expect("wait for aether-cli");
        self.record(args, "(open, nothing written)", out)
    }

    fn record(&mut self, args: &[&str], stdin: &str, out: std::process::Output) -> Output {
        let output = Output {
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
            code: out.status.code().unwrap_or(-1),
        };
        self.transcript.push_str(&format!(
            "$ aether {}\n--- cwd\n{}\n--- stdin\n{}\n--- stdout\n{}\n--- stderr\n{}\n--- exit {}\n\n",
            args.join(" "),
            self.cwd.display(),
            stdin,
            output.stdout,
            output.stderr,
            output.code
        ));
        output
    }
}

impl Drop for Cli {
    fn drop(&mut self) {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-results/cli");
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join(format!("{}.txt", self.name)), &self.transcript);
    }
}

#[test]
fn help_prints_usage() {
    let mut cli = Cli::new("help_prints_usage");
    let out = cli.run(&["--help"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert!(
        out.stdout.contains("Usage: aether") && !out.stdout.contains("aether-cli"),
        "{}",
        out.stdout
    );
}

fn workspace_with(files: &[(&str, &str)]) -> TempDir {
    let dir = TempDir::new().expect("create workspace");
    let status = Command::new("git")
        .args(["init", "-q"])
        .current_dir(dir.path())
        .status()
        .expect("run git init");
    assert!(status.success());
    std::fs::create_dir_all(dir.path().join(".aether")).expect("create .aether");
    for (rel, content) in files {
        write(dir.path(), rel, content);
    }
    dir
}

fn write(root: &Path, rel: &str, content: &str) {
    let path = root.join(rel);
    std::fs::create_dir_all(path.parent().expect("parent")).expect("create parent dirs");
    std::fs::write(path, content).expect("write file");
}

fn mark_private(root: &Path, ids: &[&str]) {
    let marks = serde_json::json!({ "marks": ids });
    write(root, ".git/aether-vault.json", &marks.to_string());
}

fn json(out: &Output) -> serde_json::Value {
    serde_json::from_str(&out.stdout).unwrap_or_else(|e| {
        panic!(
            "stdout is not JSON ({e}): {}\nstderr: {}",
            out.stdout, out.stderr
        )
    })
}

fn ids(value: &serde_json::Value, key: &str) -> Vec<String> {
    value[key]
        .as_array()
        .unwrap_or_else(|| panic!("no {key} array in {value}"))
        .iter()
        .map(|p| p["id"].as_str().expect("id").to_string())
        .collect()
}

fn sha256_hex(text: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

const PRIVATE_FIXTURE: &[(&str, &str)] = &[
    ("Public.md", "# Public\n\nzebra in the open\n"),
    ("Public/Sub.md", "# Sub\n\nzebra below\n"),
    ("Public/Hidden.md", "# Hidden\n\nzebra hidden\n"),
    ("Secret.md", "# Secret\n\nzebra secret\n"),
    ("Secret/Child.md", "# Child\n\nzebra child\n"),
];

fn private_fixture() -> TempDir {
    let workspace = workspace_with(PRIVATE_FIXTURE);
    mark_private(workspace.path(), &["Secret", "Public/Hidden"]);
    workspace
}

#[test]
fn list_and_search_leave_out_private_pages_and_their_sub_pages() {
    let mut cli = Cli::new("list_and_search_leave_out_private_pages_and_their_sub_pages");
    let workspace = private_fixture();
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "list"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(ids(&json(&out), "pages"), ["Public", "Public/Sub"]);

    let out = cli.run(&["--workspace", folder, "list"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert!(out.stdout.contains("Public/Sub"), "{}", out.stdout);

    let out = cli.run(&["--workspace", folder, "--json", "search", "zebra"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    let mut found = ids(&json(&out), "results");
    found.sort();
    assert_eq!(found, ["Public", "Public/Sub"]);

    let out = cli.run(&["--workspace", folder, "search", "zebra"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    for hidden in ["Secret", "Child", "Hidden", "secret"] {
        assert!(
            !out.stdout.contains(hidden),
            "{hidden} leaked: {}",
            out.stdout
        );
    }
}

#[test]
fn reading_a_private_page_exits_2_without_naming_it() {
    let mut cli = Cli::new("reading_a_private_page_exits_2_without_naming_it");
    let workspace = private_fixture();
    let folder = workspace.path().to_str().expect("utf-8 path");

    for id in ["Secret", "Secret/Child", "Public/Hidden"] {
        let out = cli.run(&["--workspace", folder, "read", id]);
        assert_eq!(out.code, 2, "{id}: {}", out.stderr);
        assert!(out.stdout.is_empty(), "{}", out.stdout);
        assert!(out.stderr.contains("path unavailable"), "{}", out.stderr);
        assert!(!out.stderr.contains(id), "{}", out.stderr);

        let out = cli.run(&["--workspace", folder, "--json", "read", id]);
        assert_eq!(out.code, 2);
        assert_eq!(json(&out)["error"]["code"], "unavailable");
        assert!(!out.stdout.contains(id), "{}", out.stdout);
    }

    let out = cli.run(&["--workspace", folder, "--json", "list", "--under", "Secret"]);
    assert_eq!(out.code, 2);
    assert!(!out.stdout.contains("Child"), "{}", out.stdout);
}

#[test]
fn a_private_page_stays_unreadable_by_another_spelling_a_sub_folder_or_damaged_marks() {
    let mut cli = Cli::new(
        "a_private_page_stays_unreadable_by_another_spelling_a_sub_folder_or_damaged_marks",
    );
    let workspace = private_fixture();
    let folder = workspace.path().to_str().expect("utf-8 path");
    let private_text = ["zebra secret", "zebra child", "zebra hidden"];
    let shows_private = |out: &Output| private_text.iter().any(|t| out.stdout.contains(t));

    for id in [
        "secret",
        "SECRET/Child",
        "Public//Hidden",
        "Public/./Hidden",
        "./Secret",
    ] {
        let out = cli.run(&["--workspace", folder, "--json", "read", id]);
        assert_ne!(out.code, 0, "{id}: {}", out.stdout);
        assert!(!shows_private(&out), "{id}: {}", out.stdout);
    }

    let public = workspace.path().join("Public");
    let public = public.to_str().expect("utf-8 path");
    for args in [vec!["read", "Hidden"], vec!["list"]] {
        let out = cli.run(&[&["--workspace", public, "--json"], &args[..]].concat());
        assert_ne!(out.code, 0, "{args:?}: {}", out.stdout);
        assert!(!out.stdout.contains("Hidden"), "{args:?}: {}", out.stdout);
        let error = json(&out);
        let message = error["error"]["message"].as_str().expect("error message");
        assert!(!message.contains(r"\\?\"), "{message}");
    }

    std::fs::write(
        workspace.path().join(".git/aether-vault.json"),
        [0xff, 0xfe],
    )
    .expect("damage the marks");
    for args in [vec!["read", "Secret"], vec!["list"]] {
        let out = cli.run(&[&["--workspace", folder, "--json"], &args[..]].concat());
        assert_eq!(out.code, 1, "{args:?}: {}", out.stdout);
        assert!(!out.stdout.contains("Secret"), "{args:?}: {}", out.stdout);
    }
}

#[cfg(unix)]
#[test]
fn a_symlinked_page_or_a_nested_workspace_reaches_nothing_private() {
    use std::os::unix::fs::symlink;
    let mut cli = Cli::new("a_symlinked_page_or_a_nested_workspace_reaches_nothing_private");
    let workspace = private_fixture();
    let folder = workspace.path().to_str().expect("utf-8 path");
    symlink(
        workspace.path().join("Secret.md"),
        workspace.path().join("Alias.md"),
    )
    .expect("link page");
    symlink(
        workspace.path().join("Secret"),
        workspace.path().join("Linked"),
    )
    .expect("link folder");
    let other = private_fixture();
    symlink(
        other.path().join("Secret.md"),
        workspace.path().join("Elsewhere.md"),
    )
    .expect("link out");

    for args in [
        vec!["list"],
        vec!["search", "zebra"],
        vec!["read", "Alias"],
        vec!["read", "Linked/Child"],
        vec!["read", "Elsewhere"],
    ] {
        let out = cli.run(&[&["--workspace", folder, "--json"], &args[..]].concat());
        assert!(
            !out.stdout.contains("zebra secret"),
            "{args:?}: {}",
            out.stdout
        );
        assert!(
            !out.stdout.contains("zebra child"),
            "{args:?}: {}",
            out.stdout
        );
        assert!(!out.stdout.contains("Alias"), "{args:?}: {}", out.stdout);
        assert!(!out.stdout.contains("Linked"), "{args:?}: {}", out.stdout);
        assert!(
            !out.stdout.contains("Elsewhere"),
            "{args:?}: {}",
            out.stdout
        );
    }

    std::fs::create_dir_all(workspace.path().join("Public/.aether")).expect("nested .aether");
    cli.cwd = workspace.path().join("Public");
    let out = cli.run(&["--json", "read", "Hidden"]);
    assert_ne!(out.code, 0, "{}", out.stdout);
    assert!(!out.stdout.contains("zebra hidden"), "{}", out.stdout);
}

#[test]
fn names_that_differ_only_by_case_create_and_rename_as_usual() {
    let mut cli = Cli::new("names_that_differ_only_by_case_create_and_rename_as_usual");
    let workspace = workspace_with(&[("Page.md", "# Page\n"), ("Other.md", "# Other\n")]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run_with(
        &["--workspace", folder, "--json", "create", "page"],
        Some("Body"),
    );
    assert_eq!(out.code, 0, "{}", out.stdout);

    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "edit",
            "Other",
            "--if-match",
            &sha256_hex("# Other\n"),
        ],
        Some("# other\n"),
    );
    assert_eq!(out.code, 0, "{}", out.stdout);
    assert_eq!(json(&out)["id"], "other");
}

#[test]
fn creating_a_name_that_differs_from_a_private_page_only_by_case_is_unavailable() {
    let mut cli =
        Cli::new("creating_a_name_that_differs_from_a_private_page_only_by_case_is_unavailable");
    let workspace = private_fixture();
    let folder = workspace.path().to_str().expect("utf-8 path");

    for args in [
        vec!["create", "secret"],
        vec!["create", "HIDDEN", "--under", "Public"],
    ] {
        let out = cli.run_with(
            &[&["--workspace", folder, "--json"], &args[..]].concat(),
            Some("x"),
        );
        assert_eq!(out.code, 2, "{args:?}: {}", out.stdout);
        assert_eq!(json(&out)["error"]["code"], "unavailable");
    }
}

#[test]
fn a_workspace_whose_git_is_a_pointer_file_still_works() {
    let mut cli = Cli::new("a_workspace_whose_git_is_a_pointer_file_still_works");
    let workspace = TempDir::new().expect("create workspace");
    write(
        workspace.path(),
        ".git",
        "gitdir: /elsewhere/.git/worktrees/notes\n",
    );
    write(workspace.path(), "Page.md", "# Page\n");
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "list"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(ids(&json(&out), "pages"), ["Page"]);
}

#[test]
fn an_edit_whose_heading_cannot_name_a_page_leaves_the_file_alone() {
    let mut cli = Cli::new("an_edit_whose_heading_cannot_name_a_page_leaves_the_file_alone");
    let workspace = workspace_with(&[("Page.md", "# Page\n")]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "edit",
            "Page",
            "--if-match",
            &sha256_hex("# Page\n"),
        ],
        Some("# ..\n\nnew\n"),
    );
    assert_ne!(out.code, 0, "{}", out.stdout);
    assert_eq!(read(workspace.path(), "Page.md"), "# Page\n");
}

#[test]
fn read_returns_markdown_hash_title_and_public_sub_pages() {
    let mut cli = Cli::new("read_returns_markdown_hash_title_and_public_sub_pages");
    let workspace = private_fixture();
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "read", "Public"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    let page = json(&out);
    assert_eq!(page["id"], "Public");
    assert_eq!(page["title"], "Public");
    assert_eq!(page["markdown"], PRIVATE_FIXTURE[0].1);
    assert_eq!(page["hash"], sha256_hex(PRIVATE_FIXTURE[0].1));
    assert_eq!(page["subPages"], serde_json::json!(["Public/Sub"]));

    let out = cli.run(&["--workspace", folder, "--json", "list", "--under", "Public"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(ids(&json(&out), "pages"), ["Public/Sub"]);

    let out = cli.run(&["--workspace", folder, "--json", "read", "Missing"]);
    assert_eq!(out.code, 2);
    assert_eq!(json(&out)["error"]["code"], "not_found");

    let out = cli.run(&["--workspace", folder, "--json", "read", "../outside"]);
    assert_eq!(out.code, 1);
    assert_eq!(json(&out)["error"]["code"], "invalid");
}

#[test]
fn search_ranks_title_matches_first_and_shows_the_matching_line() {
    let mut cli = Cli::new("search_ranks_title_matches_first_and_shows_the_matching_line");
    let workspace = workspace_with(&[
        ("Body.md", "# Body\n\nIntro.\n\nThe Roadmap is here.\n"),
        ("Roadmap.md", "# Roadmap\n\nPlans.\n"),
        ("Other.md", "# Other\n\nroadmap again\n"),
    ]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "search", "roadmap"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    let results = json(&out);
    assert_eq!(ids(&results, "results")[0], "Roadmap");
    let body = results["results"]
        .as_array()
        .expect("results")
        .iter()
        .find(|r| r["id"] == "Body")
        .expect("Body result");
    assert_eq!(body["snippet"], "The Roadmap is here.");

    let out = cli.run(&[
        "--workspace",
        folder,
        "--json",
        "search",
        "roadmap",
        "--limit",
        "1",
    ]);
    assert_eq!(ids(&json(&out), "results"), ["Roadmap"]);
}

#[test]
#[cfg_attr(
    windows,
    ignore = "Windows finds the app config through the OS, which a test cannot point at a temp home"
)]
fn the_workspace_comes_from_the_flag_then_the_cwd_then_the_app_config() {
    let mut cli = Cli::new("the_workspace_comes_from_the_flag_then_the_cwd_then_the_app_config");
    let flag = workspace_with(&[("FromFlag.md", "# FromFlag\n")]);
    let cwd = workspace_with(&[("FromCwd.md", "# FromCwd\n"), ("Deep/Page.md", "# Page\n")]);
    let config = workspace_with(&[("FromConfig.md", "# FromConfig\n")]);

    let app_config = serde_json::json!({ "workspace": config.path() });
    write(&app_data(&cli), "config.json", &app_config.to_string());

    let out = cli.run(&["--json", "list"]);
    assert_eq!(ids(&json(&out), "pages"), ["FromConfig"], "{}", out.stderr);

    cli.cwd = cwd.path().join("Deep");
    let out = cli.run(&["--json", "list"]);
    assert_eq!(
        ids(&json(&out), "pages"),
        ["Deep", "Deep/Page", "FromCwd"],
        "{}",
        out.stderr
    );

    let flag_path = flag.path().to_str().expect("utf-8 path");
    let out = cli.run(&["--workspace", flag_path, "--json", "list"]);
    assert_eq!(ids(&json(&out), "pages"), ["FromFlag"], "{}", out.stderr);
}

#[test]
#[cfg_attr(
    windows,
    ignore = "Windows finds the app config through the OS, which a test cannot point at a temp home"
)]
fn no_workspace_is_an_error() {
    let mut cli = Cli::new("no_workspace_is_an_error");
    let out = cli.run(&["--json", "list"]);
    assert_eq!(out.code, 1);
    assert_eq!(json(&out)["error"]["code"], "error");
}

#[test]
fn app_and_ignored_folders_never_hold_pages() {
    let mut cli = Cli::new("app_and_ignored_folders_never_hold_pages");
    let defaults = workspace_with(&[
        ("Page.md", "# Page\n\nneedle\n"),
        ("node_modules/Dep.md", "# Dep\n\nneedle\n"),
        ("assets/Asset.md", "# Asset\n\nneedle\n"),
        (".trash/Gone.md", "# Gone\n\nneedle\n"),
        (".aether/Inner.md", "# Inner\n\nneedle\n"),
    ]);
    let custom = workspace_with(&[
        ("Page.md", "# Page\n\nneedle\n"),
        ("drafts/Draft.md", "# Draft\n\nneedle\n"),
        ("node_modules/Dep.md", "# Dep\n\nneedle\n"),
        (
            ".aether/settings.json",
            r#"{"theme":{"mode":"system"},"ignoredPatterns":["drafts"]}"#,
        ),
    ]);

    for (workspace, expected) in [
        (&defaults, vec!["Page"]),
        (&custom, vec!["Page", "node_modules", "node_modules/Dep"]),
    ] {
        let folder = workspace.path().to_str().expect("utf-8 path");
        let out = cli.run(&["--workspace", folder, "--json", "list"]);
        assert_eq!(ids(&json(&out), "pages"), expected, "{}", out.stderr);
        let out = cli.run(&["--workspace", folder, "--json", "search", "needle"]);
        let mut found = ids(&json(&out), "results");
        found.sort();
        let expected: Vec<&str> = expected
            .into_iter()
            .filter(|id| *id != "node_modules")
            .collect();
        assert_eq!(found, expected);
    }
}

fn read(root: &Path, rel: &str) -> String {
    std::fs::read_to_string(root.join(rel)).expect("read file")
}

fn tree(root: &Path) -> Vec<String> {
    let mut files: Vec<String> = walkdir::WalkDir::new(root)
        .into_iter()
        .filter_entry(|e| e.file_name() != ".git")
        .flatten()
        .filter(|e| e.file_type().is_file())
        .map(|e| {
            let rel = e.path().strip_prefix(root).expect("inside root");
            rel.to_string_lossy().replace('\\', "/")
        })
        .collect();
    files.sort();
    files
}

fn marks(root: &Path) -> serde_json::Value {
    let local: serde_json::Value =
        serde_json::from_str(&read(root, ".git/aether-vault.json")).expect("vault state");
    local["marks"].clone()
}

#[test]
fn create_writes_a_page_at_the_root_or_under_a_parent() {
    let mut cli = Cli::new("create_writes_a_page_at_the_root_or_under_a_parent");
    let workspace = workspace_with(&[("Parent.md", "# Parent\n")]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run_with(
        &["--workspace", folder, "--json", "create", "My Page"],
        Some("Hello"),
    );
    assert_eq!(out.code, 0, "{}", out.stderr);
    let created = json(&out);
    assert_eq!(created["id"], "My Page");
    assert_eq!(read(workspace.path(), "My Page.md"), "# My Page\n\nHello\n");
    assert_eq!(created["hash"], sha256_hex("# My Page\n\nHello\n"));

    let out = cli.run(&["--workspace", folder, "--json", "create", "My Page"]);
    assert_eq!(json(&out)["id"], "My Page-1", "{}", out.stderr);
    assert_eq!(read(workspace.path(), "My Page-1.md"), "# My Page\n");

    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "create",
            "Child",
            "--under",
            "Parent",
        ],
        Some("Body\n"),
    );
    assert_eq!(json(&out)["id"], "Parent/Child", "{}", out.stderr);
    assert!(workspace.path().join("Parent").is_dir());
    assert_eq!(
        read(workspace.path(), "Parent/Child.md"),
        "# Child\n\nBody\n"
    );

    let out = cli.run(&[
        "--workspace",
        folder,
        "--json",
        "create",
        "Orphan",
        "--under",
        "Nope",
    ]);
    assert_eq!(out.code, 2);
    assert_eq!(json(&out)["error"]["code"], "not_found");
}

#[test]
fn a_command_reading_stdin_fails_when_stdin_stays_open_with_nothing_on_it() {
    let mut cli =
        Cli::new("a_command_reading_stdin_fails_when_stdin_stays_open_with_nothing_on_it");
    let workspace = workspace_with(&[("Page.md", "# Page\n")]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let started = Instant::now();
    let out = cli.run_with_idle_stdin(&["--workspace", folder, "--json", "create", "Empty"]);

    assert!(started.elapsed() < Duration::from_secs(20), "create hung");
    assert_eq!(out.code, 1, "{}", out.stderr);
    let error = &json(&out)["error"];
    assert_eq!(error["code"], "invalid");
    assert!(
        error["message"]
            .as_str()
            .is_some_and(|m| m.contains("< /dev/null")),
        "{error}"
    );
    assert!(!workspace.path().join("Empty.md").exists());
}

#[test]
fn create_under_or_named_like_a_private_page_is_unavailable() {
    let mut cli = Cli::new("create_under_or_named_like_a_private_page_is_unavailable");
    let workspace = private_fixture();
    write(workspace.path(), "Dup.md", "# Dup\n");
    write(workspace.path(), "Dup-1.md", "# Dup\n");
    mark_private(workspace.path(), &["Secret", "Public/Hidden", "Dup-1"]);
    let folder = workspace.path().to_str().expect("utf-8 path");
    let before = tree(workspace.path());

    for args in [
        vec!["create", "New", "--under", "Secret"],
        vec!["create", "New", "--under", "Secret/Child"],
        vec!["create", "Secret"],
        vec!["create", "Hidden", "--under", "Public"],
        vec!["create", "Dup"],
    ] {
        let mut full = vec!["--workspace", folder, "--json"];
        full.extend(&args);
        let out = cli.run(&full);
        assert_eq!(out.code, 2, "{args:?}: {}", out.stdout);
        assert_eq!(json(&out)["error"]["message"], "path unavailable");
        for name in ["Secret", "Hidden", "Dup-1", "Child"] {
            assert!(!out.stderr.contains(name), "{}", out.stderr);
        }
    }
    assert_eq!(tree(workspace.path()), before);
}

#[test]
fn edit_with_a_stale_hash_exits_3_and_leaves_the_file() {
    let mut cli = Cli::new("edit_with_a_stale_hash_exits_3_and_leaves_the_file");
    let workspace = workspace_with(&[("Page.md", "# Page\n\nOne\n")]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "read", "Page"]);
    let hash = json(&out)["hash"].as_str().expect("hash").to_string();
    write(workspace.path(), "Page.md", "# Page\n\nChanged elsewhere\n");

    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "edit",
            "Page",
            "--if-match",
            &hash,
        ],
        Some("# Page\n\nMine\n"),
    );
    assert_eq!(out.code, 3, "{}", out.stderr);
    assert_eq!(json(&out)["error"]["code"], "conflict");
    assert_eq!(
        read(workspace.path(), "Page.md"),
        "# Page\n\nChanged elsewhere\n"
    );

    let out = cli.run(&["--workspace", folder, "--json", "read", "Page"]);
    let hash = json(&out)["hash"].as_str().expect("hash").to_string();
    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "edit",
            "Page",
            "--if-match",
            &hash,
        ],
        Some("# Page\n\nMine\n"),
    );
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(json(&out)["hash"], sha256_hex("# Page\n\nMine\n"));
    assert_eq!(read(workspace.path(), "Page.md"), "# Page\n\nMine\n");

    let out = cli.run_with(&["--workspace", folder, "edit", "Page"], Some("# Page\n"));
    assert_eq!(out.code, 1, "edit needs --if-match: {}", out.stderr);
}

#[test]
fn edit_that_changes_the_heading_renames_the_page_and_follows_links() {
    let mut cli = Cli::new("edit_that_changes_the_heading_renames_the_page_and_follows_links");
    let workspace = workspace_with(&[
        ("Old.md", "# Old\n"),
        ("Old/Kid.md", "# Kid\n\n[up](../Old.md)\n"),
        ("Index.md", "# Index\n\n[o](Old.md) [k](Old/Kid.md)\n"),
        (
            ".aether/settings.json",
            r#"{"theme":{"mode":"system"},"pinnedPageIds":["Old/Kid"]}"#,
        ),
    ]);
    let folder = workspace.path().to_str().expect("utf-8 path");
    let hash = sha256_hex("# Old\n");

    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "edit",
            "Old",
            "--if-match",
            &hash,
        ],
        Some("# New\n\nBody\n"),
    );
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(json(&out)["id"], "New");
    assert_eq!(
        tree(workspace.path()),
        [".aether/settings.json", "Index.md", "New.md", "New/Kid.md"]
    );
    assert_eq!(read(workspace.path(), "New.md"), "# New\n\nBody\n");
    assert_eq!(
        read(workspace.path(), "New/Kid.md"),
        "# Kid\n\n[up](../New.md)\n"
    );
    assert_eq!(
        read(workspace.path(), "Index.md"),
        "# Index\n\n[o](New.md) [k](New/Kid.md)\n"
    );
    let settings: serde_json::Value =
        serde_json::from_str(&read(workspace.path(), ".aether/settings.json")).expect("settings");
    assert_eq!(settings["pinnedPageIds"], serde_json::json!(["New/Kid"]));
}

#[test]
fn edit_that_renames_onto_a_private_name_is_unavailable() {
    let mut cli = Cli::new("edit_that_renames_onto_a_private_name_is_unavailable");
    let workspace = private_fixture();
    let folder = workspace.path().to_str().expect("utf-8 path");
    let hash = sha256_hex(PRIVATE_FIXTURE[1].1);

    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "edit",
            "Public/Sub",
            "--if-match",
            &hash,
        ],
        Some("# Hidden\n"),
    );
    assert_eq!(out.code, 2, "{}", out.stdout);
    assert_eq!(
        read(workspace.path(), "Public/Sub.md"),
        PRIVATE_FIXTURE[1].1
    );

    let out = cli.run_with(
        &[
            "--workspace",
            folder,
            "--json",
            "edit",
            "Secret",
            "--if-match",
            "x",
        ],
        Some("# Secret\n"),
    );
    assert_eq!(out.code, 2);
    let out = cli.run_with(
        &["--workspace", folder, "--json", "append", "Secret"],
        Some("x"),
    );
    assert_eq!(out.code, 2);
    assert_eq!(read(workspace.path(), "Secret.md"), PRIVATE_FIXTURE[3].1);
}

#[test]
fn append_adds_text_after_a_blank_line_and_writes_a_bare_page() {
    let mut cli = Cli::new("append_adds_text_after_a_blank_line_and_writes_a_bare_page");
    let workspace = workspace_with(&[("Page.md", "# Page\n\nOne\n"), ("Work/Task.md", "# Task\n")]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run_with(
        &["--workspace", folder, "--json", "append", "Page"],
        Some("Two"),
    );
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(read(workspace.path(), "Page.md"), "# Page\n\nOne\n\nTwo\n");
    assert_eq!(json(&out)["hash"], sha256_hex("# Page\n\nOne\n\nTwo\n"));

    let out = cli.run_with(
        &["--workspace", folder, "--json", "append", "Work"],
        Some("More\n"),
    );
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(read(workspace.path(), "Work.md"), "# Work\n\nMore\n");
}

#[test]
fn move_follows_links_private_marks_and_pins() {
    let mut cli = Cli::new("move_follows_links_private_marks_and_pins");
    let workspace = workspace_with(&[
        ("Page.md", "# Page\n\n[Child](Page/Child.md)\n"),
        ("Page/Child.md", "# Child\n\n[Up](../Page.md)\n"),
        ("Page/Hidden.md", "# Hidden\n"),
        (
            "Index.md",
            "# Index\n\n[Page](Page.md) [Child](Page/Child.md)\n",
        ),
        ("Archive.md", "# Archive\n"),
        (
            ".aether/settings.json",
            r#"{"theme":{"mode":"system"},"pinnedPageIds":["Page/Child"]}"#,
        ),
    ]);
    mark_private(workspace.path(), &["Page/Hidden"]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&[
        "--workspace",
        folder,
        "--json",
        "move",
        "Page",
        "--to",
        "Archive",
    ]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(json(&out)["id"], "Archive/Page");
    assert!(!out.stdout.contains("Hidden"), "{}", out.stdout);
    assert_eq!(
        read(workspace.path(), "Index.md"),
        "# Index\n\n[Page](Archive/Page.md) [Child](Archive/Page/Child.md)\n"
    );
    assert_eq!(
        read(workspace.path(), "Archive/Page/Child.md"),
        "# Child\n\n[Up](../Page.md)\n"
    );
    assert_eq!(
        marks(workspace.path()),
        serde_json::json!(["Archive/Page/Hidden"])
    );
    let settings: serde_json::Value =
        serde_json::from_str(&read(workspace.path(), ".aether/settings.json")).expect("settings");
    assert_eq!(
        settings["pinnedPageIds"],
        serde_json::json!(["Archive/Page/Child"])
    );

    let out = cli.run(&[
        "--workspace",
        folder,
        "--json",
        "move",
        "Archive/Page",
        "--to",
        "/",
    ]);
    assert_eq!(json(&out)["id"], "Page", "{}", out.stderr);

    let out = cli.run(&[
        "--workspace",
        folder,
        "--json",
        "move",
        "Page",
        "--to",
        "Page/Child",
    ]);
    assert_eq!(out.code, 1, "{}", out.stdout);
    assert!(workspace.path().join("Page.md").is_file());
}

fn set_readonly(root: &Path, rels: &[&str], readonly: bool) {
    for rel in rels {
        let path = root.join(rel);
        let mut permissions = std::fs::metadata(&path).expect("metadata").permissions();
        permissions.set_readonly(readonly);
        std::fs::set_permissions(&path, permissions).expect("set permissions");
    }
}

#[test]
fn a_move_names_the_public_pages_whose_links_could_not_be_updated() {
    let mut cli = Cli::new("a_move_names_the_public_pages_whose_links_could_not_be_updated");
    let workspace = workspace_with(&[
        ("Trip.md", "# Trip\n"),
        ("Trip/Notes.md", "# Notes\n\n[Index](../Index.md)\n"),
        ("Plan.md", "# Plan\n"),
        ("Index.md", "# Index\n\n[Trip](Trip.md) [Plan](Plan.md)\n"),
        ("Diary.md", "# Diary\n\n[Trip](Trip.md) [Plan](Plan.md)\n"),
        ("Archive.md", "# Archive\n"),
    ]);
    mark_private(workspace.path(), &["Diary", "Trip/Notes"]);
    let folder = workspace.path().to_str().expect("utf-8 path");
    let unwritable = ["Index.md", "Diary.md", "Trip/Notes.md"];
    let unwritable_after = ["Index.md", "Diary.md", "Archive/Trip/Notes.md"];

    set_readonly(workspace.path(), &unwritable, true);
    let moved = cli.run(&[
        "--workspace",
        folder,
        "--json",
        "move",
        "Trip",
        "--to",
        "Archive",
    ]);
    let moved_back = cli.run(&["--workspace", folder, "move", "Plan", "--to", "Archive"]);
    set_readonly(workspace.path(), &unwritable_after, false);

    assert_eq!(moved.code, 0, "{}", moved.stderr);
    assert_eq!(
        json(&moved),
        serde_json::json!({
            "id": "Archive/Trip",
            "stale_links": ["Index"],
            "private_stale_links": 2,
        })
    );
    assert_eq!(moved_back.code, 0, "{}", moved_back.stderr);
    assert_eq!(
        moved_back.stdout,
        "Archive/Plan\nlinks not updated: Index\nlinks not updated in 1 private page: open Aether to fix them\n"
    );
    for out in [&moved, &moved_back] {
        assert!(!out.stdout.contains("Diary"), "{}", out.stdout);
        assert!(!out.stderr.contains("Diary"), "{}", out.stderr);
        assert!(!out.stdout.contains("Notes"), "{}", out.stdout);
        assert!(!out.stderr.contains("Notes"), "{}", out.stderr);
    }
    assert_eq!(
        read(workspace.path(), "Index.md"),
        "# Index\n\n[Trip](Trip.md) [Plan](Plan.md)\n"
    );
}

#[test]
fn a_page_write_waits_while_the_app_holds_the_workspace_lock() {
    let mut cli = Cli::new("a_page_write_waits_while_the_app_holds_the_workspace_lock");
    let workspace = workspace_with(&[("Trip.md", "# Trip\n"), ("Archive.md", "# Archive\n")]);
    let folder = workspace.path().to_str().expect("utf-8 path");
    let lock = std::fs::File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(workspace.path().join(".git/aether-lock"))
        .expect("open lock");
    assert_eq!(cli.run(&["--workspace", folder, "list"]).code, 0);
    lock.lock().expect("hold lock");

    let (waited, out) = std::thread::scope(|s| {
        let moving =
            s.spawn(|| cli.run(&["--workspace", folder, "move", "Trip", "--to", "Archive"]));
        std::thread::sleep(std::time::Duration::from_millis(1500));
        let waited = !moving.is_finished() && workspace.path().join("Trip.md").is_file();
        lock.unlock().expect("release lock");
        (waited, moving.join().expect("move thread"))
    });

    assert!(waited, "the move ran while the app held the lock");
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert!(workspace.path().join("Archive/Trip.md").is_file());
}

#[test]
fn move_of_into_or_onto_a_private_page_is_unavailable() {
    let mut cli = Cli::new("move_of_into_or_onto_a_private_page_is_unavailable");
    let workspace = private_fixture();
    write(workspace.path(), "Other/Hidden.md", "# Hidden\n");
    write(workspace.path(), "Other.md", "# Other\n");
    let folder = workspace.path().to_str().expect("utf-8 path");
    let before = tree(workspace.path());

    for args in [
        ["move", "Secret", "--to", "/"],
        ["move", "Public/Sub", "--to", "Secret"],
        ["move", "Other/Hidden", "--to", "Public"],
    ] {
        let mut full = vec!["--workspace", folder, "--json"];
        full.extend(args);
        let out = cli.run(&full);
        assert_eq!(out.code, 2, "{args:?}: {}", out.stdout);
        assert_eq!(json(&out)["error"]["message"], "path unavailable");
    }
    assert_eq!(tree(workspace.path()), before);
}

#[test]
fn check_reports_each_problem_once_and_nothing_private() {
    let mut cli = Cli::new("check_reports_each_problem_once_and_nothing_private");
    let workspace = workspace_with(&[
        ("Fine.md", "# Fine\n\n[ok](Broken.md) ![x](assets/x.png)\n\nSetext\n=======\n\n```\n<<<<<<< HEAD\n```\n"),
        ("assets/x.png", "png"),
        ("Broken.md", "# Broken\n\n[gone](Missing.md) ![img](assets/nothing.png)\n"),
        ("Conflict.md", "# Conflict\n\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> other\n"),
        ("Leaky.md", "# Leaky\n\n[s](Secret/Child.md)\n"),
        ("Wiki.md", "# Wiki\n\n[[Secret]]\n"),
        ("Renamed.md", "# Something *Else*\n"),
        ("Secret.md", "# Secret\n\n[gone](Nowhere.md)\n\n<<<<<<< HEAD\n"),
        ("Secret/Child.md", "# Not Child\n"),
    ]);
    mark_private(workspace.path(), &["Secret"]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "check"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    let problems: Vec<(String, String)> = json(&out)["problems"]
        .as_array()
        .expect("problems")
        .iter()
        .map(|p| {
            (
                p["id"].as_str().expect("id").to_string(),
                p["kind"].as_str().expect("kind").to_string(),
            )
        })
        .collect();
    let expected = [
        ("Broken", "broken_link"),
        ("Broken", "broken_link"),
        ("Conflict", "conflict_markers"),
        ("Leaky", "links_to_unavailable_page"),
        ("Renamed", "title_mismatch"),
        ("Wiki", "links_to_unavailable_page"),
    ];
    let expected: Vec<(String, String)> = expected
        .iter()
        .map(|(a, b)| (a.to_string(), b.to_string()))
        .collect();
    assert_eq!(problems, expected);
    assert!(out.stdout.contains("Missing.md") && out.stdout.contains("assets/nothing.png"));
    assert!(
        out.stdout.contains("links to an unavailable page"),
        "{}",
        out.stdout
    );
    assert!(
        out.stdout.contains("Something *Else*"),
        "check should quote the heading as written: {}",
        out.stdout
    );

    let text = cli.run(&["--workspace", folder, "check"]);
    for out in [&out, &text] {
        for private in ["Secret", "Child", "Nowhere"] {
            assert!(
                !out.stdout.contains(private),
                "{private} leaked: {}",
                out.stdout
            );
        }
    }
}

#[cfg(unix)]
struct FakeInstall {
    dir: TempDir,
}

#[cfg(unix)]
impl FakeInstall {
    fn new() -> Self {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempDir::new().expect("create install dir");
        let bundle = dir.path().join("bundle");
        std::fs::create_dir_all(&bundle).expect("create bundle dir");
        std::fs::copy(env!("CARGO_BIN_EXE_aether-cli"), bundle.join("aether-cli"))
            .expect("copy cli");
        let app = bundle.join("Aether");
        let script = r#"#!/bin/sh
d=$(dirname "$0")
for a in "$@"; do echo "$a"; done > "$d/opened.tmp"
mv "$d/opened.tmp" "$d/opened.txt"
"#;
        std::fs::write(&app, script).expect("write fake app");
        std::fs::set_permissions(&app, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        std::fs::create_dir_all(dir.path().join("bin")).expect("create bin dir");
        std::os::unix::fs::symlink(bundle.join("aether-cli"), dir.path().join("bin/aether"))
            .expect("symlink cli");
        Self { dir }
    }

    fn cli(&self) -> PathBuf {
        self.dir.path().join("bin/aether")
    }

    fn copied_cli(&self) -> PathBuf {
        let copy = self.dir.path().join("copy");
        std::fs::create_dir_all(&copy).expect("create copy dir");
        std::fs::copy(env!("CARGO_BIN_EXE_aether-cli"), copy.join("aether")).expect("copy cli");
        let app = self.dir.path().join("bundle/Aether");
        std::fs::write(copy.join("aether-app.txt"), app.to_str().expect("utf-8"))
            .expect("write app path");
        copy.join("aether")
    }

    fn opened_file(&self) -> PathBuf {
        self.dir.path().join("bundle/opened.txt")
    }

    fn opened(&self) -> Vec<String> {
        take_args(&self.opened_file())
    }

    fn has_run(&self) -> bool {
        self.opened_file().exists()
    }

    fn serve(&self, cli: &Cli, reply: Reply) -> std::thread::JoinHandle<Taken> {
        let opened = self.opened_file();
        let mailbox = mailbox(cli);
        std::thread::spawn(move || {
            let id = request_id(&take_args(&opened));
            let mut taken = None;
            agent_git::serve(&mailbox, &id, |request| {
                taken = Some(Taken {
                    workspace: request.workspace.clone(),
                    action: request.action,
                    message: request.message.clone(),
                });
                reply
            });
            taken.expect("the app found no request to take")
        })
    }
}

#[cfg(unix)]
struct Taken {
    workspace: PathBuf,
    action: Action,
    message: Option<String>,
}

#[cfg(unix)]
fn take_args(file: &Path) -> Vec<String> {
    let deadline = Instant::now() + Duration::from_secs(30);
    while Instant::now() < deadline {
        if let Ok(text) = std::fs::read_to_string(file) {
            std::fs::remove_file(file).expect("remove opened.txt");
            return text.lines().map(str::to_string).collect();
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    panic!("the fake app never ran");
}

#[cfg(unix)]
fn request_id(args: &[String]) -> String {
    let args: Vec<String> = std::iter::once("Aether".to_string())
        .chain(args.iter().cloned())
        .collect();
    agent_git::request_id(&args)
        .unwrap_or_else(|| panic!("the app was started without a request: {args:?}"))
        .to_string()
}

#[cfg(unix)]
#[test]
fn open_and_a_bare_path_start_the_app_with_the_path() {
    let mut cli = Cli::new("open_and_a_bare_path_start_the_app_with_the_path");
    let install = FakeInstall::new();
    let workspace = workspace_with(&[("Page.md", "# Page\n")]);
    let root = workspace
        .path()
        .canonicalize()
        .expect("canonical workspace");
    cli.cwd = root.clone();
    let page = root.join("Page.md");

    let out = cli.run_program(&install.cli(), &["open", "."]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(install.opened(), [root.to_str().expect("utf-8")]);

    let out = cli.run_program(&install.cli(), &["."]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(install.opened(), [root.to_str().expect("utf-8")]);

    let out = cli.run_program(&install.cli(), &["Page.md"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(install.opened(), [page.to_str().expect("utf-8")]);

    let out = cli.run_program(&install.cli(), &[]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert!(install.opened().is_empty());

    let out = cli.run_program(&install.cli(), &["--json", "nonsense"]);
    assert_eq!(out.code, 1);
    assert_eq!(json(&out)["error"]["code"], "invalid");
}

#[cfg(unix)]
#[test]
fn a_copied_cli_opens_the_app_its_install_named() {
    let mut cli = Cli::new("a_copied_cli_opens_the_app_its_install_named");
    let install = FakeInstall::new();
    let workspace = workspace_with(&[]);
    let root = workspace
        .path()
        .canonicalize()
        .expect("canonical workspace");
    cli.cwd = root.clone();

    let out = cli.run_program(&install.copied_cli(), &["open", "."]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(install.opened(), [root.to_str().expect("utf-8")]);
}

#[test]
fn a_command_name_wins_over_a_folder_with_that_name() {
    let mut cli = Cli::new("a_command_name_wins_over_a_folder_with_that_name");
    let workspace = workspace_with(&[("Page.md", "# Page\n"), ("list/Inner.md", "# Inner\n")]);
    cli.cwd = workspace.path().to_path_buf();

    let out = cli.run(&["--json", "list"]);
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(ids(&json(&out), "pages"), ["Page", "list", "list/Inner"]);
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .output()
        .expect("run git");
    assert!(
        out.status.success(),
        "git {args:?} failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn committed_workspace(files: &[(&str, &str)]) -> TempDir {
    let workspace = workspace_with(files);
    git(workspace.path(), &["checkout", "-q", "-b", "main"]);
    git(workspace.path(), &["add", "-A"]);
    git(workspace.path(), &["commit", "-q", "-m", "start"]);
    workspace
}

#[test]
fn a_failure_whose_git_error_names_a_private_page_is_withheld() {
    let mut cli = Cli::new("a_failure_whose_git_error_names_a_private_page_is_withheld");
    let workspace = committed_workspace(&[
        ("Page.md", "# Page\n"),
        ("Archive.md", "# Archive\n"),
        ("Secret.md", "# Secret\n"),
    ]);
    write(workspace.path(), "Secret.md", "# Secret\n\nstaged\n");
    git(workspace.path(), &["add", "Secret.md"]);
    write(workspace.path(), "Secret.md", "# Secret\n\nedited\n");
    mark_private(workspace.path(), &["Secret"]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&[
        "--workspace",
        folder,
        "--json",
        "move",
        "Page",
        "--to",
        "Archive",
    ]);

    assert_eq!(out.code, 1, "{}", out.stdout);
    assert!(json(&out)["error"]["message"].is_string(), "{}", out.stdout);
    for text in [&out.stdout, &out.stderr] {
        assert!(!text.contains("Secret"), "{text}");
    }
}

#[test]
fn status_lists_public_changes_by_id_and_private_ones_as_a_count() {
    let mut cli = Cli::new("status_lists_public_changes_by_id_and_private_ones_as_a_count");
    let workspace =
        committed_workspace(&[("Public.md", "# Public\n"), ("Public/Sub.md", "# Sub\n")]);
    write(workspace.path(), "Public.md", "# Public\n\nedited\n");
    write(workspace.path(), "New.md", "# New\n");
    write(workspace.path(), "assets/x.png", "png");
    write(workspace.path(), "Secret.md", "# Secret\n");
    write(workspace.path(), "Secret/Child.md", "# Child\n");
    mark_private(workspace.path(), &["Secret"]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "status"]);
    let text = cli.run(&["--workspace", folder, "status"]);

    assert_eq!(out.code, 0, "{}", out.stderr);
    let mut status = json(&out);
    let private = status["privateChanges"].take();
    assert!(private.as_u64().is_some_and(|n| n > 0), "{private}");
    assert_eq!(
        status,
        serde_json::json!({
            "branch": "main",
            "ahead": null,
            "behind": null,
            "changedPages": ["New", "Public"],
            "otherChanges": 1,
            "privateChanges": null,
            "mergeInProgress": false,
            "syncBlocked": true,
        })
    );
    assert_eq!(text.code, 0, "{}", text.stderr);
    assert!(text.stdout.contains("New, Public"), "{}", text.stdout);
    for out in [&out, &text] {
        for private in ["Secret", "Child"] {
            assert!(!out.stdout.contains(private), "{}", out.stdout);
        }
    }
}

#[test]
fn status_reports_ahead_behind_and_a_merge_in_progress() {
    let mut cli = Cli::new("status_reports_ahead_behind_and_a_merge_in_progress");
    let remote = TempDir::new().expect("remote");
    git(remote.path(), &["init", "-q", "--bare", "-b", "main"]);
    let workspace = committed_workspace(&[("Home.md", "# Home\n")]);
    let url = remote.path().to_str().expect("utf-8 path");
    git(workspace.path(), &["remote", "add", "origin", url]);
    git(workspace.path(), &["push", "-q", "-u", "origin", "main"]);
    git(workspace.path(), &["checkout", "-q", "-b", "other"]);
    write(workspace.path(), "Home.md", "# Home\n\nfrom other\n");
    git(workspace.path(), &["commit", "-q", "-am", "other"]);
    git(workspace.path(), &["checkout", "-q", "main"]);
    write(workspace.path(), "Home.md", "# Home\n\nfrom main\n");
    git(workspace.path(), &["commit", "-q", "-am", "main"]);
    let folder = workspace.path().to_str().expect("utf-8 path");

    let ahead = cli.run(&["--workspace", folder, "--json", "status"]);
    let merge = Command::new("git")
        .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
        .args(["merge", "-q", "other"])
        .current_dir(workspace.path())
        .output()
        .expect("run git merge");
    assert!(
        String::from_utf8_lossy(&merge.stdout).contains("CONFLICT"),
        "the merge should conflict: {}",
        String::from_utf8_lossy(&merge.stderr)
    );
    let merging = cli.run(&["--workspace", folder, "--json", "status"]);
    let text = cli.run(&["--workspace", folder, "status"]);

    assert_eq!(ahead.code, 0, "{}", ahead.stderr);
    let ahead = json(&ahead);
    assert_eq!(
        (ahead["ahead"].clone(), ahead["behind"].clone()),
        (1.into(), 0.into())
    );
    assert_eq!(ahead["mergeInProgress"], false);
    assert_eq!(ahead["syncBlocked"], false);
    let merging = json(&merging);
    assert_eq!(merging["mergeInProgress"], true);
    assert_eq!(merging["changedPages"], serde_json::json!(["Home"]));
    assert!(
        text.stdout.contains("aether sync --continue"),
        "{}",
        text.stdout
    );
}

#[test]
fn status_outside_a_git_repository_is_an_error() {
    let mut cli = Cli::new("status_outside_a_git_repository_is_an_error");
    let workspace = TempDir::new().expect("workspace");
    write(workspace.path(), "Page.md", "# Page\n");
    let folder = workspace.path().to_str().expect("utf-8 path");

    let out = cli.run(&["--workspace", folder, "--json", "status"]);

    assert_eq!(out.code, 1);
    assert_eq!(json(&out)["error"]["code"], "error");
}

fn app_data(cli: &Cli) -> PathBuf {
    let conf: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json");
    let identifier = conf["identifier"].as_str().expect("identifier");
    let data_dir = if cfg!(target_os = "macos") {
        cli.home.path().join("Library/Application Support")
    } else {
        cli.home.path().join(".local/share")
    };
    data_dir.join(identifier)
}

#[cfg(unix)]
fn mailbox(cli: &Cli) -> PathBuf {
    app_data(cli).join("agent")
}

#[cfg(unix)]
fn ok(message: &str) -> Reply {
    Reply {
        outcome: Outcome::Ok,
        message: message.to_string(),
        conflicts: Vec::new(),
        private_conflicts: 0,
    }
}

#[cfg(unix)]
const REPLY_WAIT: (&str, &str) = ("AETHER_REPLY_TIMEOUT_MS", "30000");

#[cfg(unix)]
#[test]
fn commit_and_sync_ask_the_app_for_the_workspace() {
    let mut cli = Cli::new("commit_and_sync_ask_the_app_for_the_workspace");
    cli.env.push((REPLY_WAIT.0, REPLY_WAIT.1.to_string()));
    let install = FakeInstall::new();
    let workspace = committed_workspace(&[("Page.md", "# Page\n")]);
    let root = workspace
        .path()
        .canonicalize()
        .expect("canonical workspace");
    cli.cwd = root.clone();

    let app = install.serve(&cli, ok("Changes committed"));
    let out = cli.run_program(&install.cli(), &["commit", "-m", "Agent notes"]);
    let taken = app.join().expect("the app's half");
    assert_eq!(out.code, 0, "{}", out.stderr);
    assert_eq!(out.stdout, "Changes committed\n");
    assert_eq!(taken.workspace, root);
    assert_eq!(taken.action, Action::Commit);
    assert_eq!(taken.message.as_deref(), Some("Agent notes"));

    for (args, action) in [
        (vec!["commit"], Action::Commit),
        (vec!["sync"], Action::Sync),
        (vec!["sync", "--continue"], Action::SyncContinue),
        (vec!["sync", "--abort"], Action::SyncAbort),
    ] {
        let app = install.serve(&cli, ok(""));
        let out = cli.run_program(&install.cli(), &args);
        let taken = app.join().expect("the app's half");
        assert_eq!(out.code, 0, "{args:?}: {}", out.stderr);
        assert_eq!(taken.action, action, "{args:?}");
        assert_eq!(taken.message, None, "{args:?}");
    }
    let out = cli.run_program(&install.cli(), &["sync", "--continue", "--abort"]);
    assert_eq!(out.code, 1, "{}", out.stdout);
    assert!(!install.has_run(), "the app was asked");
}

#[cfg(unix)]
#[test]
fn each_reply_from_the_app_has_its_own_exit_code() {
    let mut cli = Cli::new("each_reply_from_the_app_has_its_own_exit_code");
    cli.env.push((REPLY_WAIT.0, REPLY_WAIT.1.to_string()));
    let install = FakeInstall::new();
    let workspace = committed_workspace(&[("Page.md", "# Page\n")]);
    cli.cwd = workspace.path().to_path_buf();
    let wrong_folder = "Aether has a different workspace open: open this one in Aether first";
    let conflicts = || Reply {
        outcome: Outcome::Conflicts,
        message: "Sync stopped on conflicts".to_string(),
        conflicts: vec![
            Conflict {
                path: "Home.md".to_string(),
                page: Some("Home".to_string()),
            },
            Conflict {
                path: ".aether/settings.json".to_string(),
                page: None,
            },
        ],
        private_conflicts: 1,
    };
    let handed_off = Reply {
        outcome: Outcome::HandedOff,
        message: "1 private page needs you in Aether".to_string(),
        conflicts: Vec::new(),
        private_conflicts: 1,
    };
    let mut ask = |args: &[&str], reply: Reply| {
        let app = install.serve(&cli, reply);
        let out = cli.run_program(&install.cli(), args);
        app.join().expect("the app's half");
        out
    };

    let out = ask(&["--json", "commit"], Reply::error(wrong_folder));
    assert_eq!(out.code, 1, "{}", out.stdout);
    assert_eq!(json(&out)["error"]["message"], wrong_folder);

    let out = ask(&["--json", "sync"], conflicts());
    assert_eq!(out.code, 3, "{}", out.stdout);
    let error = &json(&out)["error"];
    assert_eq!(error["code"], "merge_conflicts");
    assert_eq!(error["conflicts"][0]["page"], "Home");
    assert_eq!(error["privateConflicts"], 1);
    let text = ask(&["sync"], conflicts());
    assert_eq!(text.code, 3);
    assert!(text.stderr.contains("Home (Home.md)"), "{}", text.stderr);
    assert!(
        text.stderr.contains(".aether/settings.json"),
        "{}",
        text.stderr
    );

    let out = ask(&["--json", "sync", "--continue"], handed_off);
    assert_eq!(out.code, 4, "{}", out.stdout);
    let error = &json(&out)["error"];
    assert_eq!(error["code"], "handed_off");
    assert_eq!(error["message"], "1 private page needs you in Aether");
}

#[cfg(unix)]
#[test]
fn no_reply_in_time_exits_1_and_takes_back_the_request() {
    let mut cli = Cli::new("no_reply_in_time_exits_1_and_takes_back_the_request");
    let install = FakeInstall::new();
    let workspace = committed_workspace(&[("Page.md", "# Page\n")]);
    cli.cwd = workspace.path().to_path_buf();
    cli.env.push(("AETHER_REPLY_TIMEOUT_MS", "300".to_string()));

    let out = cli.run_program(&install.cli(), &["--json", "commit"]);
    let id = request_id(&install.opened());
    let mut ran = false;
    let late = agent_git::serve(&mailbox(&cli), &id, |_| {
        ran = true;
        ok("committed")
    });

    assert_eq!(out.code, 1, "{}", out.stdout);
    assert!(json(&out)["error"]["message"].is_string(), "{}", out.stdout);
    assert!(!ran, "the app ran a request the CLI gave up on");
    assert_eq!(late.outcome, Outcome::Error);
}
