//! Watches the open workspace for changes other programs make (another
//! editor, the CLI, an agent, a sync): keeps the search index current and
//! tells the frontend through `file-change` and `settings-changed`.

use crate::pages;
use crate::state::{AppState, FileWatcher};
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

/// Events for one path closer together than this are one change.
const DEBOUNCE: Duration = Duration::from_millis(500);

pub fn watch<R: Runtime>(app: &AppHandle<R>, state: &AppState, root: &Path) -> Result<(), String> {
    let mut slot = state.file_watcher.lock().expect("file watcher mutex");
    if slot.as_ref().is_some_and(|w| w.root == root) {
        return Ok(());
    }
    *slot = None;
    let mut watcher = RecommendedWatcher::new(
        handler(app.clone(), root.to_path_buf(), state.debounce_map.clone()),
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
    debounce_map: Arc<Mutex<HashMap<PathBuf, Instant>>>,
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
            let ignored = state.ignored_dirs();
            let Some(page_id) = paths::id_from_abs_path(&root, path, &ignored) else {
                continue;
            };
            if bounced(&debounce_map, path) {
                continue;
            }
            match pages::read(&root, &ignored, &page_id) {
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
    }
}

/// Whether `path` changed within `DEBOUNCE`, and records this change.
fn bounced(map: &Mutex<HashMap<PathBuf, Instant>>, path: &Path) -> bool {
    let mut map = map.lock().expect("debounce map mutex");
    let now = Instant::now();
    if map.len() > 100 {
        map.retain(|_, last| now.duration_since(*last) < DEBOUNCE);
    }
    if map
        .get(path)
        .is_some_and(|last| now.duration_since(*last) < DEBOUNCE)
    {
        return true;
    }
    map.insert(path.to_path_buf(), now);
    false
}
