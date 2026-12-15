use crate::state::AppState;
use crate::{created, history, page_cache, paths, search, settings, vault, watcher};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, Runtime};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppConfig {
    pub workspace: Option<String>,
}

fn app_data<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn load_config(app_data: &Path) -> AppConfig {
    std::fs::read_to_string(app_data.join("config.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save_config<R: Runtime>(app: &AppHandle<R>, config: &AppConfig) -> Result<(), String> {
    let text = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    std::fs::write(app_data(app)?.join("config.json"), text)
        .map_err(|e| {
            format!("Could not remember the workspace: {e}. Check that you can write to Aether's app data folder, then try again.")
        })
}

pub fn normalize_path(path: &str) -> Result<PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Workspace path is empty".to_string());
    }
    if trimmed.starts_with("file://") {
        let parsed = url::Url::parse(trimmed)
            .map_err(|e| format!("Invalid file URL for workspace: {}", e))?;
        return parsed
            .to_file_path()
            .map_err(|_| "Invalid file URL for workspace".to_string());
    }
    Ok(PathBuf::from(trimmed))
}

pub fn choose<R: Runtime>(app: &AppHandle<R>, state: &AppState, root: &Path) -> Result<(), String> {
    let unusable = |e: std::io::Error| {
        format!("Could not use this folder as a workspace: {e}. Pick a folder you can edit.")
    };
    std::fs::create_dir_all(root.join(paths::ASSETS_DIR)).map_err(unusable)?;
    let aether_dir = root.join(paths::APP_DIR);
    std::fs::create_dir_all(&aether_dir).map_err(unusable)?;
    let write_test = aether_dir.join(".write-test");
    std::fs::write(&write_test, b"ok").map_err(unusable)?;
    let _ = std::fs::remove_file(&write_test);

    save_config(
        app,
        &AppConfig {
            workspace: Some(root.to_string_lossy().into_owned()),
        },
    )?;
    open(app, state, root);
    Ok(())
}

pub fn open_from_launch<R: Runtime>(app: &AppHandle<R>, state: &AppState, root: &Path) {
    let listening = state
        .main_window_listening
        .lock()
        .expect("main window lock");
    if *listening {
        let _ = app.emit("set-workspace", root.to_string_lossy());
    } else if let Err(e) = choose(app, state, root) {
        eprintln!("Failed to initialize workspace {root:?}: {e}");
    }
}

pub fn cloned_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(app_data(app)?.join("workspace"))
}

pub fn close<R: Runtime>(app: &AppHandle<R>, state: &AppState) -> Result<(), String> {
    save_config(app, &AppConfig::default())?;
    *state.file_watcher.lock().expect("file watcher lock") = None;
    *state.search_index.write().expect("search index write lock") = None;
    *state.workspace.write().expect("workspace write lock") = None;
    *state.workspace_data.write().expect("workspace data lock") = None;
    *state.page_cache.lock().expect("page cache lock") = Default::default();
    *state.link_index.lock().expect("link index lock") = Default::default();
    *state.last_listed.write().expect("last listed lock") = Default::default();
    *state.history.lock().expect("history lock") = Default::default();
    Ok(())
}

pub fn restore<R: Runtime>(app: &AppHandle<R>, state: &AppState) {
    let Some(saved) = app_data(app)
        .ok()
        .and_then(|dir| load_config(&dir).workspace)
    else {
        return;
    };
    let Ok(root) = normalize_path(&saved) else {
        let _ = save_config(app, &AppConfig::default());
        return;
    };
    if !root.is_dir() {
        eprintln!("Workspace not found (may be temporarily unavailable): {root:?}");
    } else if root.to_string_lossy() != saved {
        let config = AppConfig {
            workspace: Some(root.to_string_lossy().into_owned()),
        };
        let _ = save_config(app, &config);
    }
    open(app, state, &root);
}

pub fn data_dir(app_data: &Path, root: &Path) -> PathBuf {
    use sha2::Digest;
    let hash = sha2::Sha256::digest(root.to_string_lossy().as_bytes());
    let name: String = hash[..8].iter().map(|b| format!("{b:02x}")).collect();
    app_data.join("workspaces").join(name)
}

fn open_device_data<R: Runtime>(app: &AppHandle<R>, state: &AppState, root: &Path) {
    let data = app_data(app).ok().map(|dir| data_dir(&dir, root));
    *state.page_cache.lock().expect("page cache lock") =
        data.as_deref().map(page_cache::load).unwrap_or_default();
    *state.link_index.lock().expect("link index lock") = Default::default();
    *state.last_listed.write().expect("last listed lock") = Default::default();
    *state.history.lock().expect("history lock") =
        data.as_deref().map(history::load).unwrap_or_default();
    *state.workspace_data.write().expect("workspace data lock") = data;
}

fn backfill_created<R: Runtime>(app: &AppHandle<R>, root: &Path, ignored: Vec<String>) {
    let (app, root) = (app.clone(), root.to_path_buf());
    std::thread::spawn(move || {
        if let Err(e) = created::ensure_union_merge(&root) {
            eprintln!("{e}");
        }
        match created::backfill(&root, &ignored) {
            Ok(0) => {}
            Ok(_) => {
                let _ = app.emit("pages-changed", ());
            }
            Err(e) => eprintln!("Failed to fill in when pages were created: {e}"),
        }
    });
}

pub(crate) fn open<R: Runtime>(app: &AppHandle<R>, state: &AppState, root: &Path) {
    *state.workspace.write().expect("workspace write lock") = Some(root.to_path_buf());
    open_device_data(app, state, root);
    state.saw_settings(&settings::load(root));
    let ignored = state.ignored_dirs();
    let mut problems = Vec::new();
    if let Err(e) = vault::decrypt(root, &ignored, state.key_store.as_ref()) {
        problems.push(format!("Private pages stayed encrypted. {e}"));
    }
    let _ = app.asset_protocol_scope().allow_directory(root, true);
    if let Err(e) = search::open(&state.search_index, root, &ignored) {
        problems.push(format!(
            "Search will find nothing: its index could not be built ({e}). Open the workspace again to retry."
        ));
    }
    backfill_created(app, root, ignored.clone());
    if let Err(e) = watcher::watch(app, state, root) {
        problems.push(format!(
            "{e}. Edits made in other apps will show only after you open the workspace again."
        ));
    }
    *state
        .workspace_problems
        .lock()
        .expect("workspace problems lock") = problems;
}
