//! Runs on an Android phone over adb (see spikes/android-device/run-core.sh).
#![cfg(target_os = "android")]

use git2::{Cred, FetchOptions, PushOptions, RemoteCallbacks, Repository};

const CREDS: &str = "/data/local/tmp/aether-spike/creds";

fn cas() {
    let n = git2_sync_spike::load_android_cas().unwrap();
    println!("loaded {n} system CAs");
    assert!(n > 50);
}

#[test]
fn https_fetch_public_github_with_system_cas() {
    cas();
    let dir = tempfile::tempdir().unwrap();
    let repo = Repository::init_bare(dir.path()).unwrap();
    let mut remote = repo
        .remote("origin", "https://github.com/octocat/Hello-World.git")
        .unwrap();
    remote
        .fetch(&["+refs/heads/master:refs/remotes/origin/master"], None, None)
        .unwrap();
    assert!(repo.refname_to_id("refs/remotes/origin/master").is_ok());
}

fn callbacks(token: &str) -> RemoteCallbacks<'_> {
    let mut cbs = RemoteCallbacks::new();
    // GitHub ignores the username for a token; any non-empty one works.
    cbs.credentials(move |_, _, _| Cred::userpass_plaintext("x-access-token", token));
    cbs
}

/// Needs a throwaway repo and a fine-grained token in CREDS: line 1 the
/// https URL, line 2 the token. Skips when the file is absent.
#[test]
fn pat_clone_commit_push_roundtrip() {
    let Ok(creds) = std::fs::read_to_string(CREDS) else {
        println!("SKIPPED: no {CREDS}");
        return;
    };
    let mut lines = creds.lines();
    let (url, token) = (lines.next().unwrap().trim(), lines.next().unwrap().trim());
    cas();

    let dir = tempfile::tempdir().unwrap();
    let mut fo = FetchOptions::new();
    fo.remote_callbacks(callbacks(token));
    let repo = git2::build::RepoBuilder::new()
        .fetch_options(fo)
        .clone(url, &dir.path().join("a"))
        .unwrap();

    let stamp = format!("{:?}", std::time::SystemTime::now());
    std::fs::write(dir.path().join("a/android-spike.md"), &stamp).unwrap();
    let mut index = repo.index().unwrap();
    index.add_path(std::path::Path::new("android-spike.md")).unwrap();
    index.write().unwrap();
    let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
    let sig = git2::Signature::now("Aether spike", "spike@example.invalid").unwrap();
    // An empty repo has an unborn HEAD: the first commit has no parent.
    let parent = repo.head().ok().map(|h| h.peel_to_commit().unwrap());
    if parent.is_none() {
        repo.set_head("refs/heads/main").unwrap();
    }
    let parents: Vec<&git2::Commit> = parent.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, "test: android spike push", &tree, &parents)
        .unwrap();
    let branch = repo.head().unwrap().shorthand().unwrap().to_string();

    let mut rejected = None;
    let mut cbs = callbacks(token);
    cbs.push_update_reference(|r, status| {
        if let Some(m) = status {
            rejected = Some(format!("{r}: {m}"));
        }
        Ok(())
    });
    let mut po = PushOptions::new();
    po.remote_callbacks(cbs);
    let spec = format!("refs/heads/{branch}:refs/heads/{branch}");
    repo.find_remote("origin").unwrap().push(&[&spec], Some(&mut po)).unwrap();
    drop(po);
    assert_eq!(rejected, None);

    // A second clone sees the pushed file.
    let mut fo = FetchOptions::new();
    fo.remote_callbacks(callbacks(token));
    git2::build::RepoBuilder::new()
        .fetch_options(fo)
        .clone(url, &dir.path().join("b"))
        .unwrap();
    assert_eq!(std::fs::read_to_string(dir.path().join("b/android-spike.md")).unwrap(), stamp);
    println!("pushed and re-cloned {branch}");
}
