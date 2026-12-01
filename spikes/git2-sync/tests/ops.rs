//! One test per git CLI operation Aether's sync uses, done with git2 against
//! local bare repos in $TMPDIR.

use git2::{
    build::RepoBuilder, Direction, FetchOptions, IndexAddOption, MergeFileOptions, PushOptions,
    RemoteCallbacks, Repository, RepositoryInitOptions, RepositoryState, ResetType, Signature,
};
use std::fs;
use std::path::Path;
use std::process::Command;
use tempfile::TempDir;

const BRANCH: &str = "main";

fn tmp() -> TempDir {
    tempfile::tempdir().unwrap() // honours $TMPDIR
}

fn init(path: &Path, bare: bool) -> Repository {
    let mut opts = RepositoryInitOptions::new();
    opts.bare(bare).initial_head(BRANCH);
    Repository::init_opts(path, &opts).unwrap()
}

fn configure(repo: &Repository, name: &str) {
    let mut cfg = repo.config().unwrap();
    cfg.set_str("user.name", name).unwrap();
    cfg.set_str("user.email", &format!("{name}@example.com")).unwrap();
}

fn write(repo: &Repository, rel: &str, text: &str) {
    let path = repo.workdir().unwrap().join(rel);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

/// `git add -A`: new and modified files, plus deletions.
fn add_all(repo: &Repository) {
    let mut index = repo.index().unwrap();
    index.add_all(["*"], IndexAddOption::DEFAULT, None).unwrap();
    index.update_all(["*"], None).unwrap();
    index.write().unwrap();
}

/// `git commit -m`, with HEAD (if any) as the parent.
fn commit(repo: &Repository, msg: &str) -> git2::Oid {
    let sig = repo.signature().unwrap();
    let mut index = repo.index().unwrap();
    let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
    let parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    let parents: Vec<_> = parent.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, msg, &tree, &parents).unwrap()
}

fn indexed(repo: &Repository) -> Vec<String> {
    let index = repo.index().unwrap();
    index
        .iter()
        .map(|e| String::from_utf8(e.path).unwrap())
        .collect()
}

fn push(repo: &Repository) -> Result<(), String> {
    let mut rejected = None;
    let mut cbs = RemoteCallbacks::new();
    // A rejected ref (non-fast-forward) is not an Err from push(): it only
    // shows up here.
    cbs.push_update_reference(|refname, status| {
        if let Some(msg) = status {
            rejected = Some(format!("{refname}: {msg}"));
        }
        Ok(())
    });
    let mut opts = PushOptions::new();
    opts.remote_callbacks(cbs);
    let spec = format!("refs/heads/{BRANCH}:refs/heads/{BRANCH}");
    repo.find_remote("origin")
        .unwrap()
        .push(&[&spec], Some(&mut opts))
        .map_err(|e| e.to_string())?;
    drop(opts);
    rejected.map_or(Ok(()), Err)
}

fn fetch(repo: &Repository) {
    repo.find_remote("origin")
        .unwrap()
        .fetch(&[] as &[&str], None, None)
        .unwrap();
}

/// A bare remote with one commit, and two clones of it ("a" and "b").
struct World {
    _dir: TempDir,
    a: Repository,
    b: Repository,
}

fn world() -> World {
    let dir = tmp();
    let bare = dir.path().join("remote.git");
    init(&bare, true);
    let seed = init(&dir.path().join("seed"), false);
    configure(&seed, "seed");
    write(&seed, "Note.md", "# Note\n\nline one\nline two\nline three\n");
    add_all(&seed);
    commit(&seed, "seed");
    seed.remote("origin", bare.to_str().unwrap()).unwrap();
    push(&seed).unwrap();
    let clone = |name: &str| {
        let repo = RepoBuilder::new()
            .clone(bare.to_str().unwrap(), &dir.path().join(name))
            .unwrap();
        configure(&repo, name);
        repo
    };
    let a = clone("a");
    let b = clone("b");
    World { _dir: dir, a, b }
}

/// Both clones edit the same line; "a" pushes first, "b" fetches and merges.
fn conflicted() -> World {
    let w = world();
    write(&w.a, "Note.md", "# Note\n\nline one\nline TWO from a\nline three\n");
    add_all(&w.a);
    commit(&w.a, "a edits");
    push(&w.a).unwrap();
    write(&w.b, "Note.md", "# Note\n\nline one\nline two from b\nline three\n");
    add_all(&w.b);
    commit(&w.b, "b edits");
    fetch(&w.b);
    merge_upstream(&w.b);
    w
}

/// `git merge --no-commit origin/main`, which `pull --no-commit` runs after
/// its fetch. A fast-forward is done by hand: libgit2 never moves HEAD itself.
fn merge_upstream(repo: &Repository) {
    let upstream = repo
        .find_reference(&format!("refs/remotes/origin/{BRANCH}"))
        .unwrap();
    let theirs = repo.reference_to_annotated_commit(&upstream).unwrap();
    let (analysis, _) = repo.merge_analysis(&[&theirs]).unwrap();
    if analysis.is_up_to_date() {
        return;
    }
    if analysis.is_fast_forward() {
        let target = repo.find_object(theirs.id(), None).unwrap();
        repo.checkout_tree(&target, Some(git2::build::CheckoutBuilder::new().safe()))
            .unwrap();
        repo.head()
            .unwrap()
            .set_target(theirs.id(), "fast-forward")
            .unwrap();
        return;
    }
    repo.merge(&[&theirs], None, None).unwrap();
}

#[test]
fn init_creates_repo_on_main() {
    let dir = tmp();
    let repo = init(dir.path(), false);
    assert!(repo.is_empty().unwrap());
    assert!(dir.path().join(".git/HEAD").is_file());
    let head = fs::read_to_string(dir.path().join(".git/HEAD")).unwrap();
    assert_eq!(head.trim(), "ref: refs/heads/main");
}

#[test]
fn clone_from_bare_remote() {
    let w = world();
    let note = w.a.workdir().unwrap().join("Note.md");
    assert!(fs::read_to_string(note).unwrap().starts_with("# Note"));
    assert_eq!(w.a.head().unwrap().shorthand().ok(), Some(BRANCH));
    let upstream = w.a.branch_upstream_name("refs/heads/main").unwrap();
    assert_eq!(upstream.as_str().ok(), Some("refs/remotes/origin/main"));
}

#[test]
fn add_all_respects_info_exclude() {
    let dir = tmp();
    let repo = init(dir.path(), false);
    // The block shape vault::write_exclude writes.
    fs::write(
        dir.path().join(".git/info/exclude"),
        "# aether-private begin\n/Secret.md\n/Secret/\n/assets/key.png\n# aether-private end\n",
    )
    .unwrap();
    write(&repo, "Public.md", "# Public\n");
    write(&repo, "Secret.md", "# Secret\n");
    write(&repo, "Secret/Child.md", "# Child\n");
    write(&repo, "assets/key.png", "png");
    write(&repo, "assets/ok.png", "png");
    write(&repo, ".aether/settings.json", "{}");
    add_all(&repo);
    let mut paths = indexed(&repo);
    paths.sort();
    assert_eq!(paths, [".aether/settings.json", "Public.md", "assets/ok.png"]);
}

#[test]
fn add_all_stages_tracked_file_even_when_excluded() {
    // git add -A keeps staging a file that is tracked, even after it matches
    // an exclude pattern. vault::untrack relies on that and removes it after.
    let dir = tmp();
    let repo = init(dir.path(), false);
    configure(&repo, "me");
    write(&repo, "Was.md", "# Was public\n");
    add_all(&repo);
    commit(&repo, "first");
    fs::write(dir.path().join(".git/info/exclude"), "/Was.md\n").unwrap();
    write(&repo, "Was.md", "# Now private\n");
    add_all(&repo);
    let index = repo.index().unwrap();
    let entry = index.get_path(Path::new("Was.md"), 0).unwrap();
    let blob = repo.find_blob(entry.id).unwrap();
    assert_eq!(blob.content(), b"# Now private\n");
}

#[test]
fn add_all_stages_deletions() {
    let dir = tmp();
    let repo = init(dir.path(), false);
    configure(&repo, "me");
    write(&repo, "Gone.md", "# Gone\n");
    add_all(&repo);
    commit(&repo, "first");
    fs::remove_file(dir.path().join("Gone.md")).unwrap();
    add_all(&repo);
    assert!(indexed(&repo).is_empty());
}

#[test]
fn ls_files_cached_ignored() {
    // The pre-commit hook's `git ls-files --cached --ignored`: tracked paths
    // that the exclude rules match.
    let dir = tmp();
    let repo = init(dir.path(), false);
    write(&repo, "Public.md", "# Public\n");
    write(&repo, "Secret.md", "# Secret\n");
    add_all(&repo);
    fs::write(dir.path().join(".git/info/exclude"), "/Secret.md\n").unwrap();
    let leaks: Vec<String> = indexed(&repo)
        .into_iter()
        .filter(|p| repo.is_path_ignored(p).unwrap())
        .collect();
    assert_eq!(leaks, ["Secret.md"]);
    let cli = Command::new("git")
        .args(["ls-files", "--cached", "--ignored", "--exclude-standard"])
        .current_dir(dir.path())
        .output()
        .unwrap();
    assert_eq!(String::from_utf8(cli.stdout).unwrap(), "Secret.md\n");
}

#[test]
fn rm_cached_keeps_file_on_disk() {
    let dir = tmp();
    let repo = init(dir.path(), false);
    write(&repo, "Public.md", "# Public\n");
    write(&repo, "Secret.md", "# Secret\n");
    add_all(&repo);
    let mut index = repo.index().unwrap();
    index.remove_path(Path::new("Secret.md")).unwrap();
    index.write().unwrap();
    assert_eq!(indexed(&repo), ["Public.md"]);
    assert!(dir.path().join("Secret.md").is_file());
}

#[test]
fn commit_with_configured_author() {
    let dir = tmp();
    let repo = init(dir.path(), false);
    configure(&repo, "Ada");
    write(&repo, "Note.md", "# Note\n");
    add_all(&repo);
    let oid = commit(&repo, "first");
    let c = repo.find_commit(oid).unwrap();
    assert_eq!(c.author().name().ok(), Some("Ada"));
    assert_eq!(c.author().email().ok(), Some("Ada@example.com"));
    assert_eq!(c.committer().name().ok(), Some("Ada"));
    assert_eq!(c.message().ok(), Some("first"));
    // An explicit signature works too, for a device without user.* config.
    let sig = Signature::now("Aether", "aether@localhost").unwrap();
    assert_eq!(sig.name().ok(), Some("Aether"));
}

#[test]
fn fetch_then_fast_forward() {
    let w = world();
    write(&w.a, "New.md", "# New\n");
    add_all(&w.a);
    let tip = commit(&w.a, "a adds");
    push(&w.a).unwrap();
    fetch(&w.b);
    merge_upstream(&w.b);
    assert_eq!(w.b.head().unwrap().target(), Some(tip));
    assert!(w.b.workdir().unwrap().join("New.md").is_file());
    assert_eq!(w.b.state(), RepositoryState::Clean);
}

#[test]
fn fetch_merge_no_commit_conflicts() {
    let w = conflicted();
    assert_eq!(w.b.state(), RepositoryState::Merge);
    assert!(w.b.path().join("MERGE_HEAD").is_file());
    let index = w.b.index().unwrap();
    assert!(index.has_conflicts());
    // HEAD did not move: no merge commit was made.
    let head = w.b.head().unwrap().peel_to_commit().unwrap();
    assert_eq!(head.message().ok(), Some("b edits"));
    let on_disk = fs::read_to_string(w.b.workdir().unwrap().join("Note.md")).unwrap();
    // The CLI labels theirs with the fetched sha; libgit2 with the branch name.
    assert!(on_disk.contains("<<<<<<< HEAD\nline two from b\n=======\nline TWO from a\n>>>>>>> main\n"), "{on_disk}");
}

#[test]
fn read_conflict_stages_1_to_3() {
    let w = conflicted();
    let index = w.b.index().unwrap();
    let conflicts: Vec<_> = index.conflicts().unwrap().map(Result::unwrap).collect();
    assert_eq!(conflicts.len(), 1);
    let c = &conflicts[0];
    let text = |e: &Option<git2::IndexEntry>| {
        let blob = w.b.find_blob(e.as_ref().unwrap().id).unwrap();
        String::from_utf8(blob.content().to_vec()).unwrap()
    };
    assert!(text(&c.ancestor).contains("line two\n"));
    assert!(text(&c.our).contains("line two from b"));
    assert!(text(&c.their).contains("line TWO from a"));
    // Same as `git show :1:Note.md` .. `:3:Note.md`.
    for stage in 1..=3 {
        assert!(index.get_path(Path::new("Note.md"), stage).is_some());
    }
}

fn cli_merge_file(base: &str, ours: &str, theirs: &str) -> Vec<u8> {
    let dir = tmp();
    for (name, text) in [("ours", ours), ("base", base), ("theirs", theirs)] {
        fs::write(dir.path().join(name), text).unwrap();
    }
    let out = Command::new("git")
        .args(["-c", "merge.conflictStyle=merge", "merge-file", "-p"])
        .args(["-L", "ours", "-L", "base", "-L", "theirs", "ours", "base", "theirs"])
        .current_dir(dir.path())
        .output()
        .unwrap();
    out.stdout
}

fn git2_merge_file(base: &str, ours: &str, theirs: &str) -> (Vec<u8>, bool) {
    fn input<'a>(text: &'a str, label: &str) -> git2::MergeFileInput<'a> {
        let mut i = git2::MergeFileInput::new();
        i.content(text.as_bytes()).path(label);
        i
    }
    let mut opts = MergeFileOptions::new();
    opts.ancestor_label("base")
        .our_label("ours")
        .their_label("theirs");
    let res = git2::merge_file(
        &input(base, "base"),
        &input(ours, "ours"),
        &input(theirs, "theirs"),
        Some(&mut opts),
    )
    .unwrap();
    (res.content().to_vec(), res.is_automergeable())
}

#[test]
fn merge_file_matches_git_cli_markers() {
    let cases = [
        // one conflicting line
        ("a\nb\nc\n", "a\nB1\nc\n", "a\nB2\nc\n"),
        // clean merge of separate lines
        ("a\nb\nc\nd\ne\n", "A\nb\nc\nd\ne\n", "a\nb\nc\nd\nE\n"),
        // no trailing newline
        ("a\nb", "a\nours", "a\ntheirs"),
        // both sides add at the end
        ("a\n", "a\nx\n", "a\ny\n"),
        // two separate conflicts
        (
            "1\n2\n3\n4\n5\n6\n7\n",
            "1\nX\n3\n4\n5\nX\n7\n",
            "1\nY\n3\n4\n5\nY\n7\n",
        ),
        // empty base (both added the file)
        ("", "ours\n", "theirs\n"),
    ];
    for (base, ours, theirs) in cases {
        let (ours_git2, clean) = git2_merge_file(base, ours, theirs);
        let cli = cli_merge_file(base, ours, theirs);
        assert_eq!(
            String::from_utf8_lossy(&ours_git2),
            String::from_utf8_lossy(&cli),
            "case {base:?} {ours:?} {theirs:?}"
        );
        assert_eq!(clean, !String::from_utf8_lossy(&cli).contains("<<<<<<<"));
    }
}

#[test]
fn finish_merge_commit_has_two_parents() {
    let w = conflicted();
    let ours = w.b.head().unwrap().target().unwrap();
    let theirs = w.b.find_reference("MERGE_HEAD").unwrap().target().unwrap();
    write(&w.b, "Note.md", "# Note\n\nline one\nresolved\nline three\n");
    let mut index = w.b.index().unwrap();
    index.add_path(Path::new("Note.md")).unwrap(); // clears stages 1-3
    index.write().unwrap();
    assert!(!index.has_conflicts());
    let tree = w.b.find_tree(index.write_tree().unwrap()).unwrap();
    let sig = w.b.signature().unwrap();
    // `commit --no-edit` uses .git/MERGE_MSG; libgit2 wrote one too.
    let msg = w.b.message().unwrap();
    assert!(msg.starts_with("Merge"), "{msg}");
    let parents = [&w.b.find_commit(ours).unwrap(), &w.b.find_commit(theirs).unwrap()];
    let oid = w.b.commit(Some("HEAD"), &sig, &sig, &msg, &tree, &parents).unwrap();
    w.b.cleanup_state().unwrap(); // removes MERGE_HEAD, MERGE_MSG
    let c = w.b.find_commit(oid).unwrap();
    assert_eq!(c.parent_ids().collect::<Vec<_>>(), [ours, theirs]);
    assert_eq!(w.b.state(), RepositoryState::Clean);
    push(&w.b).unwrap();
}

#[test]
fn abort_merge_restores_pre_merge_state() {
    let w = world();
    // An ignored private file must survive the abort.
    fs::write(w.b.path().join("info/exclude"), "/Secret.md\n").unwrap();
    write(&w.b, "Secret.md", "# Secret\n");
    write(&w.a, "Note.md", "# Note\n\nline one\nline TWO from a\nline three\n");
    add_all(&w.a);
    commit(&w.a, "a edits");
    push(&w.a).unwrap();
    write(&w.b, "Note.md", "# Note\n\nline one\nline two from b\nline three\n");
    add_all(&w.b);
    let before = commit(&w.b, "b edits");
    fetch(&w.b);
    merge_upstream(&w.b);
    assert_eq!(w.b.state(), RepositoryState::Merge);

    // `git merge --abort` is `reset --merge` to ORIG_HEAD. libgit2 has no
    // --merge mode; a hard reset to HEAD plus cleanup_state is the closest.
    let head = w.b.head().unwrap().peel_to_commit().unwrap();
    w.b.reset(head.as_object(), ResetType::Hard, None).unwrap();
    w.b.cleanup_state().unwrap();

    assert_eq!(w.b.state(), RepositoryState::Clean);
    assert!(!w.b.path().join("MERGE_HEAD").exists());
    assert_eq!(w.b.head().unwrap().target(), Some(before));
    assert!(!w.b.index().unwrap().has_conflicts());
    let note = fs::read_to_string(w.b.workdir().unwrap().join("Note.md")).unwrap();
    assert!(note.contains("line two from b") && !note.contains("<<<<<<<"));
    assert!(w.b.workdir().unwrap().join("Secret.md").is_file());
}

#[test]
fn rev_list_ahead_behind() {
    let w = world();
    write(&w.a, "A.md", "# A\n");
    add_all(&w.a);
    commit(&w.a, "a1");
    push(&w.a).unwrap();
    for i in 0..2 {
        write(&w.b, &format!("B{i}.md"), "# B\n");
        add_all(&w.b);
        commit(&w.b, "b");
    }
    fetch(&w.b);
    let local = w.b.head().unwrap().target().unwrap();
    let upstream = w.b
        .find_reference("refs/remotes/origin/main")
        .unwrap()
        .target()
        .unwrap();
    // `rev-list --left-right --count @{upstream}...HEAD` prints "behind ahead".
    let (ahead, behind) = w.b.graph_ahead_behind(local, upstream).unwrap();
    assert_eq!((ahead, behind), (2, 1));
}

#[test]
fn push_to_bare_and_reject_non_fast_forward() {
    let w = world();
    write(&w.a, "A.md", "# A\n");
    add_all(&w.a);
    let tip = commit(&w.a, "a1");
    push(&w.a).unwrap();
    let bare = Repository::open_bare(w.a.find_remote("origin").unwrap().url().unwrap()).unwrap();
    assert_eq!(bare.refname_to_id("refs/heads/main").unwrap(), tip);

    // b is behind; its push must fail, not silently succeed.
    write(&w.b, "B.md", "# B\n");
    add_all(&w.b);
    commit(&w.b, "b1");
    let err = push(&w.b).unwrap_err();
    assert!(!err.is_empty());
    assert_eq!(bare.refname_to_id("refs/heads/main").unwrap(), tip);
}

fn proxy() -> git2::ProxyOptions<'static> {
    let mut p = git2::ProxyOptions::new();
    p.auto();
    p
}

#[test]
fn https_ls_remote_and_fetch_public_github() {
    let url = "https://github.com/octocat/Hello-World.git";
    let mut remote = git2::Remote::create_detached(url).unwrap();
    // libgit2 ignores proxy env vars unless asked; the CLI honours them.
    let conn = remote
        .connect_auth(Direction::Fetch, None, Some(proxy()))
        .unwrap();
    let heads = conn.list().unwrap();
    assert!(heads.iter().any(|h| h.name() == "refs/heads/master"));
    drop(conn);

    let dir = tmp();
    let repo = init(dir.path(), true);
    let mut remote = repo.remote("origin", url).unwrap();
    let mut cbs = RemoteCallbacks::new();
    // A PAT would be offered here; a public repo never asks.
    cbs.credentials(|_, _, _| git2::Cred::userpass_plaintext("x-access-token", "unused"));
    let mut opts = FetchOptions::new();
    opts.remote_callbacks(cbs).proxy_options(proxy());
    remote
        .fetch(&["+refs/heads/master:refs/remotes/origin/master"], Some(&mut opts), None)
        .unwrap();
    let tip = repo.refname_to_id("refs/remotes/origin/master").unwrap();
    assert!(repo.find_commit(tip).is_ok());
    println!(
        "libgit2 {:?}, https={}",
        git2::Version::get().libgit2_version(),
        git2::Version::get().https()
    );
}
