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
    if state.workspace.read().expect("workspace lock").as_deref() != Some(root) {
        return;
    }
    if !path.exists() && vault::is_stashed(root, path) {
        return;
    }
    let ignored = state.ignored_dirs();
    let Some(page_id) = paths::id_from_abs_path(root, path, &ignored) else {
        return;
    };
    match pages::read(root, &ignored, &page_id) {
        Ok(page) if path.is_file() => state.index_page(&page),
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

    type Received = Arc<Mutex<Vec<(Instant, String)>>>;

    fn watched(workspace: &TestWorkspace) -> (PathBuf, Received) {
        workspace.write("Page.md", "# Page\n");
        let root = workspace.root().canonicalize().unwrap();
        *workspace.state().workspace.write().unwrap() = Some(root.clone());
        let received = Received::default();
        let log = received.clone();
        workspace.handle().listen("file-change", move |event| {
            log.lock()
                .unwrap()
                .push((Instant::now(), event.payload().to_string()));
        });
        super::watch(workspace.handle(), &workspace.state(), &root).unwrap();
        sleep(Duration::from_millis(300));
        (root, received)
    }

    fn reported(received: &Received, page: &str) -> bool {
        let quoted = format!("\"{page}\"");
        let deadline = Instant::now() + super::DEBOUNCE * 6;
        while Instant::now() < deadline {
            if received
                .lock()
                .unwrap()
                .iter()
                .any(|(_, payload)| payload.contains(&quoted))
            {
                return true;
            }
            sleep(super::DEBOUNCE / 10);
        }
        false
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
            received.last().is_some_and(|(at, _)| *at >= back),
            "the last file-change came before the page was back"
        );
    }

    #[test]
    fn a_page_moved_into_the_sync_stash_is_not_reported() {
        let workspace = TestWorkspace::new();
        let (root, received) = watched(&workspace);

        let stashed = root.join(".git/aether-stash/Page.md");
        std::fs::create_dir_all(stashed.parent().unwrap()).unwrap();
        std::fs::rename(root.join("Page.md"), &stashed).unwrap();
        std::fs::write(root.join("Probe.md"), "# Probe\n").unwrap();

        assert!(reported(&received, "Probe"), "the watcher reported nothing");
        assert!(!reported(&received, "Page"));
    }

    #[test]
    fn a_change_still_pending_when_the_workspace_closes_is_not_reported() {
        let workspace = TestWorkspace::new();
        let (root, received) = watched(&workspace);
        std::fs::write(root.join("Probe.md"), "# Probe\n").unwrap();
        assert!(reported(&received, "Probe"), "the watcher reported nothing");

        std::fs::write(root.join("Page.md"), "# Page\n\nEdited\n").unwrap();
        sleep(Duration::from_millis(100));
        *workspace.state().workspace.write().unwrap() = Some(PathBuf::from("/elsewhere"));

        assert!(!reported(&received, "Page"));
    }
}
