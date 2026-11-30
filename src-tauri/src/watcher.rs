//! Watches the open workspace for changes other programs make (another
//! editor, the CLI, an agent, a sync): keeps the search index current and
//! tells the frontend through `file-change` and `settings-changed`.

use crate::state::{AppState, FileWatcher};
use crate::{pages, vault};
use crate::{paths, settings};
use notify::{Config, RecommendedWatcher, RecursiveMode, Watcher as _};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileChangeEvent {
    changed_ids: Vec<String>,
}

/// Events for one path closer together than this are one change, reported
/// after the last: a save that writes twice, or a sync moving a private page
/// out of the workspace and back, reads as the file it ends with.
const DEBOUNCE: Duration = Duration::from_millis(500);

pub fn watch<R: Runtime>(app: &AppHandle<R>, state: &AppState, root: &Path) -> Result<(), String> {
    let mut slot = state.file_watcher.lock().expect("file watcher mutex");
    if slot.as_ref().is_some_and(|w| w.root == root) {
        return Ok(());
    }
    *slot = None;
    let mut watcher = RecommendedWatcher::new(
        handler(app.clone(), root.to_path_buf(), Arc::default()),
        Config::default(),
    )
    .map_err(|e| format!("Could not watch the workspace for changes: {e}"))?;
    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|e| format!("Could not watch the workspace for changes: {e}"))?;
    *slot = Some(FileWatcher {
        root: root.to_path_buf(),
        _watcher: Box::new(watcher),
    });
    Ok(())
}

fn handler<R: Runtime>(
    app: AppHandle<R>,
    root: PathBuf,
    pending: Arc<Mutex<HashMap<PathBuf, Instant>>>,
) -> impl FnMut(notify::Result<notify::Event>) + Send + 'static {
    let settings_path = settings::path(&root);
    move |res| {
        let Ok(event) = res else {
            return;
        };
        let Some(state) = app.try_state::<AppState>() else {
            return;
        };
        for path in &event.paths {
            if *path == settings_path {
                if settings::reload(&state.settings, &root) {
                    let _ = app.emit("settings-changed", ());
                }
                continue;
            }
            if !matches!(
                event.kind,
                notify::EventKind::Create(_)
                    | notify::EventKind::Modify(_)
                    | notify::EventKind::Remove(_)
                    // Some backends report renames and unclassified changes as Any
                    | notify::EventKind::Any
            ) {
                continue;
            }
            let mut map = pending.lock().expect("pending changes mutex");
            let start_flusher = map.is_empty();
            map.insert(path.clone(), Instant::now());
            drop(map);
            if start_flusher {
                let (app, root, pending) = (app.clone(), root.clone(), pending.clone());
                std::thread::spawn(move || flush(&app, &root, &pending));
            }
        }
    }
}

/// Reports each pending path once it has had no event for `DEBOUNCE`, and
/// returns when none is left.
fn flush<R: Runtime>(app: &AppHandle<R>, root: &Path, pending: &Mutex<HashMap<PathBuf, Instant>>) {
    loop {
        std::thread::sleep(DEBOUNCE / 4);
        let mut map = pending.lock().expect("pending changes mutex");
        let quiet: Vec<PathBuf> = map
            .iter()
            .filter(|(_, last)| last.elapsed() >= DEBOUNCE)
            .map(|(path, _)| path.clone())
            .collect();
        for path in &quiet {
            map.remove(path);
        }
        // Decided under the lock, so the next event sees the map empty and starts a flusher
        let done = map.is_empty();
        drop(map);
        for path in &quiet {
            report(app, root, path);
        }
        if done {
            return;
        }
    }
}

fn report<R: Runtime>(app: &AppHandle<R>, root: &Path, path: &Path) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    // A change reported after its workspace closed would go into the next one's index
    if state.workspace.read().expect("workspace lock").as_deref() != Some(root) {
        return;
    }
    // The pull puts it back, and the watcher reports it then
    if !path.exists() && vault::is_stashed(root, path) {
        return;
    }
    let ignored = state.ignored_dirs();
    let Some(page_id) = paths::id_from_abs_path(root, path, &ignored) else {
        return;
    };
    match pages::read(root, &ignored, &page_id) {
        Ok(page) if path.is_file() => state.index_page(&page),
        // Gone, also between the event and the read
        _ if !path.exists() => state.unindex_pages(std::slice::from_ref(&page_id)),
        _ => {}
    }
    let _ = app.emit(
        "file-change",
        FileChangeEvent {
            changed_ids: vec![page_id],
        },
    );
}

#[cfg(test)]
mod tests {
    use crate::test_support::TestWorkspace;
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex};
    use std::thread::sleep;
    use std::time::{Duration, Instant};
    use tauri::Listener;

    type Received = Arc<Mutex<Vec<Instant>>>;

    /// Watches the workspace, holding Page.md, and records when each `file-change` arrives.
    fn watched(workspace: &TestWorkspace) -> (PathBuf, Received) {
        workspace.write("Page.md", "# Page\n");
        // Event paths are canonical, and the temp dir can sit behind a symlink
        let root = workspace.root().canonicalize().unwrap();
        *workspace.state().workspace.write().unwrap() = Some(root.clone());
        let received = Received::default();
        let log = received.clone();
        workspace.handle().listen("file-change", move |_| {
            log.lock().unwrap().push(Instant::now());
        });
        super::watch(workspace.handle(), &workspace.state(), &root).unwrap();
        sleep(Duration::from_millis(300));
        (root, received)
    }

    #[test]
    fn a_page_removed_and_written_back_is_reported_once_it_is_back() {
        let workspace = TestWorkspace::new();
        let (root, received) = watched(&workspace);

        let page = root.join("Page.md");
        std::fs::remove_file(&page).unwrap();
        sleep(Duration::from_millis(400));
        std::fs::write(&page, "# Page\n\nBack\n").unwrap();
        let back = Instant::now();
        sleep(Duration::from_millis(1500));

        let received = received.lock().unwrap();
        assert!(!received.is_empty(), "no file-change at all");
        assert!(
            received.last().is_some_and(|at| *at >= back),
            "the last file-change came before the page was back"
        );
    }

    // A pull holds private pages in the stash for as long as the network takes
    #[test]
    fn a_page_moved_into_the_sync_stash_is_not_reported() {
        let workspace = TestWorkspace::new();
        let (root, received) = watched(&workspace);

        let stashed = root.join(".git/aether-stash/Page.md");
        std::fs::create_dir_all(stashed.parent().unwrap()).unwrap();
        std::fs::rename(root.join("Page.md"), &stashed).unwrap();
        sleep(Duration::from_millis(1500));

        assert!(received.lock().unwrap().is_empty());
    }

    #[test]
    fn a_change_still_pending_when_the_workspace_closes_is_not_reported() {
        let workspace = TestWorkspace::new();
        let (root, received) = watched(&workspace);

        std::fs::write(root.join("Page.md"), "# Page\n\nEdited\n").unwrap();
        sleep(Duration::from_millis(100));
        *workspace.state().workspace.write().unwrap() = Some(PathBuf::from("/elsewhere"));
        sleep(Duration::from_millis(1500));

        assert!(received.lock().unwrap().is_empty());
    }
}
