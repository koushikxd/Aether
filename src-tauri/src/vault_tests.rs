use crate::agent_git::{self, Action, Outcome, Reply, Request};
use crate::git::sync::SyncOutcome;
use crate::git::{self, GitResult};
use crate::merge::ConflictResolution;
use crate::test_support::TestWorkspace;
use crate::vault::{self, VaultStatus};
use std::path::Path;
use std::process::Command;
use tauri::async_runtime::block_on;
use tempfile::TempDir;

fn libgit() -> bool {
    module_path!().ends_with("_libgit")
}

fn workspace() -> TestWorkspace {
    if libgit() {
        TestWorkspace::with_libgit()
    } else {
        TestWorkspace::new()
    }
}

fn save_text_artifact(name: &str, text: &str) -> std::path::PathBuf {
    let suffix = if libgit() { "-libgit" } else { "" };
    crate::test_support::save_text_artifact(&format!("{name}{suffix}"), text)
}

fn git_out(dir: &Path, args: &[&str]) -> std::process::Output {
    Command::new("git")
        .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
        .args(args)
        .current_dir(dir)
        .output()
        .expect("run git")
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = git_out(dir, args);
    assert!(
        out.status.success(),
        "git {args:?} failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn identify(dir: &Path) {
    git(dir, &["config", "user.name", "Test"]);
    git(dir, &["config", "user.email", "test@example.com"]);
    git(dir, &["config", "commit.gpgsign", "false"]);
}

fn repo() -> TestWorkspace {
    let workspace = workspace();
    git(workspace.root(), &["init", "-q", "-b", "main"]);
    identify(workspace.root());
    workspace
}

fn status(workspace: &TestWorkspace) -> VaultStatus {
    block_on(crate::commands::vault::vault_status(workspace.state())).expect("vault_status")
}

fn generate(workspace: &TestWorkspace) -> String {
    block_on(crate::commands::vault::vault_generate_key(
        workspace.state(),
    ))
    .expect("vault_generate_key")
}

fn enter(workspace: &TestWorkspace, key: &str) -> Result<VaultStatus, String> {
    block_on(crate::commands::vault::vault_enter_key(
        key.to_string(),
        workspace.state(),
    ))
}

fn set_private(
    workspace: &TestWorkspace,
    ids: &[&str],
    private: bool,
) -> Result<VaultStatus, String> {
    let ids = ids.iter().map(|id| id.to_string()).collect();
    block_on(crate::commands::vault::vault_set_private(
        ids,
        private,
        workspace.state(),
    ))
}

fn commit(workspace: &TestWorkspace) -> GitResult {
    let result = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");
    assert!(result.success, "commit failed: {:?}", result.error);
    result
}

fn pull(workspace: &TestWorkspace) -> GitResult {
    let state = workspace.state();
    let pulled = block_on(crate::commands::git::with_vault(
        &state,
        crate::git::sync::pull,
    ))
    .expect("pull");
    pulled.map(|_| String::new()).into()
}

fn push(workspace: &TestWorkspace) -> GitResult {
    let out = git_out(workspace.root(), &["push"]);
    if out.status.success() {
        GitResult::ok("")
    } else {
        GitResult::err(String::from_utf8_lossy(&out.stderr))
    }
}

fn finish(workspace: &TestWorkspace) -> SyncOutcome {
    block_on(crate::commands::git::git_finish_merge(workspace.state())).expect("finish")
}

fn changed_count(workspace: &TestWorkspace) -> usize {
    block_on(crate::commands::git::git_get_status(workspace.state()))
        .expect("git_get_status")
        .changed_count
}

fn conflicts(workspace: &TestWorkspace) -> Vec<crate::merge::ConflictFile> {
    block_on(crate::commands::git::git_conflicts(workspace.state())).expect("git_conflicts")
}

fn resolve(workspace: &TestWorkspace, path: &str, resolution: ConflictResolution) {
    block_on(crate::commands::git::git_resolve_conflict(
        path.to_string(),
        resolution,
        workspace.state(),
    ))
    .expect("git_resolve_conflict");
}

fn artifact(name: &str, clones: &[(&str, &TestWorkspace)]) {
    let mut dump = String::new();
    for (label, workspace) in clones {
        dump.push_str(&format!("##### {label}\n"));
        for rel in workspace
            .tree()
            .iter()
            .filter(|rel| !rel.starts_with(".git/"))
        {
            let bytes = std::fs::read(workspace.root().join(rel)).expect("read file");
            dump.push_str(&format!("=== {rel}\n{}\n", String::from_utf8_lossy(&bytes)));
        }
        let log = git_out(
            workspace.root(),
            &["log", "--oneline", "--graph", "--all", "--stat"],
        );
        dump.push_str(&format!(
            "=== git log\n{}\n",
            String::from_utf8_lossy(&log.stdout)
        ));
        let st = git_out(workspace.root(), &["status", "--short"]);
        dump.push_str(&format!(
            "=== git status\n{}\n",
            String::from_utf8_lossy(&st.stdout)
        ));
    }
    save_text_artifact(name, &dump);
}

fn vault_files(workspace: &TestWorkspace) -> Vec<(String, Vec<u8>)> {
    workspace
        .tree()
        .into_iter()
        .filter(|rel| rel.starts_with(".aether/vault/"))
        .map(|rel| {
            let bytes = std::fs::read(workspace.root().join(&rel)).expect("read blob");
            (rel, bytes)
        })
        .collect()
}

fn ignored(workspace: &TestWorkspace, rel: &str) -> bool {
    git_out(workspace.root(), &["check-ignore", "-q", rel])
        .status
        .success()
}

fn sealed_paths(workspace: &TestWorkspace) -> Vec<String> {
    let state = workspace.state();
    let key = vault::key_for(workspace.root(), state.key_store.as_ref())
        .expect("key")
        .expect("a key on this clone");
    let blobs = git(
        workspace.root(),
        &[
            "ls-tree",
            "-r",
            "--name-only",
            "HEAD",
            ".aether/vault/files/",
        ],
    );
    let mut paths: Vec<String> = blobs
        .lines()
        .map(|blob| {
            let bytes = git_out(workspace.root(), &["show", &format!("HEAD:{blob}")]).stdout;
            let id = vault::file_blob_id(blob).expect("a file blob");
            vault::open_file_blob(&key, &id, &bytes)
                .expect("open blob")
                .0
        })
        .collect();
    paths.sort();
    paths
}

fn committed_tree(dir: &Path) -> String {
    let mut out = String::new();
    for path in git(dir, &["ls-tree", "-r", "--name-only", "HEAD"]).lines() {
        out.push_str(path);
        out.push('\n');
        let blob = git_out(dir, &["show", &format!("HEAD:{path}")]);
        out.push_str(&String::from_utf8_lossy(&blob.stdout));
        out.push('\n');
    }
    out
}

fn assert_holds_none(haystack: &str, needles: &[&str]) {
    for needle in needles {
        assert!(!haystack.contains(needle), "found {needle:?}");
    }
}

fn finance_pages(workspace: &TestWorkspace) {
    workspace.write("Finance.md", "# Finance\n\nsecret-balance-4242\n");
    workspace.write(
        "Finance/Bank.md",
        "# Bank\n\nline one\nline two\nline three\n\n![](../assets/card.png)\n",
    );
    workspace.write_bytes("assets/card.png", b"\x89PNG card-image-bytes");
    workspace.write("Home.md", "# Home\n\nhello\n");
}

#[test]
fn wrong_or_malformed_key_is_rejected_by_key_check() {
    let workspace = repo();
    let key = generate(&workspace);
    let other = repo();
    other.write(
        ".aether/vault/vault.json",
        &workspace.read(".aether/vault/vault.json"),
    );
    let wrong = generate(&repo());

    let wrong_result = enter(&other, &wrong);
    let malformed = enter(&other, "aether-key-tooshort");
    let right = enter(&other, &format!("  {key}\n"));

    artifact(
        "wrong_or_malformed_key_is_rejected_by_key_check",
        &[("other", &other)],
    );
    assert_eq!(
        wrong_result.map(|_| ()),
        Err("That key does not match this workspace's private pages. Copy the key from a device that has them, then paste it again.".to_string())
    );
    assert_eq!(
        malformed.map(|_| ()),
        Err("That is not a valid key. Paste the whole key, starting with aether-key-.".to_string())
    );
    assert!(right.expect("right key").unlocked);
}

#[test]
fn unchanged_private_file_keeps_its_blob_byte_identical() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);
    let first = vault_files(&workspace);

    workspace.write("Home.md", "# Home\n\nedited\n");
    commit(&workspace);
    let second = vault_files(&workspace);
    workspace.write(
        "Finance/Bank.md",
        "# Bank\n\nchanged\n\n![](../assets/card.png)\n",
    );
    commit(&workspace);
    let third = vault_files(&workspace);

    artifact(
        "unchanged_private_file_keeps_its_blob_byte_identical",
        &[("workspace", &workspace)],
    );
    assert_eq!(first, second);
    let changed: Vec<&String> = second
        .iter()
        .zip(&third)
        .filter(|(a, b)| a != b)
        .map(|(a, _)| &a.0)
        .collect();
    assert_eq!(changed.len(), 1, "{changed:?}");
    assert!(changed[0].starts_with(".aether/vault/files/"));
}

#[test]
fn committed_tree_holds_no_private_name_or_content() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    commit(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);

    let tree = committed_tree(workspace.root());
    save_text_artifact("committed_tree_holds_no_private_name_or_content", &tree);
    assert_holds_none(
        &tree,
        &["Finance", "Bank", "card", "secret-balance-4242", "line two"],
    );
    assert!(tree.contains("Home.md"));
    assert!(tree.contains(".aether/vault/.gitattributes\n*.enc binary"));
    assert_eq!(git(workspace.root(), &["status", "--porcelain"]), "");
    assert_eq!(
        workspace.read("Finance.md"),
        "# Finance\n\nsecret-balance-4242\n"
    );
}

#[test]
fn marking_covers_sub_pages_and_drops_redundant_marks() {
    let workspace = repo();
    workspace.write("Finance.md", "# Finance\n");
    workspace.write("Finance/Bank.md", "# Bank\n");
    workspace.write("Finance/Bank/2024.md", "# 2024\n");
    workspace.write("Home.md", "# Home\n");
    generate(&workspace);

    set_private(&workspace, &["Finance/Bank"], true).expect("mark child");
    let marked = set_private(&workspace, &["Finance"], true).expect("mark parent");
    workspace.write("Finance/Later.md", "# Later\n");
    let later = status(&workspace);
    let refused = set_private(&workspace, &["Finance/Bank"], false);
    let unmarked = set_private(&workspace, &["Finance"], false).expect("unmark");

    artifact(
        "marking_covers_sub_pages_and_drops_redundant_marks",
        &[("workspace", &workspace)],
    );
    assert_eq!(marked.private_roots, ["Finance"]);
    assert_eq!(
        marked.private_page_ids,
        ["Finance", "Finance/Bank", "Finance/Bank/2024"]
    );
    assert!(later
        .private_page_ids
        .contains(&"Finance/Later".to_string()));
    assert!(refused.is_err());
    assert!(unmarked.private_roots.is_empty());
    assert!(unmarked.private_page_ids.is_empty());
}

#[test]
fn moving_a_page_in_makes_it_private_and_out_makes_it_public() {
    let workspace = repo();
    workspace.write("Finance.md", "# Finance\n");
    workspace.write("Home.md", "# Home\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");

    let moved_in = block_on(crate::commands::pages::move_page(
        workspace.handle().clone(),
        "Home".into(),
        "Finance".into(),
        workspace.state(),
    ))
    .expect("move in");
    let inside = status(&workspace);
    let inside_ignored = git_out(workspace.root(), &["check-ignore", "-q", "Finance/Home.md"]);
    block_on(crate::commands::pages::move_page(
        workspace.handle().clone(),
        moved_in.clone(),
        String::new(),
        workspace.state(),
    ))
    .expect("move out");
    let outside = status(&workspace);
    let outside_ignored = git_out(workspace.root(), &["check-ignore", "-q", "Home.md"]);

    artifact(
        "moving_a_page_in_makes_it_private_and_out_makes_it_public",
        &[("workspace", &workspace)],
    );
    assert_eq!(moved_in, "Finance/Home");
    assert_eq!(inside.private_page_ids, ["Finance", "Finance/Home"]);
    assert!(inside_ignored.status.success());
    assert_eq!(outside.private_page_ids, ["Finance"]);
    assert!(!outside_ignored.status.success());
}

#[test]
fn a_marked_page_keeps_its_mark_through_moves_and_renames() {
    let workspace = repo();
    workspace.write("Finance.md", "# Finance\n");
    workspace.write("Finance/Bank.md", "# Bank\n");
    std::fs::create_dir_all(workspace.root().join("Archive")).expect("archive");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    let mut roots = Vec::new();

    block_on(crate::commands::pages::move_page(
        workspace.handle().clone(),
        "Finance".into(),
        "Archive".into(),
        workspace.state(),
    ))
    .expect("move");
    roots.push(status(&workspace).private_roots);
    block_on(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Archive/Finance".into(),
        "# Money\n".into(),
        workspace.state(),
    ))
    .expect("retitle");
    roots.push(status(&workspace).private_roots);
    block_on(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Archive".into(),
        "# Old\n".into(),
        workspace.state(),
    ))
    .expect("retitle the bare parent");
    roots.push(status(&workspace).private_roots);
    std::fs::create_dir_all(workspace.root().join("Deep")).expect("deep");
    block_on(crate::commands::pages::move_page(
        workspace.handle().clone(),
        "Old".into(),
        "Deep".into(),
        workspace.state(),
    ))
    .expect("move the parent");
    let deep = status(&workspace);
    let deep_ignored =
        ["Deep/Old/Money.md", "Deep/Old/Money/Bank.md"].map(|rel| ignored(&workspace, rel));
    block_on(crate::commands::pages::delete_page(
        "Deep/Old/Money".into(),
        workspace.state(),
    ))
    .expect("delete");
    let deleted = status(&workspace);

    artifact(
        "a_marked_page_keeps_its_mark_through_moves_and_renames",
        &[("workspace", &workspace)],
    );
    assert_eq!(
        roots,
        [["Archive/Finance"], ["Archive/Money"], ["Old/Money"]]
    );
    assert_eq!(deep.private_roots, ["Deep/Old/Money"]);
    assert_eq!(
        deep.private_page_ids,
        ["Deep/Old/Money", "Deep/Old/Money/Bank"]
    );
    assert_eq!(deep_ignored, [true, true]);
    assert!(deleted.private_roots.is_empty());
}

#[test]
fn an_archived_private_page_never_reaches_git_in_plaintext() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Work.md", "# Work\n");
    workspace.write("Work/Plan.md", "# Plan\n\nsecret-plan-7731\n");
    generate(&workspace);
    set_private(&workspace, &["Finance", "Work"], true).expect("mark");
    commit(&workspace);

    let keys = ["Finance", "Work/Plan"].map(|id| {
        block_on(crate::commands::pages::delete_page(
            id.to_string(),
            workspace.state(),
        ))
        .expect("delete_page")
        .expect("archive key")
    });
    git(workspace.root(), &["add", "-A", "-f"]);
    let staged_while_archived = git(workspace.root(), &["ls-files"]);
    git(workspace.root(), &["reset"]);
    commit(&workspace);
    let tree_while_archived = committed_tree(workspace.root());
    set_private(&workspace, &["Work"], false).expect("make the parent public");
    let restored = keys.map(|key| {
        block_on(crate::commands::pages::restore_archived_page(
            key,
            workspace.state(),
        ))
        .expect("restore")
    });
    git(workspace.root(), &["add", "-A"]);
    let staged = git(workspace.root(), &["ls-files"]);
    commit(&workspace);
    let tree = committed_tree(workspace.root());

    artifact(
        "an_archived_private_page_never_reaches_git_in_plaintext",
        &[("workspace", &workspace)],
    );
    assert_eq!(restored, ["Finance", "Work/Plan"]);
    for hidden in [&staged_while_archived, &tree_while_archived] {
        assert_holds_none(hidden, &["Finance", "Bank", "secret-balance-4242", "Plan"]);
    }
    assert_eq!(status(&workspace).private_roots, ["Finance", "Work/Plan"]);
    assert_eq!(
        workspace.read("Finance.md"),
        "# Finance\n\nsecret-balance-4242\n"
    );
    assert_holds_none(&staged, &["Finance", "Bank", "Plan", "card"]);
    assert_holds_none(
        &tree,
        &[
            "Finance",
            "Bank",
            "card",
            "Plan",
            "secret-balance-4242",
            "secret-plan-7731",
        ],
    );
}

#[test]
fn an_attachment_stays_private_after_its_page_is_archived_before_a_commit() {
    let workspace = repo();
    workspace.write("Work.md", "# Work\n");
    generate(&workspace);
    set_private(&workspace, &["Work"], true).expect("mark");
    commit(&workspace);
    for (page, asset) in [("Diary", "diary.png"), ("Work/Plan", "plan.png")] {
        let up = "../".repeat(page.matches('/').count());
        workspace.write(
            &format!("{page}.md"),
            &format!("# Page\n\n![]({up}assets/{asset})\n"),
        );
        workspace.write_bytes(&format!("assets/{asset}"), b"secret-image-6060");
    }
    set_private(&workspace, &["Diary"], true).expect("mark");

    let keys = ["Diary", "Work/Plan"].map(|id| {
        block_on(crate::commands::pages::delete_page(
            id.to_string(),
            workspace.state(),
        ))
        .expect("delete_page")
        .expect("archive key")
    });
    vault::decrypt(workspace.root(), &[], workspace.state().key_store.as_ref()).expect("reopen");
    commit(&workspace);
    let while_archived = committed_tree(workspace.root());
    for key in keys {
        block_on(crate::commands::pages::restore_archived_page(
            key,
            workspace.state(),
        ))
        .expect("restore");
    }
    set_private(&workspace, &["Diary"], false).expect("make public");
    commit(&workspace);
    let made_public = committed_tree(workspace.root());

    artifact(
        "an_attachment_stays_private_after_its_page_is_archived_before_a_commit",
        &[("workspace", &workspace)],
    );
    assert_holds_none(
        &while_archived,
        &["diary.png", "plan.png", "secret-image-6060"],
    );
    assert!(made_public.contains("assets/diary.png"));
    assert_holds_none(&made_public, &["plan.png"]);
}

#[test]
fn an_asset_is_private_only_when_only_private_pages_use_it() {
    let workspace = repo();
    workspace.write("Finance.md", "# Finance\n\n![](assets/card.png)\n");
    workspace.write("Finance/Bank.md", "# Bank\n\n![](../assets/shared.png)\n");
    workspace.write("Home.md", "# Home\n\n![](assets/shared.png)\n");
    workspace.write_bytes("assets/card.png", b"card");
    workspace.write_bytes("assets/shared.png", b"shared");
    workspace.write_bytes("assets/unused.png", b"unused");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);
    let shared_tree = git(workspace.root(), &["ls-tree", "-r", "--name-only", "HEAD"]);

    workspace.write("Home.md", "# Home\n");
    commit(&workspace);
    let private_tree = git(workspace.root(), &["ls-tree", "-r", "--name-only", "HEAD"]);

    artifact(
        "an_asset_is_private_only_when_only_private_pages_use_it",
        &[("workspace", &workspace)],
    );
    assert!(!shared_tree.contains("assets/card.png"));
    assert!(shared_tree.contains("assets/shared.png"));
    assert!(shared_tree.contains("assets/unused.png"));
    assert!(!private_tree.contains("assets/shared.png"));
    assert!(private_tree.contains("assets/unused.png"));
    assert!(workspace.root().join("assets/shared.png").is_file());
}

#[test]
fn exclude_block_lists_exactly_the_private_set() {
    let workspace = repo();
    workspace.write(".git/info/exclude", "# user line\n*.tmp\n");
    workspace.write("Q1 [draft].md", "# Q1 [draft]\n\n![](assets/q.png)\n");
    workspace.write("Q1 [draft]/Sub.md", "# Sub\n");
    workspace.write("Home.md", "# Home\n");
    workspace.write_bytes("assets/q.png", b"q");
    generate(&workspace);

    set_private(&workspace, &["Q1 [draft]"], true).expect("mark");
    let exclude = workspace.read(".git/info/exclude");

    artifact(
        "exclude_block_lists_exactly_the_private_set",
        &[("workspace", &workspace)],
    );
    assert!(exclude.starts_with("# user line\n*.tmp\n"), "{exclude}");
    assert!(ignored(&workspace, "Q1 [draft].md"));
    assert!(ignored(&workspace, "Q1 [draft]/Sub.md"));
    assert!(ignored(&workspace, "assets/q.png"));
    assert!(ignored(&workspace, "notes.tmp"));
    assert!(!ignored(&workspace, "Home.md"));
    assert!(!ignored(&workspace, "Q1 d.md"));

    set_private(&workspace, &["Q1 [draft]"], false).expect("unmark");
    assert_eq!(workspace.read(".git/info/exclude"), "# user line\n*.tmp\n");
}

#[test]
fn exclude_lines_that_are_not_utf8_survive_a_mark() {
    let workspace = repo();
    let user_lines = b"# caf\xe9\n.env\n";
    workspace.write_bytes(".git/info/exclude", user_lines);
    workspace.write("Diary.md", "# Diary\n");
    generate(&workspace);

    set_private(&workspace, &["Diary"], true).expect("mark");

    let exclude = std::fs::read(workspace.root().join(".git/info/exclude")).expect("exclude");
    assert!(exclude.starts_with(user_lines), "{exclude:?}");
    assert!(ignored(&workspace, ".env"));
    assert!(ignored(&workspace, "Diary.md"));
}

#[cfg(unix)]
#[test]
fn a_blob_that_cannot_be_removed_fails_the_commit() {
    use std::os::unix::fs::PermissionsExt;
    let workspace = repo();
    workspace.write("Diary.md", "# Diary\n");
    workspace.write("Diary/Monday.md", "# Monday\n");
    generate(&workspace);
    set_private(&workspace, &["Diary"], true).expect("mark");
    commit(&workspace);
    std::fs::remove_file(workspace.root().join("Diary/Monday.md")).expect("delete");
    let blobs = workspace.root().join(".aether/vault/files");
    let mode = |m| std::fs::set_permissions(&blobs, std::fs::Permissions::from_mode(m));
    mode(0o555).expect("read-only blobs");

    let result = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");

    mode(0o755).expect("writable blobs");
    assert!(!result.success, "the commit kept a deleted page's blob");
}

#[test]
fn making_a_bare_page_private_creates_its_file_first() {
    let workspace = repo();
    workspace.write("Work/a.md", "# a\n");
    generate(&workspace);

    let marked = set_private(&workspace, &["Work"], true).expect("mark");

    assert_eq!(workspace.read("Work.md"), "# Work\n");
    assert_eq!(marked.private_roots, ["Work"]);
    assert_eq!(marked.private_page_ids, ["Work", "Work/a"]);
}

#[test]
fn page_export_leaves_private_sub_pages_out_unless_asked() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Finance/Budget.md", "# Budget\n");
    generate(&workspace);
    set_private(&workspace, &["Finance/Bank"], true).expect("mark");
    let out = TempDir::new().expect("out");
    let names = |include: bool| {
        let dest = out.path().join(format!("{include}.zip"));
        block_on(crate::commands::transfer::export_page_zip(
            "Finance".to_string(),
            workspace.read("Finance.md"),
            dest.to_string_lossy().into_owned(),
            include,
            workspace.state(),
        ))
        .expect("export");
        let archive =
            zip::ZipArchive::new(std::fs::File::open(dest).expect("zip")).expect("read zip");
        let mut names: Vec<String> = archive
            .file_names()
            .map(|n| n.expect("name").into_owned())
            .collect();
        names.sort();
        names
    };

    let without = names(false);
    let with = names(true);

    save_text_artifact(
        "page_export_leaves_private_sub_pages_out_unless_asked",
        &format!("without: {without:?}\nwith: {with:?}"),
    );
    assert_eq!(without, ["Finance.md", "Finance/Budget.md"]);
    assert_eq!(
        with,
        [
            "Finance.md",
            "Finance/Bank.md",
            "Finance/Budget.md",
            "assets/card.png"
        ]
    );
}

#[test]
fn workspace_export_leaves_private_pages_out_unless_asked() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    let out = TempDir::new().expect("out");
    let names = |include: bool| {
        let dest = out.path().join(format!("{include}.zip"));
        block_on(crate::commands::transfer::export_workspace_zip(
            dest.to_string_lossy().into_owned(),
            include,
            workspace.state(),
        ))
        .expect("export");
        let archive =
            zip::ZipArchive::new(std::fs::File::open(dest).expect("zip")).expect("read zip");
        let mut names: Vec<String> = archive
            .file_names()
            .map(|n| n.expect("name").into_owned())
            .collect();
        names.sort();
        names
    };

    let without = names(false);
    let with = names(true);

    save_text_artifact(
        "workspace_export_leaves_private_pages_out_unless_asked",
        &format!("without: {without:?}\nwith: {with:?}"),
    );
    assert_eq!(without, ["Home.md", "assets/"]);
    assert_eq!(
        with,
        [
            "Finance.md",
            "Finance/",
            "Finance/Bank.md",
            "Home.md",
            "assets/",
            "assets/card.png"
        ]
    );
}

#[cfg(unix)]
#[test]
fn workspace_export_leaves_out_a_page_that_links_to_a_private_one() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    std::os::unix::fs::symlink(
        workspace.root().join("Finance.md"),
        workspace.root().join("Alias.md"),
    )
    .expect("link page");
    let out = TempDir::new().expect("out");
    let dest = out.path().join("export.zip");

    block_on(crate::commands::transfer::export_workspace_zip(
        dest.to_string_lossy().into_owned(),
        false,
        workspace.state(),
    ))
    .expect("export");

    let archive = zip::ZipArchive::new(std::fs::File::open(dest).expect("zip")).expect("read zip");
    let mut names: Vec<String> = archive
        .file_names()
        .map(|n| n.expect("name").into_owned())
        .collect();
    names.sort();
    assert_eq!(names, ["Home.md", "assets/"]);
}

struct Clones {
    _remote: TempDir,
    remote: std::path::PathBuf,
    a: TestWorkspace,
    b: TestWorkspace,
    key: String,
}

fn clones() -> Clones {
    let remote_dir = TempDir::new().expect("remote");
    let remote = remote_dir.path().join("notes.git");
    git(
        remote_dir.path(),
        &["init", "-q", "--bare", "-b", "main", "notes.git"],
    );
    let a = repo();
    finance_pages(&a);
    let key = generate(&a);
    set_private(&a, &["Finance"], true).expect("mark");
    commit(&a);
    let url = remote.to_string_lossy().into_owned();
    git(a.root(), &["remote", "add", "origin", &url]);
    git(a.root(), &["push", "-q", "-u", "origin", "main"]);
    let b = workspace();
    git(b.root(), &["clone", "-q", &url, "."]);
    identify(b.root());
    Clones {
        _remote: remote_dir,
        remote,
        a,
        b,
        key,
    }
}

fn remote_objects(remote: &Path) -> String {
    let out = git_out(remote, &["cat-file", "--batch-all-objects", "--batch"]);
    String::from_utf8_lossy(&out.stdout).into_owned()
}

#[test]
fn private_pages_sync_between_clones_only_with_the_key() {
    let c = clones();

    let locked = status(&c.b);
    let locked_tree = c.b.tree();
    let unlocked = enter(&c.b, &c.key).expect("enter key");
    c.a.write(
        "Finance/Bank.md",
        "# Bank\n\nedited on A\n\n![](../assets/card.png)\n",
    );
    commit(&c.a);
    assert!(push(&c.a).success);
    let pulled = pull(&c.b);

    artifact(
        "private_pages_sync_between_clones_only_with_the_key",
        &[("a", &c.a), ("b", &c.b)],
    );
    assert!(locked.has_vault && !locked.unlocked);
    assert_eq!(locked.locked_count, 3);
    assert!(locked.private_page_ids.is_empty());
    assert!(!locked_tree
        .iter()
        .any(|p| p.starts_with("Finance") || p == "assets/card.png"));
    assert_eq!(unlocked.private_roots, ["Finance"]);
    assert_eq!(unlocked.locked_count, 0);
    assert!(pulled.success, "{:?}", pulled.error);
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nsecret-balance-4242\n");
    assert_eq!(
        c.b.read("Finance/Bank.md"),
        "# Bank\n\nedited on A\n\n![](../assets/card.png)\n"
    );
    assert_eq!(
        std::fs::read(c.b.root().join("assets/card.png")).expect("card"),
        b"\x89PNG card-image-bytes"
    );
    assert_eq!(changed_count(&c.b), 0);
    assert_holds_none(
        &remote_objects(&c.remote),
        &[
            "Finance",
            "Bank",
            "card",
            "secret-balance-4242",
            "edited on A",
        ],
    );
}

#[test]
fn unmarking_on_one_clone_makes_the_page_public_on_the_other() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");

    set_private(&c.a, &["Finance"], false).expect("unmark");
    commit(&c.a);
    assert!(push(&c.a).success);
    let pulled = pull(&c.b);

    artifact(
        "unmarking_on_one_clone_makes_the_page_public_on_the_other",
        &[("a", &c.a), ("b", &c.b)],
    );
    assert!(pulled.success, "{:?}", pulled.error);
    assert!(status(&c.b).private_roots.is_empty());
    let tracked = git(c.b.root(), &["ls-files"]);
    assert!(tracked.contains("Finance.md") && tracked.contains("Finance/Bank.md"));
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nsecret-balance-4242\n");
    assert!(!c.b.read(".git/info/exclude").contains("Finance"));
    assert_eq!(changed_count(&c.b), 0);
    assert_eq!(git(c.b.root(), &["status", "--porcelain"]), "");
}

#[test]
fn pull_refuses_while_private_changes_are_uncommitted() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");

    c.b.write("Finance.md", "# Finance\n\nedited on B\n");
    let changed = changed_count(&c.b);
    let pulled = pull(&c.b);

    artifact(
        "pull_refuses_while_private_changes_are_uncommitted",
        &[("b", &c.b)],
    );
    assert_eq!(changed, 1);
    assert!(!pulled.success);
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nedited on B\n");
}

#[test]
fn a_pull_that_fails_on_a_damaged_blob_leaves_the_private_pages_in_place() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write_bytes(".aether/vault/files/damaged.enc", b"not a sealed blob");
    git(c.a.root(), &["add", ".aether/vault/files/damaged.enc"]);
    git(c.a.root(), &["commit", "-q", "-m", "damaged blob"]);
    assert!(push(&c.a).success);

    let pulled = pull(&c.b);

    artifact(
        "a_pull_that_fails_on_a_damaged_blob_leaves_the_private_pages_in_place",
        &[("b", &c.b)],
    );
    assert!(!pulled.success);
    assert_eq!(
        pulled.error.as_deref(),
        Some("A private page could not be decrypted: its encrypted copy in .aether/vault is damaged or was changed outside Aether.")
    );
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nsecret-balance-4242\n");
    assert!(c.b.root().join("Finance/Bank.md").is_file());
    assert!(!c.b.root().join(".git/aether-stash").exists());
}

fn conflicted() -> Clones {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write(
        "Finance/Bank.md",
        "# Bank\n\nline one\nline two from A\nline three\n\n![](../assets/card.png)\n",
    );
    c.a.write("Home.md", "# Home\n\nhello from A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    c.b.write(
        "Finance/Bank.md",
        "# Bank\n\nline one\nline two from B\nline three\n\n![](../assets/card.png)\n",
    );
    c.b.write("Home.md", "# Home\n\nhello from B\n");
    commit(&c.b);
    c
}

#[test]
fn conflicting_edits_list_both_files_and_resolve_into_a_merge_commit() {
    let c = conflicted();

    let pulled = pull(&c.b);
    let found = conflicts(&c.b);
    resolve(&c.b, "Home.md", ConflictResolution::Theirs);
    let early = finish(&c.b);
    let merged_bank =
        "# Bank\n\nline one\nline two from both\nline three\n\n![](../assets/card.png)\n";
    resolve(
        &c.b,
        "Finance/Bank.md",
        ConflictResolution::Text {
            content: merged_bank.to_string(),
        },
    );
    let finished = finish(&c.b);
    let pushed = push(&c.b);
    let a_pulled = pull(&c.a);

    artifact(
        "conflicting_edits_list_both_files_and_resolve_into_a_merge_commit",
        &[("a", &c.a), ("b", &c.b)],
    );
    assert!(!pulled.success);
    let summary: Vec<(&str, bool, bool)> = found
        .iter()
        .map(|f| (f.path.as_str(), f.is_private, f.pick_only))
        .collect();
    assert_eq!(
        summary,
        [("Finance/Bank.md", true, false), ("Home.md", false, false)]
    );
    let bank_chunks = serde_json::to_value(&found[0].chunks).expect("json");
    assert_eq!(
        bank_chunks,
        serde_json::json!([
            {"kind": "same", "text": "# Bank\n\nline one\n"},
            {"kind": "conflict", "ours": "line two from B\n", "theirs": "line two from A\n"},
            {"kind": "same", "text": "line three\n\n![](../assets/card.png)\n"},
        ])
    );
    assert!(matches!(early, SyncOutcome::Failed { .. }), "{early:?}");
    assert!(
        matches!(finished, SyncOutcome::Synced { .. }),
        "{finished:?}"
    );
    assert!(pushed.success, "{:?}", pushed.error);
    assert!(a_pulled.success, "{:?}", a_pulled.error);
    assert_eq!(c.b.read("Finance/Bank.md"), merged_bank);
    assert_eq!(c.a.read("Finance/Bank.md"), merged_bank);
    assert_eq!(c.a.read("Home.md"), "# Home\n\nhello from A\n");
    assert!(conflicts(&c.b).is_empty());
    assert_eq!(changed_count(&c.b), 0);
    assert_eq!(
        git(c.b.root(), &["rev-list", "--count", "--merges", "HEAD"]),
        "1\n"
    );
    assert_holds_none(
        &remote_objects(&c.remote),
        &["line two from", "secret-balance-4242"],
    );
}

#[test]
fn abort_merge_restores_the_state_before_the_pull() {
    let c = conflicted();
    let head = git(c.b.root(), &["rev-parse", "HEAD"]);
    let bank = c.b.read("Finance/Bank.md");

    let pulled = pull(&c.b);
    let aborted = block_on(crate::commands::git::git_abort_merge(c.b.state())).expect("abort");

    artifact(
        "abort_merge_restores_the_state_before_the_pull",
        &[("b", &c.b)],
    );
    assert!(!pulled.success);
    assert!(aborted.success, "{:?}", aborted.error);
    assert_eq!(git(c.b.root(), &["rev-parse", "HEAD"]), head);
    assert_eq!(c.b.read("Finance/Bank.md"), bank);
    assert_eq!(c.b.read("Home.md"), "# Home\n\nhello from B\n");
    assert!(conflicts(&c.b).is_empty());
    assert_eq!(changed_count(&c.b), 0);
    assert_eq!(git(c.b.root(), &["status", "--porcelain"]), "");
}

#[test]
fn abort_merge_keeps_edits_made_while_conflicts_waited() {
    let c = conflicted();
    c.a.write("From A.md", "# From A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    c.b.write("Ideas.md", "# Ideas\n\none\n");
    commit(&c.b);

    let pulled = pull(&c.b);
    c.b.write(
        "Ideas.md",
        "# Ideas\n\none\ntwo written during the conflict\n",
    );
    let aborted = block_on(crate::commands::git::git_abort_merge(c.b.state())).expect("abort");

    assert!(!pulled.success);
    assert!(aborted.success, "{:?}", aborted.error);
    assert_eq!(
        c.b.read("Ideas.md"),
        "# Ideas\n\none\ntwo written during the conflict\n"
    );
    assert_eq!(c.b.read("Home.md"), "# Home\n\nhello from B\n");
    assert!(!c.b.root().join("From A.md").exists());
    assert!(conflicts(&c.b).is_empty());
}

#[test]
fn the_same_new_private_page_on_both_clones_is_a_conflict() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write("Finance/New.md", "# New\n\nfrom A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    c.b.write("Finance/New.md", "# New\n\nfrom B\n");
    commit(&c.b);

    let pulled = pull(&c.b);
    let found = conflicts(&c.b);
    resolve(&c.b, "Finance/New.md", ConflictResolution::Ours);
    let finished = finish(&c.b);
    assert!(push(&c.b).success);
    let a_pulled = pull(&c.a);

    artifact(
        "the_same_new_private_page_on_both_clones_is_a_conflict",
        &[("a", &c.a), ("b", &c.b)],
    );
    assert!(!pulled.success);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].path, "Finance/New.md");
    assert!(found[0].is_private);
    assert!(
        matches!(finished, SyncOutcome::Synced { .. }),
        "{finished:?}"
    );
    assert!(a_pulled.success, "{:?}", a_pulled.error);
    assert_eq!(c.a.read("Finance/New.md"), "# New\n\nfrom B\n");
    assert_eq!(
        sealed_paths(&c.a),
        [
            "Finance.md",
            "Finance/Bank.md",
            "Finance/New.md",
            "assets/card.png"
        ]
    );
    assert_eq!(changed_count(&c.a), 0);
}

fn sync(workspace: &TestWorkspace) -> SyncOutcome {
    block_on(crate::commands::git::git_sync(workspace.state())).expect("git_sync")
}

#[test]
fn a_sync_pulls_then_pushes_and_says_which_it_did() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write("Home.md", "# Home\n\nhello from A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    c.b.write("Plans.md", "# Plans\n");
    commit(&c.b);

    let b_synced = sync(&c.b);
    let a_synced = sync(&c.a);
    let a_again = sync(&c.a);

    artifact(
        "a_sync_pulls_then_pushes_and_says_which_it_did",
        &[("a", &c.a), ("b", &c.b)],
    );
    assert_eq!(
        b_synced,
        SyncOutcome::Synced {
            pulled: true,
            pushed: true
        }
    );
    assert_eq!(
        a_synced,
        SyncOutcome::Synced {
            pulled: true,
            pushed: false
        }
    );
    assert_eq!(
        a_again,
        SyncOutcome::Synced {
            pulled: false,
            pushed: false
        }
    );
    assert_eq!(c.a.read("Plans.md"), "# Plans\n");
    assert_eq!(c.b.read("Home.md"), "# Home\n\nhello from A\n");
}

fn forget_key(workspace: &TestWorkspace) {
    let vault: serde_json::Value =
        serde_json::from_str(&workspace.read(".aether/vault/vault.json")).expect("vault.json");
    let vault_id = vault["vaultId"].as_str().expect("vault id");
    workspace
        .state()
        .key_store
        .delete(vault_id)
        .expect("forget the key");
}

#[test]
fn a_sync_never_merges_a_staged_private_page_into_its_commit() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    forget_key(&c.b);
    c.a.write("Home.md", "# Home\n\nhello from A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    c.b.write("Plans.md", "# Plans\n");
    commit(&c.b);
    git(c.b.root(), &["add", "-f", "Finance.md"]);

    let synced = sync(&c.b);

    artifact(
        "a_sync_never_merges_a_staged_private_page_into_its_commit",
        &[("b", &c.b)],
    );
    assert_eq!(
        synced,
        SyncOutcome::Failed {
            pulled: false,
            error: git::UNCOMMITTED.to_string()
        }
    );
    assert_holds_none(&remote_objects(&c.remote), &["secret-balance-4242"]);
    assert_holds_none(&committed_tree(c.b.root()), &["secret-balance-4242"]);
}

#[test]
fn a_sync_that_conflicts_stops_before_pushing() {
    let c = conflicted();
    let remote_head = git(&c.remote, &["rev-parse", "main"]);

    let synced = sync(&c.b);

    artifact("a_sync_that_conflicts_stops_before_pushing", &[("b", &c.b)]);
    assert_eq!(synced, SyncOutcome::Conflicts);
    assert!(git::merge_in_progress(c.b.root()));
    assert_eq!(git(&c.remote, &["rev-parse", "main"]), remote_head);
    assert_eq!(conflicts(&c.b).len(), 2);
}

#[test]
fn the_app_refuses_to_commit_while_a_sync_is_stopped_on_conflicts() {
    let c = conflicted();
    sync(&c.b);
    let head = git(c.b.root(), &["rev-parse", "HEAD"]);

    let committed = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        c.b.state(),
    ))
    .expect("git_commit");

    assert!(!committed.success);
    assert_eq!(
        committed.error.as_deref(),
        Some("A sync is stopped on conflicts. Finish or cancel it, then commit.")
    );
    assert_eq!(git(c.b.root(), &["rev-parse", "HEAD"]), head);
    assert!(git::merge_in_progress(c.b.root()));
}

#[test]
fn git_is_on_as_set_and_when_unset_in_a_repository_only() {
    let enabled = |workspace: &TestWorkspace| {
        block_on(crate::commands::git::git_is_enabled(workspace.state())).expect("git_is_enabled")
    };
    let plain = workspace();
    let unset = repo();
    let off = repo();
    off.state().settings.write().expect("settings").git_enabled = Some(false);
    let on = workspace();
    on.state().settings.write().expect("settings").git_enabled = Some(true);

    assert!(!enabled(&plain));
    assert!(enabled(&unset));
    assert!(!enabled(&off));
    assert!(enabled(&on));
}

fn removable(workspace: &TestWorkspace) -> Result<(), String> {
    let state = workspace.state();
    block_on(crate::commands::git::with_vault(
        &state,
        |root, ignored, _| crate::git::sync::check_removable(root, ignored),
    ))
    .expect("check_removable")
}

#[test]
fn a_workspace_is_removable_only_when_the_remote_has_everything() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    let clean = removable(&c.b);
    c.b.write("Finance.md", "# Finance\n\nsecret-balance-5555\n");
    let private_edit = removable(&c.b);
    commit(&c.b);
    let unpushed = removable(&c.b);
    let synced = sync(&c.b);
    let after_sync = removable(&c.b);

    artifact(
        "a_workspace_is_removable_only_when_the_remote_has_everything",
        &[("b", &c.b)],
    );
    let refused = Err(crate::git::sync::UNSYNCED.to_string());
    assert_eq!(clean, Ok(()));
    assert_eq!(private_edit, refused);
    assert_eq!(unpushed, refused);
    assert_eq!(
        synced,
        SyncOutcome::Synced {
            pulled: false,
            pushed: true
        }
    );
    assert_eq!(after_sync, Ok(()));
}

#[test]
fn a_workspace_whose_private_state_is_damaged_is_not_removable() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.b.write("Finance.md", "# Finance\n\nsecret-balance-5555\n");
    std::fs::write(vault::state_file(c.b.root()), "{").expect("damage state");

    let refused = removable(&c.b).expect_err("refused");

    assert!(refused.contains(".git/aether-vault.json"), "{refused}");
}

#[test]
fn a_workspace_with_commits_and_no_upstream_is_not_removable() {
    let workspace = repo();
    workspace.write("Home.md", "# Home\n");
    commit(&workspace);

    assert_eq!(
        removable(&workspace),
        Err(crate::git::sync::UNSYNCED.to_string())
    );
}

#[test]
fn key_commands_generate_show_and_enter() {
    let workspace = workspace();
    workspace.write("Home.md", "# Home\n");
    let before = status(&workspace);
    let no_key = block_on(crate::commands::vault::vault_set_private(
        vec!["Home".into()],
        true,
        workspace.state(),
    ));

    let key = generate(&workspace);
    let shown = block_on(crate::commands::vault::vault_show_key(workspace.state())).expect("show");
    let again = block_on(crate::commands::vault::vault_generate_key(
        workspace.state(),
    ));
    let after = status(&workspace);

    artifact(
        "key_commands_generate_show_and_enter",
        &[("workspace", &workspace)],
    );
    assert!(!before.has_vault && !before.unlocked);
    assert!(no_key.is_err());
    assert!(workspace.root().join(".git").is_dir());
    assert!(key.starts_with("aether-key-"));
    assert_eq!(key.len(), "aether-key-".len() + 43);
    assert_eq!(shown, key);
    assert!(again.is_err());
    assert!(after.has_vault && after.unlocked);
}

#[test]
fn duplicating_a_private_page_makes_the_copy_private() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");

    let copy = block_on(crate::commands::pages::duplicate_page(
        "Finance".to_string(),
        workspace.state(),
    ))
    .expect("duplicate_page");
    commit(&workspace);

    let tree = committed_tree(workspace.root());
    artifact(
        "duplicating_a_private_page_makes_the_copy_private",
        &[("workspace", &workspace)],
    );
    assert_eq!(copy.id, "Finance (Copy)");
    assert!(status(&workspace)
        .private_roots
        .contains(&"Finance (Copy)".to_string()));
    assert_holds_none(&tree, &["Finance", "secret-balance-4242"]);
}

#[test]
fn pins_of_private_pages_stay_out_of_the_committed_settings() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Plans.md", "# Plans\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    workspace.pin(&["Home", "Finance/Bank", "Plans"]);
    let after_pin = workspace.read(".aether/settings.json");
    set_private(&workspace, &["Plans"], true).expect("mark plans");
    let after_mark = workspace.read(".aether/settings.json");
    commit(&workspace);
    let tree = committed_tree(workspace.root());
    let reloaded = crate::settings::load(workspace.root());
    set_private(&workspace, &["Plans"], false).expect("unmark plans");
    let after_unmark = workspace.read(".aether/settings.json");

    save_text_artifact(
        "pins_of_private_pages_stay_out_of_the_committed_settings",
        &format!(
            "after pin\n{after_pin}\nafter mark\n{after_mark}\nafter unmark\n{after_unmark}\ntree\n{tree}"
        ),
    );
    assert!(!after_pin.contains("Bank") && after_pin.contains("Plans"));
    assert!(!after_mark.contains("Plans") && after_mark.contains("Home"));
    assert_holds_none(&tree, &["Bank", "Plans"]);
    let mut pins = reloaded.pinned_page_ids.expect("pins");
    pins.sort();
    assert_eq!(pins, ["Finance/Bank", "Home", "Plans"]);
    assert!(after_unmark.contains("Plans") && !after_unmark.contains("Bank"));
}

#[test]
fn commit_refuses_while_a_public_page_links_to_a_private_page() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Home.md", "# Home\n\n[Bank](Finance/Bank.md)\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    let refused = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");
    let log = git_out(workspace.root(), &["log", "--oneline"]);
    workspace.write("Home.md", "# Home\n\nsee [[bank]]\n");
    let wikilink = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");
    workspace.write("Home.md", "# Home\n\nhello\n");
    commit(&workspace);
    let tree = committed_tree(workspace.root());

    artifact(
        "commit_refuses_while_a_public_page_links_to_a_private_page",
        &[("workspace", &workspace)],
    );
    assert!(!refused.success);
    assert!(refused.error.expect("error").contains("Home"));
    assert!(log.stdout.is_empty(), "a commit was made");
    assert!(
        !wikilink.success,
        "a wikilink to a private page was committed"
    );
    assert_holds_none(&tree, &["Bank", "secret-balance-4242"]);
}

#[test]
fn a_settings_file_aether_cannot_read_does_not_block_a_commit_without_private_pages() {
    let workspace = repo();
    workspace.write("Home.md", "# Home\n");
    workspace.write(".aether/settings.json", "{ \"interfaceZoom\": \"big\" }");
    let result = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");

    assert!(result.success, "commit refused: {:?}", result.error);
    assert_eq!(
        workspace.read(".aether/settings.json"),
        "{ \"interfaceZoom\": \"big\" }"
    );
}

#[test]
fn commit_refuses_a_wikilink_to_a_private_page_by_its_shown_title() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Finance/Plan.md", "# **Q3** plan\n\nsecret-q3-7777\n");
    workspace.write("Home.md", "# Home\n\nsee [[Q3 plan]]\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    let refused = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");

    artifact(
        "commit_refuses_a_wikilink_to_a_private_page_by_its_shown_title",
        &[("workspace", &workspace)],
    );
    assert!(
        !refused.success,
        "a wikilink to a private page was committed"
    );
}

#[test]
fn commit_refuses_a_wikilink_to_a_private_page_whose_title_has_brackets() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Finance/Plan.md", "# Plan [v2]\n\nsecret-v2-5555\n");
    workspace.write("Home.md", "# Home\n\nsee [[Plan [v2]]]\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    let refused = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");

    artifact(
        "commit_refuses_a_wikilink_to_a_private_page_whose_title_has_brackets",
        &[("workspace", &workspace)],
    );
    assert!(
        !refused.success,
        "a wikilink to a private page was committed"
    );
}

#[test]
fn commit_refuses_a_wikilink_to_a_private_page_whose_title_has_double_brackets() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Finance/Plan.md", "# Plan [[v2]\n\nsecret-v2-5555\n");
    workspace.write("Home.md", "# Home\n\nsee [[Plan [[v2]]]\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    let refused = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");

    artifact(
        "commit_refuses_a_wikilink_to_a_private_page_whose_title_has_double_brackets",
        &[("workspace", &workspace)],
    );
    assert!(
        !refused.success,
        "a wikilink to a private page was committed"
    );
}

#[test]
fn saving_a_private_page_keeps_its_new_asset_out_of_git_at_once() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);
    workspace.write_bytes("assets/new.png", b"new-image-bytes");
    block_on(crate::commands::pages::save_page(
        workspace.handle().clone(),
        "Finance/Bank".to_string(),
        "# Bank\n\n![](../assets/new.png)\n".to_string(),
        workspace.state(),
    ))
    .expect("save_page");
    git(workspace.root(), &["add", "-A"]);
    let staged = git(workspace.root(), &["ls-files"]);

    artifact(
        "saving_a_private_page_keeps_its_new_asset_out_of_git_at_once",
        &[("workspace", &workspace)],
    );
    assert_holds_none(&staged, &["new.png"]);
}

#[test]
fn marking_untracks_a_page_at_once() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    commit(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    workspace.write("Finance.md", "# Finance\n\nnew-secret-after-marking\n");
    git(workspace.root(), &["add", "-A"]);
    git(workspace.root(), &["commit", "-q", "-m", "terminal"]);
    let tree = committed_tree(workspace.root());

    artifact(
        "marking_untracks_a_page_at_once",
        &[("workspace", &workspace)],
    );
    assert_holds_none(&tree, &["new-secret-after-marking", "Finance.md"]);
}

#[test]
fn a_private_asset_stays_private_through_moves_and_lost_links() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);
    workspace.write("Finance.md", "# Finance\n\n![](assets/card.png)\n");
    workspace.write("Finance/Bank.md", "# Bank\n");
    commit(&workspace);
    workspace.write("Archive.md", "# Archive\n");
    block_on(crate::commands::pages::move_page(
        workspace.handle().clone(),
        "Finance".to_string(),
        "Archive".to_string(),
        workspace.state(),
    ))
    .expect("move_page");
    let card_ignored_after_move = ignored(&workspace, "assets/card.png");
    commit(&workspace);
    workspace.write("Archive/Finance.md", "# Finance\n");
    commit(&workspace);
    let tree = committed_tree(workspace.root());

    artifact(
        "a_private_asset_stays_private_through_moves_and_lost_links",
        &[("workspace", &workspace)],
    );
    assert!(card_ignored_after_move);
    assert_holds_none(&tree, &["card", "secret-balance-4242"]);
}

#[test]
fn a_damaged_blob_leaves_no_plaintext_behind() {
    let c = clones();
    let blobs: Vec<String> =
        c.b.tree()
            .into_iter()
            .filter(|p| p.starts_with(".aether/vault/files/"))
            .collect();
    let last = blobs.last().expect("a blob");
    let mut bytes = std::fs::read(c.b.root().join(last)).expect("read blob");
    let end = bytes.len() - 1;
    bytes[end] ^= 1;
    c.b.write_bytes(last, &bytes);

    let entered = enter(&c.b, &c.key);

    artifact("a_damaged_blob_leaves_no_plaintext_behind", &[("b", &c.b)]);
    assert!(entered.is_err());
    assert!(!c
        .b
        .tree()
        .iter()
        .any(|p| p.starts_with("Finance") || p == "assets/card.png"));
}

#[test]
fn a_blob_whose_page_lost_its_mark_stays_private() {
    let c = clones();
    for p in c.a.tree() {
        if p.starts_with(".aether/vault/roots/") {
            std::fs::remove_file(c.a.root().join(&p)).expect("remove root blob");
        }
    }
    git(c.a.root(), &["add", "-A"]);
    git(c.a.root(), &["commit", "-q", "-m", "terminal"]);
    git(c.a.root(), &["push", "-q"]);
    git(c.b.root(), &["pull", "-q"]);

    enter(&c.b, &c.key).expect("enter key");
    let st = git(
        c.b.root(),
        &["status", "--porcelain", "--untracked-files=all"],
    );

    artifact(
        "a_blob_whose_page_lost_its_mark_stays_private",
        &[("b", &c.b)],
    );
    assert!(c.b.root().join("Finance.md").is_file());
    assert_holds_none(&st, &["Finance", "card"]);
}

#[test]
fn a_terminal_pull_over_a_local_edit_keeps_both_versions() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write("Finance.md", "# Finance\n\nedited on A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    c.b.write("Finance.md", "# Finance\n\nedited on B\n");
    git(c.b.root(), &["pull", "-q"]);

    let state = c.b.state();
    vault::decrypt(c.b.root(), &[], state.key_store.as_ref()).expect("decrypt");
    let merged = c.b.read("Finance.md");

    artifact(
        "a_terminal_pull_over_a_local_edit_keeps_both_versions",
        &[("b", &c.b)],
    );
    assert!(
        merged.contains("edited on A") && merged.contains("edited on B"),
        "{merged}"
    );
}

#[test]
fn a_merge_never_commits_a_page_this_clone_made_private() {
    let remote_dir = TempDir::new().expect("remote");
    let url = remote_dir
        .path()
        .join("notes.git")
        .to_string_lossy()
        .into_owned();
    git(
        remote_dir.path(),
        &["init", "-q", "--bare", "-b", "main", "notes.git"],
    );
    let a = repo();
    finance_pages(&a);
    let key = generate(&a);
    commit(&a);
    git(a.root(), &["remote", "add", "origin", &url]);
    git(a.root(), &["push", "-q", "-u", "origin", "main"]);
    let b = workspace();
    git(b.root(), &["clone", "-q", &url, "."]);
    identify(b.root());
    b.write("Finance.md", "# Finance\n\nedited on B\n");
    commit(&b);
    assert!(push(&b).success);
    set_private(&a, &["Finance"], true).expect("mark");
    commit(&a);

    let pulled = pull(&a);
    resolve(&a, "Finance.md", ConflictResolution::Theirs);
    let finished = finish(&a);
    let tracked = git(a.root(), &["ls-files"]);
    let tree = committed_tree(a.root());
    assert!(push(&a).success);
    assert!(pull(&b).success);
    enter(&b, &key).expect("enter key");

    artifact(
        "a_merge_never_commits_a_page_this_clone_made_private",
        &[("a", &a), ("b", &b)],
    );
    assert!(!pulled.success);
    assert!(
        matches!(finished, SyncOutcome::Synced { .. }),
        "{finished:?}"
    );
    assert!(!tracked.contains("Finance.md"), "{tracked}");
    assert!(!tree.contains("Finance.md"));
    assert_eq!(b.read("Finance.md"), "# Finance\n\nedited on B\n");
}

#[test]
fn a_pull_of_a_blob_rewritten_to_the_same_text_keeps_the_page() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write("Finance.md", "# Finance\n\nbriefly edited\n");
    commit(&c.a);
    c.a.write("Finance.md", "# Finance\n\nsecret-balance-4242\n");
    commit(&c.a);
    assert!(push(&c.a).success);

    let pulled = pull(&c.b);

    artifact(
        "a_pull_of_a_blob_rewritten_to_the_same_text_keeps_the_page",
        &[("b", &c.b)],
    );
    assert!(pulled.success, "{:?}", pulled.error);
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nsecret-balance-4242\n");
    assert_eq!(changed_count(&c.b), 0);
}

fn bare_private_page() -> TestWorkspace {
    let workspace = repo();
    workspace.write("Work.md", "# Work\n");
    workspace.write("Work/Plan.md", "# Plan\n\nsecret-plan-7731\n");
    workspace.write("Scratch.md", "# Scratch\n");
    generate(&workspace);
    set_private(&workspace, &["Work"], true).expect("mark");
    commit(&workspace);
    std::fs::remove_file(workspace.root().join("Work.md")).expect("remove Work.md");
    workspace
}

#[test]
fn deleting_another_page_keeps_a_bare_private_page_and_its_sub_pages_private() {
    let workspace = bare_private_page();

    block_on(crate::commands::pages::delete_page(
        "Scratch".to_string(),
        workspace.state(),
    ))
    .expect("delete_page");
    git(workspace.root(), &["add", "-A"]);
    let tracked = git(workspace.root(), &["ls-files"]);
    commit(&workspace);
    let tree = committed_tree(workspace.root());

    artifact(
        "deleting_another_page_keeps_a_bare_private_page_and_its_sub_pages_private",
        &[("workspace", &workspace)],
    );
    assert!(!tracked.contains("Plan"), "{tracked}");
    assert_holds_none(&tree, &["Plan", "secret-plan-7731"]);
    assert_eq!(status(&workspace).private_roots, ["Work"]);
}

#[test]
fn a_bare_private_page_is_listed_as_private() {
    let workspace = bare_private_page();

    assert_eq!(status(&workspace).private_page_ids, ["Work", "Work/Plan"]);
}

#[test]
fn a_private_asset_stays_private_after_its_last_page_is_deleted() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);
    for id in ["Finance/Bank", "Finance"] {
        block_on(crate::commands::pages::delete_page(
            id.to_string(),
            workspace.state(),
        ))
        .expect("delete_page");
    }
    git(workspace.root(), &["add", "-A"]);
    let tracked = git(workspace.root(), &["ls-files"]);

    artifact(
        "a_private_asset_stays_private_after_its_last_page_is_deleted",
        &[("workspace", &workspace)],
    );
    assert!(!tracked.contains("card"), "{tracked}");
}

#[test]
fn a_clean_merge_keeps_private_pages_and_marks_from_the_other_clone() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.b.write("Home/New.md", "# New\n\nwritten-on-b\n");
    commit(&c.b);
    set_private(&c.a, &["Home"], true).expect("mark");
    commit(&c.a);
    assert!(push(&c.a).success);

    let pulled = pull(&c.b);
    let tree = committed_tree(c.b.root());

    artifact(
        "a_clean_merge_keeps_private_pages_and_marks_from_the_other_clone",
        &[("b", &c.b)],
    );
    assert!(pulled.success, "{:?}", pulled.error);
    assert_holds_none(&tree, &["written-on-b", "Home/New.md"]);
    assert_eq!(
        sealed_paths(&c.b),
        [
            "Finance.md",
            "Finance/Bank.md",
            "Home.md",
            "Home/New.md",
            "assets/card.png"
        ]
    );
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nsecret-balance-4242\n");
    assert_eq!(changed_count(&c.b), 0);
}

#[test]
fn a_gitignore_negation_cannot_put_a_private_page_in_a_commit() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write(".gitignore", "!*.md\n!*.png\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);
    let tree = committed_tree(workspace.root());

    artifact(
        "a_gitignore_negation_cannot_put_a_private_page_in_a_commit",
        &[("workspace", &workspace)],
    );
    assert_holds_none(&tree, &["Finance", "secret-balance-4242", "card"]);
}

#[test]
fn a_failed_write_leaves_the_written_plaintext_excluded() {
    let c = clones();
    std::fs::create_dir_all(c.b.root().join("Finance/Bank.md/blocked")).expect("block");

    let entered = enter(&c.b, &c.key);

    artifact(
        "a_failed_write_leaves_the_written_plaintext_excluded",
        &[("b", &c.b)],
    );
    assert!(entered.is_err());
    assert!(ignored(&c.b, "Finance.md"));
    assert!(ignored(&c.b, "assets/card.png"));
}

#[test]
fn a_failed_write_keeps_stashed_assets_excluded() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write("Finance.md", "# Finance\n\nedited on A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    git(c.b.root(), &["pull", "-q"]);
    let stashed = c.b.root().join(".git/aether-stash/assets");
    std::fs::create_dir_all(&stashed).expect("stash dir");
    std::fs::rename(c.b.root().join("assets/card.png"), stashed.join("card.png"))
        .expect("stash card");
    std::fs::remove_file(c.b.root().join("Finance.md")).expect("remove");
    std::fs::create_dir_all(c.b.root().join("Finance.md/blocked")).expect("block");

    let state = c.b.state();
    let decrypted = vault::decrypt(c.b.root(), &[], state.key_store.as_ref());

    artifact(
        "a_failed_write_keeps_stashed_assets_excluded",
        &[("b", &c.b)],
    );
    assert!(decrypted.is_err());
    assert!(ignored(&c.b, "assets/card.png"));
}

#[test]
fn a_merge_that_makes_an_asset_public_commits_its_public_copy() {
    let c = clones();
    c.a.write("Other.md", "# Other\n");
    commit(&c.a);
    c.b.write("Home.md", "# Home\n\n![](assets/card.png)\n");
    commit(&c.b);
    assert!(push(&c.b).success);

    let pulled = pull(&c.a);
    let tracked = git(c.a.root(), &["ls-tree", "-r", "--name-only", "HEAD"]);

    artifact(
        "a_merge_that_makes_an_asset_public_commits_its_public_copy",
        &[("a", &c.a)],
    );
    assert!(pulled.success, "{:?}", pulled.error);
    assert!(tracked.contains("assets/card.png"), "{tracked}");
    assert_eq!(
        std::fs::read(c.a.root().join("assets/card.png")).expect("card"),
        b"\x89PNG card-image-bytes"
    );
}

#[test]
fn a_resolution_that_makes_an_asset_public_commits_its_public_copy() {
    let c = conflicted();
    pull(&c.b);
    resolve(&c.b, "Finance/Bank.md", ConflictResolution::Ours);
    resolve(
        &c.b,
        "Home.md",
        ConflictResolution::Text {
            content: "# Home\n\n![](assets/card.png)\n".to_string(),
        },
    );

    let finished = finish(&c.b);
    let tracked = git(c.b.root(), &["ls-tree", "-r", "--name-only", "HEAD"]);

    artifact(
        "a_resolution_that_makes_an_asset_public_commits_its_public_copy",
        &[("b", &c.b)],
    );
    assert!(
        matches!(finished, SyncOutcome::Synced { .. }),
        "{finished:?}"
    );
    assert!(tracked.contains("assets/card.png"), "{tracked}");
}

#[test]
fn a_merge_retried_after_a_failed_stage_keeps_one_blob_per_file() {
    let c = conflicted();
    pull(&c.b);
    resolve(&c.b, "Finance/Bank.md", ConflictResolution::Ours);
    resolve(
        &c.b,
        "Home.md",
        ConflictResolution::Text {
            content: "# Home\n\n![](assets/card.png)\n".to_string(),
        },
    );
    c.b.write("Finance/New.md", "# New\n");
    let lock = c.b.root().join(".git/index.lock");
    std::fs::write(&lock, "").expect("lock index");
    let locked = block_on(crate::commands::git::git_finish_merge(c.b.state()));
    std::fs::remove_file(&lock).expect("unlock index");

    let finished = finish(&c.b);
    let tracked = git(c.b.root(), &["ls-tree", "-r", "--name-only", "HEAD"]);

    artifact(
        "a_merge_retried_after_a_failed_stage_keeps_one_blob_per_file",
        &[("b", &c.b)],
    );
    assert!(
        !matches!(locked, Ok(SyncOutcome::Synced { .. })),
        "{locked:?}"
    );
    assert!(
        matches!(finished, SyncOutcome::Synced { .. }),
        "{finished:?}"
    );
    assert!(tracked.contains("assets/card.png"), "{tracked}");
    assert_eq!(
        sealed_paths(&c.b),
        ["Finance.md", "Finance/Bank.md", "Finance/New.md"]
    );
}

fn private_finance() -> TestWorkspace {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);
    workspace
}

fn assert_refused(out: &std::process::Output, paths: &[&str]) {
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(!out.status.success(), "commit went through: {stderr}");
    for path in paths {
        assert!(stderr.contains(path), "{path} not named: {stderr}");
    }
    assert!(stderr.contains("Aether app"), "{stderr}");
}

#[test]
fn a_terminal_commit_of_a_force_added_private_page_is_refused() {
    let workspace = private_finance();
    git(
        workspace.root(),
        &["add", "-f", "Finance.md", "Finance/Bank.md"],
    );

    let out = git_out(workspace.root(), &["commit", "-m", "x"]);
    let tree = committed_tree(workspace.root());

    artifact(
        "a_terminal_commit_of_a_force_added_private_page_is_refused",
        &[("workspace", &workspace)],
    );
    assert_refused(&out, &["Finance.md", "Finance/Bank.md"]);
    assert_holds_none(&tree, &["secret-balance-4242", "line two"]);
}

#[test]
fn an_app_commit_of_a_force_added_private_page_is_refused_without_the_key() {
    let workspace = private_finance();
    forget_key(&workspace);
    workspace.write("Finance.md", "# Finance\n\nnew-balance-77\n");
    git(workspace.root(), &["add", "-f", "Finance.md"]);

    let committed = block_on(crate::commands::git::git_commit(
        "Update".to_string(),
        workspace.state(),
    ))
    .expect("git_commit");
    let tree = committed_tree(workspace.root());

    artifact(
        "an_app_commit_of_a_force_added_private_page_is_refused_without_the_key",
        &[("workspace", &workspace)],
    );
    assert_eq!(committed.error.as_deref(), Some(vault::PRIVATE_STAGED));
    assert_holds_none(&tree, &["secret-balance-4242", "new-balance-77"]);
}

#[test]
fn a_terminal_commit_through_a_gitignore_negation_is_refused() {
    let workspace = private_finance();
    workspace.write(".gitignore", "!*.md\n!*.png\n");
    git(workspace.root(), &["add", "-A"]);

    let out = git_out(workspace.root(), &["commit", "-m", "x"]);
    let tree = committed_tree(workspace.root());

    artifact(
        "a_terminal_commit_through_a_gitignore_negation_is_refused",
        &[("workspace", &workspace)],
    );
    assert_refused(&out, &["Finance.md", "assets/card.png"]);
    assert_holds_none(&tree, &["secret-balance-4242", "card-image"]);
}

#[test]
fn a_terminal_commit_of_public_changes_goes_through() {
    let workspace = private_finance();
    workspace.write("Home.md", "# Home\n\nedited in a terminal\n");
    git(workspace.root(), &["add", "-A"]);

    let out = git_out(workspace.root(), &["commit", "-m", "x"]);
    let tree = committed_tree(workspace.root());

    artifact(
        "a_terminal_commit_of_public_changes_goes_through",
        &[("workspace", &workspace)],
    );
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(tree.contains("edited in a terminal"), "{tree}");
    assert_holds_none(&tree, &["secret-balance-4242"]);
}

#[test]
fn a_pre_commit_hook_of_the_user_is_kept() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write(".git/hooks/pre-commit", "#!/bin/sh\nexit 0\n");
    generate(&workspace);

    set_private(&workspace, &["Finance"], true).expect("mark");
    commit(&workspace);

    artifact(
        "a_pre_commit_hook_of_the_user_is_kept",
        &[("workspace", &workspace)],
    );
    assert_eq!(
        workspace.read(".git/hooks/pre-commit"),
        "#!/bin/sh\nexit 0\n"
    );
}

#[test]
fn a_terminal_merge_that_brings_a_private_sub_page_is_refused() {
    let remote_dir = TempDir::new().expect("remote");
    let url = remote_dir
        .path()
        .join("notes.git")
        .to_string_lossy()
        .into_owned();
    git(
        remote_dir.path(),
        &["init", "-q", "--bare", "-b", "main", "notes.git"],
    );
    let a = repo();
    finance_pages(&a);
    generate(&a);
    commit(&a);
    git(a.root(), &["remote", "add", "origin", &url]);
    git(a.root(), &["push", "-q", "-u", "origin", "main"]);
    let b = workspace();
    git(b.root(), &["clone", "-q", &url, "."]);
    identify(b.root());
    b.write("Finance/New.md", "# New\n\nnew-on-b\n");
    commit(&b);
    assert!(push(&b).success);
    set_private(&a, &["Finance"], true).expect("mark");
    commit(&a);

    git(a.root(), &["fetch", "-q"]);
    let out = git_out(a.root(), &["merge", "--no-edit", "origin/main"]);
    let tree = committed_tree(a.root());

    artifact(
        "a_terminal_merge_that_brings_a_private_sub_page_is_refused",
        &[("a", &a)],
    );
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(!out.status.success(), "merge went through");
    assert!(stderr.contains("Finance/New.md"), "{stderr}");
    assert_holds_none(&tree, &["new-on-b"]);
}

fn agent(workspace: &TestWorkspace, action: Action, message: Option<&str>) -> Reply {
    let request = Request {
        workspace: workspace.root().to_path_buf(),
        action,
        message: message.map(str::to_string),
    };
    let ignored = crate::settings::ignored_dirs(workspace.root());
    agent_git::answer(&request, &open(workspace, Some(workspace.root()), &ignored))
}

fn open<'a>(
    workspace: &'a TestWorkspace,
    root: Option<&'a Path>,
    ignored: &'a [String],
) -> agent_git::Open<'a> {
    agent_git::Open {
        root,
        git_enabled: true,
        ignored,
        store: workspace.state().inner().key_store.as_ref(),
    }
}

fn assert_ok(reply: &Reply) {
    assert_eq!(reply.outcome, Outcome::Ok, "{reply:?}");
}

fn conflict_pages(reply: &Reply) -> Vec<&str> {
    reply
        .conflicts
        .iter()
        .map(|c| c.page.as_deref().unwrap_or(&c.path))
        .collect()
}

#[test]
fn an_agent_commit_encrypts_private_pages_and_passes_the_hook() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");

    let committed = agent(&workspace, Action::Commit, None);
    let stat = git(workspace.root(), &["show", "--stat", "--format=%s", "HEAD"]);
    let tree = committed_tree(workspace.root());

    artifact(
        "an_agent_commit_encrypts_private_pages_and_passes_the_hook",
        &[("workspace", &workspace)],
    );
    assert_ok(&committed);
    assert!(workspace.root().join(".git/hooks/pre-commit").is_file());
    assert!(stat.starts_with("Quick commit from Aether\n"), "{stat}");
    assert!(stat.contains(".aether/vault/files/"), "{stat}");
    assert!(stat.contains("Home.md"), "{stat}");
    assert_holds_none(&stat, &["Finance", "Bank", "card.png"]);
    assert_holds_none(&tree, &["secret-balance-4242", "line two"]);

    workspace.write("Home.md", "# Home\n\nagain\n");
    assert_ok(&agent(&workspace, Action::Commit, Some("Agent message")));
    assert_eq!(
        git(workspace.root(), &["log", "-1", "--format=%s"]),
        "Agent message\n"
    );
}

#[test]
fn an_agent_commit_of_a_link_to_a_private_page_is_refused_without_naming_it() {
    let workspace = repo();
    finance_pages(&workspace);
    workspace.write("Home.md", "# Home\n\n[Bank](Finance/Bank.md)\n");
    generate(&workspace);
    set_private(&workspace, &["Finance"], true).expect("mark");

    let refused = agent(&workspace, Action::Commit, None);

    artifact(
        "an_agent_commit_of_a_link_to_a_private_page_is_refused_without_naming_it",
        &[("workspace", &workspace)],
    );
    assert_eq!(refused.outcome, Outcome::Error, "{refused:?}");
    assert!(refused.message.contains("Home"), "{}", refused.message);
    assert_holds_none(&refused.message, &["Finance", "Bank"]);
    assert!(git_out(workspace.root(), &["log"]).stdout.is_empty());
}

#[test]
fn an_agent_sync_carries_changes_between_clones_and_refuses_uncommitted_private_edits() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write(
        "Finance/Bank.md",
        "# Bank\n\nedited on A\n\n![](../assets/card.png)\n",
    );
    c.a.write("Home.md", "# Home\n\nhello from A\n");

    let a_committed = agent(&c.a, Action::Commit, None);
    let a_synced = agent(&c.a, Action::Sync, None);
    let b_synced = agent(&c.b, Action::Sync, None);
    c.b.write("Finance.md", "# Finance\n\nedited on B\n");
    let refused = agent(&c.b, Action::Sync, None);

    artifact(
        "an_agent_sync_carries_changes_between_clones_and_refuses_uncommitted_private_edits",
        &[("a", &c.a), ("b", &c.b)],
    );
    assert_ok(&a_committed);
    assert_ok(&a_synced);
    assert_ok(&b_synced);
    assert_eq!(c.b.read("Home.md"), "# Home\n\nhello from A\n");
    assert_eq!(
        c.b.read("Finance/Bank.md"),
        "# Bank\n\nedited on A\n\n![](../assets/card.png)\n"
    );
    assert_eq!(refused.outcome, Outcome::Error, "{refused:?}");
    assert!(refused.message.contains("Commit"), "{}", refused.message);
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nedited on B\n");
    assert_holds_none(
        &remote_objects(&c.remote),
        &["secret-balance-4242", "edited on A"],
    );
}

fn public_conflict() -> Clones {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write("Home.md", "# Home\n\nhello from A\n");
    assert_ok(&agent(&c.a, Action::Commit, None));
    assert_ok(&agent(&c.a, Action::Sync, None));
    c.b.write("Home.md", "# Home\n\nhello from B\n");
    assert_ok(&agent(&c.b, Action::Commit, None));
    c
}

#[test]
fn public_conflicts_are_listed_and_continue_waits_for_the_markers_to_go() {
    let c = public_conflict();

    let synced = agent(&c.b, Action::Sync, None);
    let marked = c.b.read("Home.md");
    let early = agent(&c.b, Action::SyncContinue, None);
    let mid_merge_commit = agent(&c.b, Action::Commit, None);
    let still_merging = git::merge_in_progress(c.b.root());
    c.b.write("Home.md", "# Home\n\n```\n<<<<<<< HEAD\nhello\n```\n");
    let fenced = agent(&c.b, Action::SyncContinue, None);
    c.b.write(
        "Home.md",
        "# Home\n\n<<<<<<<<<<<< HEAD\nhello\n>>>>>>>>>>>> theirs\n",
    );
    let wide = agent(&c.b, Action::SyncContinue, None);
    c.b.write("Home.md", "# Home\n\nhello from both\n");
    let finished = agent(&c.b, Action::SyncContinue, None);
    let a_synced = agent(&c.a, Action::Sync, None);

    artifact(
        "public_conflicts_are_listed_and_continue_waits_for_the_markers_to_go",
        &[("a", &c.a), ("b", &c.b)],
    );
    assert_eq!(synced.outcome, Outcome::Conflicts, "{synced:?}");
    assert_eq!(conflict_pages(&synced), ["Home"]);
    assert_eq!(synced.private_conflicts, 0);
    assert!(marked.contains("<<<<<<<"), "{marked}");
    assert_eq!(early.outcome, Outcome::Conflicts, "{early:?}");
    assert_eq!(conflict_pages(&early), ["Home"]);
    assert_eq!(
        mid_merge_commit.outcome,
        Outcome::Error,
        "{mid_merge_commit:?}"
    );
    assert!(
        mid_merge_commit.message.contains("sync --continue"),
        "{}",
        mid_merge_commit.message
    );
    assert!(still_merging);
    assert_eq!(fenced.outcome, Outcome::Conflicts, "{fenced:?}");
    assert_eq!(wide.outcome, Outcome::Conflicts, "{wide:?}");
    assert_ok(&finished);
    assert!(!git::merge_in_progress(c.b.root()));
    assert_eq!(
        git(c.b.root(), &["rev-parse", "HEAD"]),
        git(&c.remote, &["rev-parse", "main"])
    );
    assert_ok(&a_synced);
    assert_eq!(c.a.read("Home.md"), "# Home\n\nhello from both\n");
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nsecret-balance-4242\n");
}

#[test]
fn continue_commits_each_conflicted_file_as_the_agent_left_it() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write_bytes("data.bin", &[0xff, 0]);
    c.a.write("notes.txt", "base\n");
    assert_ok(&agent(&c.a, Action::Commit, None));
    assert_ok(&agent(&c.a, Action::Sync, None));
    assert_ok(&agent(&c.b, Action::Sync, None));
    c.a.write_bytes("data.bin", &[0xff, 1]);
    c.a.write("notes.txt", "from A\n");
    assert_ok(&agent(&c.a, Action::Commit, None));
    assert_ok(&agent(&c.a, Action::Sync, None));
    c.b.write_bytes("data.bin", &[0xff, 2]);
    c.b.write("notes.txt", "from B\n");
    assert_ok(&agent(&c.b, Action::Commit, None));

    let synced = agent(&c.b, Action::Sync, None);
    c.b.write_bytes("data.bin", &[0xff, 3]);
    std::fs::remove_file(c.b.root().join("notes.txt")).expect("remove");
    let finished = agent(&c.b, Action::SyncContinue, None);

    artifact(
        "continue_commits_each_conflicted_file_as_the_agent_left_it",
        &[("b", &c.b)],
    );
    assert_eq!(conflict_pages(&synced), ["data.bin", "notes.txt"]);
    assert_ok(&finished);
    let data = git_out(c.b.root(), &["show", "HEAD:data.bin"]).stdout;
    assert_eq!(data, [0xff, 3]);
    assert!(!git_out(c.b.root(), &["cat-file", "-e", "HEAD:notes.txt"])
        .status
        .success());
}

#[test]
fn continue_refuses_while_a_conflicted_page_is_away_from_its_path() {
    let c = public_conflict();
    assert_eq!(agent(&c.b, Action::Sync, None).outcome, Outcome::Conflicts);
    std::fs::remove_file(c.b.root().join("Home.md")).expect("remove");
    c.b.write("Hello.md", "# Hello\n\nhello from both\n");

    let renamed = agent(&c.b, Action::SyncContinue, None);
    let still_merging = git::merge_in_progress(c.b.root());
    std::fs::remove_file(c.b.root().join("Hello.md")).expect("remove");
    c.b.write("Home.md", "# Home\n\nhello from both\n");
    let finished = agent(&c.b, Action::SyncContinue, None);

    artifact(
        "continue_refuses_while_a_conflicted_page_is_away_from_its_path",
        &[("b", &c.b)],
    );
    assert_eq!(renamed.outcome, Outcome::Error, "{renamed:?}");
    assert!(renamed.message.contains("Home.md"), "{}", renamed.message);
    assert!(still_merging);
    assert_ok(&finished);
}

#[test]
fn continue_refuses_while_a_conflicted_page_is_renamed_only_in_case() {
    let c = public_conflict();
    assert_eq!(agent(&c.b, Action::Sync, None).outcome, Outcome::Conflicts);
    c.b.write("Home.md", "# Home\n\nhello from both\n");
    let (spelled, lower, temp) = (
        c.b.root().join("Home.md"),
        c.b.root().join("home.md"),
        c.b.root().join("temp.md"),
    );
    std::fs::rename(&spelled, &temp).expect("rename");
    std::fs::rename(&temp, &lower).expect("rename");

    let renamed = agent(&c.b, Action::SyncContinue, None);
    let still_merging = git::merge_in_progress(c.b.root());
    std::fs::rename(&lower, &temp).expect("rename");
    std::fs::rename(&temp, &spelled).expect("rename");
    let finished = agent(&c.b, Action::SyncContinue, None);

    artifact(
        "continue_refuses_while_a_conflicted_page_is_renamed_only_in_case",
        &[("b", &c.b)],
    );
    assert_eq!(renamed.outcome, Outcome::Error, "{renamed:?}");
    assert!(renamed.message.contains("Home.md"), "{}", renamed.message);
    assert!(still_merging);
    assert_ok(&finished);
    assert_eq!(git(c.b.root(), &["ls-files", "Home.md"]).trim(), "Home.md");
}

#[test]
fn a_reply_naming_a_private_page_the_way_git_quotes_it_is_withheld() {
    let names = std::collections::BTreeSet::from(["Finance/B\u{e4}nk/Link.md".to_string()]);
    let reply = Reply::error("refused:\n  \"Finance/B\\303\\244nk/Link.md\"");

    let redacted = agent_git::redact(reply, &[Ok(names)]);

    assert!(
        !redacted.message.contains("nk/Link.md"),
        "{}",
        redacted.message
    );
}

#[test]
fn an_agent_abort_restores_the_state_before_the_sync() {
    let c = public_conflict();
    let head = git(c.b.root(), &["rev-parse", "HEAD"]);

    let synced = agent(&c.b, Action::Sync, None);
    let aborted = agent(&c.b, Action::SyncAbort, None);

    artifact(
        "an_agent_abort_restores_the_state_before_the_sync",
        &[("b", &c.b)],
    );
    assert_eq!(synced.outcome, Outcome::Conflicts, "{synced:?}");
    assert_ok(&aborted);
    assert!(!git::merge_in_progress(c.b.root()));
    assert_eq!(git(c.b.root(), &["rev-parse", "HEAD"]), head);
    assert_eq!(c.b.read("Home.md"), "# Home\n\nhello from B\n");
    assert_eq!(c.b.read("Finance.md"), "# Finance\n\nsecret-balance-4242\n");
    assert_eq!(git(c.b.root(), &["status", "--porcelain"]), "");
}

#[test]
fn a_private_conflict_is_handed_off_and_never_named() {
    let c = conflicted();

    let synced = agent(&c.b, Action::Sync, None);
    c.b.write("Home.md", "# Home\n\nhello from both\n");
    let continued = agent(&c.b, Action::SyncContinue, None);
    let unmerged = git(c.b.root(), &["diff", "--name-only", "--diff-filter=U"]);

    artifact(
        "a_private_conflict_is_handed_off_and_never_named",
        &[("b", &c.b)],
    );
    assert_eq!(synced.outcome, Outcome::Conflicts, "{synced:?}");
    assert_eq!(conflict_pages(&synced), ["Home"]);
    assert_eq!(synced.private_conflicts, 1);
    assert_eq!(continued.outcome, Outcome::HandedOff, "{continued:?}");
    assert!(continued.conflicts.is_empty(), "{continued:?}");
    assert_eq!(continued.private_conflicts, 1);
    assert!(
        continued.message.contains("1 private page"),
        "{continued:?}"
    );
    assert!(!unmerged.contains("Home.md"), "{unmerged}");
    assert!(git::merge_in_progress(c.b.root()));
    for reply in [&synced, &continued] {
        let json = serde_json::to_string(reply).expect("json");
        assert_holds_none(&json, &["Finance", "Bank", "line two", ".enc"]);
    }
}

#[test]
fn an_agent_request_for_another_folder_is_refused() {
    let workspace = repo();
    let other = TempDir::new().expect("other folder");
    let request = Request {
        workspace: other.path().to_path_buf(),
        action: Action::Commit,
        message: None,
    };

    let replies = [
        agent_git::answer(&request, &open(&workspace, Some(workspace.root()), &[])),
        agent_git::answer(&request, &open(&workspace, None, &[])),
    ];

    for reply in replies {
        assert_eq!(reply.outcome, Outcome::Error);
        assert!(reply.message.contains("different workspace"), "{reply:?}");
    }
}

#[test]
fn an_agent_request_for_another_folder_is_refused_as_such_while_git_is_off_here() {
    let workspace = repo();
    workspace
        .state()
        .settings
        .write()
        .expect("settings")
        .git_enabled = Some(false);
    let other = TempDir::new().expect("other folder");
    let request = Request {
        workspace: other.path().to_path_buf(),
        action: Action::Commit,
        message: None,
    };

    let reply = crate::commands::git::run_agent_request(&workspace.state(), &request);

    assert_eq!(reply.outcome, Outcome::Error, "{reply:?}");
    assert!(reply.message.contains("different workspace"), "{reply:?}");
}

#[test]
fn app_git_work_and_agent_requests_wait_for_each_other() {
    let workspace = repo();
    workspace.write("Home.md", "# Home\n");
    let request = Request {
        workspace: workspace.root().to_path_buf(),
        action: Action::Commit,
        message: None,
    };
    let state = workspace.state();

    let held = state.git_lock.lock().expect("git lock");
    let (waited, reply, committed) = std::thread::scope(|s| {
        let agent = s.spawn(|| crate::commands::git::run_agent_request(&state, &request));
        let app = s.spawn(|| {
            block_on(crate::commands::git::git_commit(
                "App".to_string(),
                state.clone(),
            ))
        });
        std::thread::sleep(std::time::Duration::from_millis(500));
        let waited = !agent.is_finished() && !app.is_finished();
        drop(held);
        let reply = agent.join().expect("agent thread");
        let committed = app.join().expect("app thread").expect("git_commit");
        (waited, reply, committed)
    });

    assert!(waited, "git work ran while the lock was held");
    assert_ok(&reply);
    assert!(committed.success, "{:?}", committed.error);
    assert_eq!(
        git(workspace.root(), &["rev-list", "--count", "HEAD"]),
        "1\n"
    );
}

#[test]
fn an_agent_commit_with_nothing_to_commit_succeeds() {
    let workspace = repo();
    workspace.write("Home.md", "# Home\n");
    assert_ok(&agent(&workspace, Action::Commit, None));

    let again = agent(&workspace, Action::Commit, None);

    assert_ok(&again);
    assert_eq!(
        git(workspace.root(), &["rev-list", "--count", "HEAD"]),
        "1\n"
    );
}

#[cfg(unix)]
#[test]
fn agent_status_names_no_page_reached_through_a_symlink() {
    use std::os::unix::fs::symlink;
    let workspace = repo();
    workspace.write("Home.md", "# Home\n");
    let other = TempDir::new().expect("other folder");
    std::fs::write(other.path().join("Away.md"), "# Away\n").expect("write page");
    symlink(
        other.path().join("Away.md"),
        workspace.root().join("Elsewhere.md"),
    )
    .expect("link page");

    let status = agent_git::status(workspace.root(), &[]).expect("status");

    assert_eq!(status.changed_pages, ["Home"]);
    assert_eq!(status.other_changes, 1);
}

#[test]
fn a_workspace_whose_git_index_is_damaged_is_not_removable() {
    let c = clones();
    c.b.write("Home.md", "# Home\n\nan unsaved thought\n");
    std::fs::write(c.b.root().join(".git/index"), "not an index").expect("damage index");

    assert!(removable(&c.b).is_err());
}

#[test]
fn a_key_store_that_cannot_be_read_is_reported_not_taken_for_a_missing_key() {
    struct Unreadable;
    impl crate::key_store::KeyStore for Unreadable {
        fn get(&self, _: &str) -> Result<Option<String>, String> {
            Err("The keys folder cannot be read.".to_string())
        }
        fn set(&self, _: &str, _: &str) -> Result<(), String> {
            Ok(())
        }
        fn delete(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
    }
    let workspace = repo();
    generate(&workspace);

    let status = vault::status(workspace.root(), &[], &Unreadable);

    assert_eq!(
        status.map(|_| ()),
        Err("The keys folder cannot be read.".to_string())
    );
}

#[test]
fn a_workspace_whose_private_pages_cannot_be_unlocked_says_so_without_naming_them() {
    let c = clones();
    enter(&c.b, &c.key).expect("enter key");
    c.a.write("Finance.md", "# Finance\n\nedited on A\n");
    commit(&c.a);
    assert!(push(&c.a).success);
    git(c.b.root(), &["pull", "-q"]);
    std::fs::remove_file(c.b.root().join("Finance.md")).expect("remove");
    std::fs::create_dir_all(c.b.root().join("Finance.md/blocked")).expect("block");

    crate::workspace::open(c.b.handle(), &c.b.state(), c.b.root());
    let problems = crate::commands::workspace::take_workspace_problems(c.b.state());
    let again = crate::commands::workspace::take_workspace_problems(c.b.state());

    artifact(
        "a_workspace_whose_private_pages_cannot_be_unlocked_says_so_without_naming_them",
        &[("b", &c.b)],
    );
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert!(
        problems[0].starts_with("Private pages stayed encrypted."),
        "{problems:?}"
    );
    assert_holds_none(&problems[0], &["Finance", "Bank", "card", "secret-balance"]);
    assert!(again.is_empty());
}

#[test]
fn key_texts_are_accepted_the_way_the_shared_contract_the_fake_backend_checks_says() {
    let cases: Vec<(String, bool)> =
        serde_json::from_str(include_str!("vault_key_texts.json")).expect("contract");
    let workspace = repo();
    generate(&workspace);
    for (text, well_formed) in cases {
        let refused = enter(&workspace, &text).expect_err("a key from the contract matched");
        assert_eq!(
            !refused.starts_with("That is not a valid key."),
            well_formed,
            "entering {text:?}: {refused}"
        );
    }
}

#[test]
fn created_times_and_pin_dates_of_private_pages_stay_out_of_the_committed_tree() {
    let workspace = repo();
    finance_pages(&workspace);
    generate(&workspace);
    crate::created::backfill(workspace.root(), &[]).expect("backfill");
    let before_mark = workspace.read(".aether/created.tsv");
    set_private(&workspace, &["Finance"], true).expect("mark");
    crate::settings::set_pinned(workspace.root(), "Finance/Bank", true).expect("pin");
    crate::settings::set_pinned(workspace.root(), "Home", true).expect("pin home");
    commit(&workspace);

    let tree = committed_tree(workspace.root());
    let private = workspace.read(".git/aether-created.tsv");
    let times = crate::created::load(workspace.root());
    let pinned_at = crate::settings::load(workspace.root())
        .pinned_at
        .expect("pin dates");
    save_text_artifact(
        "created_times_and_pin_dates_of_private_pages_stay_out_of_the_committed_tree",
        &format!("before mark\n{before_mark}\nprivate\n{private}\ntree\n{tree}"),
    );
    assert!(before_mark.contains("\tFinance/Bank\n"));
    assert_holds_none(&tree, &["Finance", "Bank"]);
    assert!(tree.contains("\tHome\n") && tree.contains("\"Home\""));
    assert!(private.contains("\tFinance/Bank\n"));
    assert!(times.contains_key("Finance/Bank") && times.contains_key("Home"));
    assert_eq!(
        pinned_at.keys().collect::<Vec<_>>(),
        ["Finance/Bank", "Home"]
    );
}

#[test]
fn created_times_from_two_devices_merge_without_a_conflict_and_the_earlier_time_wins() {
    let remote_dir = TempDir::new().expect("remote");
    let url = remote_dir
        .path()
        .join("notes.git")
        .to_string_lossy()
        .into_owned();
    git(
        remote_dir.path(),
        &["init", "-q", "--bare", "-b", "main", "notes.git"],
    );
    let a = repo();
    a.write("Home.md", "# Home\n");
    commit(&a);
    git(a.root(), &["remote", "add", "origin", &url]);
    git(a.root(), &["push", "-q", "-u", "origin", "main"]);
    let b = workspace();
    git(b.root(), &["clone", "-q", &url, "."]);
    identify(b.root());
    let create = |w: &TestWorkspace, title: &str| {
        crate::pages::create(
            w.root(),
            &[],
            None,
            title,
            "",
            &crate::pages::nothing_forbidden,
        )
        .expect("create")
    };
    create(&a, "Alpha");
    crate::created::record(a.root(), "Home", 500).expect("record on a");
    commit(&a);
    assert!(push(&a).success);
    create(&b, "Beta");
    crate::created::record(b.root(), "Home", 300).expect("record on b");
    commit(&b);

    let pulled = pull(&b);
    let times = crate::created::load(b.root());

    artifact(
        "created_times_from_two_devices_merge_without_a_conflict_and_the_earlier_time_wins",
        &[("a", &a), ("b", &b)],
    );
    assert!(pulled.success, "{:?}", pulled.error);
    assert!(!crate::git::merge_in_progress(b.root()));
    assert_eq!(times["Home"], 300);
    assert!(times.contains_key("Alpha") && times.contains_key("Beta"));
}

fn versions(workspace: &TestWorkspace, id: &str) -> crate::pages::versions::PageVersions {
    block_on(crate::commands::pages::list_page_versions(
        id.to_string(),
        workspace.state(),
    ))
    .expect("list_page_versions")
}

fn version_texts(workspace: &TestWorkspace, id: &str) -> Vec<String> {
    versions(workspace, id)
        .versions
        .into_iter()
        .map(|version| {
            block_on(crate::commands::pages::read_page_version(
                id.to_string(),
                version.commit,
                version.file,
                workspace.state(),
            ))
            .expect("read_page_version")
        })
        .collect()
}

fn save(workspace: &TestWorkspace, id: &str, markdown: &str) -> String {
    block_on(crate::commands::pages::save_page(
        workspace.handle().clone(),
        id.to_string(),
        markdown.to_string(),
        workspace.state(),
    ))
    .expect("save_page")
    .id
}

fn move_to(workspace: &TestWorkspace, id: &str, parent: &str) -> String {
    block_on(crate::commands::pages::move_page(
        workspace.handle().clone(),
        id.to_string(),
        parent.to_string(),
        workspace.state(),
    ))
    .expect("move_page")
}

#[test]
fn a_page_lists_its_older_texts_newest_first() {
    let a = repo();
    a.write("Plan.md", "# Plan\n\none\n");
    a.write("Other.md", "# Other\n");
    commit(&a);
    a.write("Plan.md", "# Plan\n\ntwo\n");
    commit(&a);
    a.write("Other.md", "# Other\n\nedited\n");
    commit(&a);

    let committed = versions(&a, "Plan");
    a.write("Plan.md", "# Plan\n\nthree\n");
    let edited = versions(&a, "Plan");

    assert!(committed.current_committed);
    assert_eq!(committed.versions.len(), 1);
    assert_eq!(committed.versions[0].title, "Plan");
    assert!(committed.versions[0].committed > 1_700_000_000);
    assert!(!edited.current_committed);
    assert_eq!(
        version_texts(&a, "Plan"),
        ["# Plan\n\ntwo\n", "# Plan\n\none\n"]
    );
}

#[test]
fn a_page_without_commits_has_no_versions() {
    let a = repo();
    a.write("Plan.md", "# Plan\n");

    let before_any_commit = versions(&a, "Plan");
    commit(&a);
    a.write("New.md", "# New\n\nnot in git yet\n");

    assert!(!before_any_commit.current_committed);
    assert!(before_any_commit.versions.is_empty());
    assert!(versions(&a, "New").versions.is_empty());
}

#[test]
fn versions_continue_across_renames_and_moves_and_their_links_still_lead_there() {
    let a = repo();
    a.write("Home.md", "# Home\n\nsome words of its own\n");
    a.write("Trips.md", "# Trips\n");
    let first = "# Alps\n\n[home](Home.md) and [gone](Gone.md) ![](assets/map.png)\n";
    a.write("Alps.md", first);
    a.write_bytes("assets/map.png", b"png");
    commit(&a);

    let id = move_to(&a, "Alps", "Trips");
    assert_eq!(id, "Trips/Alps");
    let moved = version_texts(&a, &id);
    commit(&a);
    let id = save(
        &a,
        &id,
        "# Dolomites\n\n[home](../Home.md) and [gone](Gone.md) ![](../assets/map.png)\n\nmore\n",
    );
    assert_eq!(id, "Trips/Dolomites");
    let renamed = version_texts(&a, &id);
    commit(&a);

    let rebased = "# Alps\n\n[home](../Home.md) and [gone](Gone.md) ![](../assets/map.png)\n";
    assert!(moved.is_empty(), "{moved:?}");
    assert_eq!(renamed, [rebased]);
    assert_eq!(version_texts(&a, &id), renamed);
}

#[test]
fn versions_continue_across_a_rename_that_also_rewrote_the_page() {
    let a = repo();
    a.write("Draft.md", "# Draft\n\nfirst thoughts\n");
    a.write("Other.md", "# Other\n\nstays\n");
    crate::created::record(a.root(), "Draft", 100).expect("record");
    crate::created::record(a.root(), "Other", 200).expect("record");
    commit(&a);

    let id = save(&a, "Draft", "# Essay\n\nnothing alike\n");
    let before_commit = version_texts(&a, &id);
    commit(&a);

    assert_eq!(before_commit, ["# Draft\n\nfirst thoughts\n"]);
    assert_eq!(version_texts(&a, &id), before_commit);
}

#[test]
fn a_new_page_takes_no_versions_from_an_unrelated_deleted_one() {
    let a = repo();
    a.write("Old.md", "# Old\n\nshopping list with milk and bread\n");
    commit(&a);
    std::fs::remove_file(a.root().join("Old.md")).expect("remove");
    a.write("New.md", "# New\n\nquarterly revenue forecast\n");

    assert!(versions(&a, "New").versions.is_empty());
    commit(&a);
    assert!(versions(&a, "New").versions.is_empty());
}

#[test]
fn versions_of_a_private_page_are_decrypted_and_written_nowhere() {
    let a = repo();
    a.write("Diary.md", "# Diary\n\npublic beginnings of it\n");
    a.write("Box.md", "# Box\n");
    commit(&a);
    generate(&a);
    set_private(&a, &["Diary", "Box"], true).expect("set private");
    commit(&a);
    a.write(
        "Diary.md",
        "# Diary\n\npublic beginnings of it, then secret-one\n",
    );
    commit(&a);
    let id = move_to(&a, "Diary", "Box");
    let id = save(
        &a,
        &id,
        "# Journal\n\npublic beginnings of it, then secret-two\n",
    );
    commit(&a);
    a.write(
        "Box/Journal.md",
        "# Journal\n\npublic beginnings of it, then secret-three\n",
    );
    commit(&a);

    let before = a.tree();
    let texts = version_texts(&a, &id);
    let listed = versions(&a, &id);

    assert_eq!(
        texts,
        [
            "# Journal\n\npublic beginnings of it, then secret-two\n",
            "# Diary\n\npublic beginnings of it, then secret-one\n",
            "# Diary\n\npublic beginnings of it\n",
        ]
    );
    assert_eq!(listed.versions[0].title, "Journal");
    assert_eq!(listed.versions[1].title, "Diary");
    assert_eq!(a.tree(), before);
    for rel in before.iter().filter(|rel| *rel != "Box/Journal.md") {
        let bytes = std::fs::read(a.root().join(rel)).expect("read file");
        let text = String::from_utf8_lossy(&bytes);
        assert!(!text.contains("secret-"), "{rel} holds private text");
    }
}

#[test]
fn a_page_made_public_again_keeps_its_private_versions() {
    let a = repo();
    a.write("Diary.md", "# Diary\n\none\n");
    generate(&a);
    set_private(&a, &["Diary"], true).expect("set private");
    commit(&a);
    a.write("Diary.md", "# Diary\n\ntwo\n");
    set_private(&a, &["Diary"], false).expect("set public");

    let before_commit = version_texts(&a, "Diary");
    commit(&a);

    assert_eq!(before_commit, ["# Diary\n\none\n"]);
    assert_eq!(version_texts(&a, "Diary"), before_commit);
}

#[test]
fn versions_include_the_text_another_device_lost_in_a_conflict() {
    let c = public_conflict();
    let theirs = c.a.read("Home.md");
    let ours = c.b.read("Home.md");
    pull(&c.b);
    resolve(
        &c.b,
        "Home.md",
        ConflictResolution::Text {
            content: ours.clone(),
        },
    );
    finish(&c.b);

    assert_eq!(c.b.read("Home.md"), ours);
    assert!(version_texts(&c.b, "Home").contains(&theirs));
}
