//! Which workspace the app has open, and opening one: at startup, from the
//! folder picker, and from a folder passed on the command line.

use crate::state::AppState;
use crate::{paths, search, settings, vault, watcher};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};

/// The app's own config, in its data folder: the workspace to open at launch.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppConfig {
    pub workspace: Option<String>,
}

fn app_data<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// The config in app data folder `app_data`, which the `aether` CLI reads too.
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

/// A workspace path from a plain path or a `file://` URL, which older builds saved.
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
    // Fail now rather than on the first save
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

/// Where `git_clone_workspace` puts the workspace: a phone has no folder
/// the user picks.
pub fn cloned_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(app_data(app)?.join("workspace"))
}

/// Forgets the open workspace, so the next launch opens none.
pub fn close<R: Runtime>(app: &AppHandle<R>, state: &AppState) -> Result<(), String> {
    save_config(app, &AppConfig::default())?;
    *state.file_watcher.lock().expect("file watcher lock") = None;
    *state.search_index.write().expect("search index write lock") = None;
    *state.workspace.write().expect("workspace write lock") = None;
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
        // An unmounted drive, say: keep it for the next launch.
        eprintln!("Workspace not found (may be temporarily unavailable): {root:?}");
    } else if root.to_string_lossy() != saved {
        let config = AppConfig {
            workspace: Some(root.to_string_lossy().into_owned()),
        };
        let _ = save_config(app, &config);
    }
    open(app, state, &root);
}

fn open<R: Runtime>(app: &AppHandle<R>, state: &AppState, root: &Path) {
    *state.workspace.write().expect("workspace write lock") = Some(root.to_path_buf());
    state.saw_settings(&settings::load(root));
    let ignored = state.ignored_dirs();
    // Nothing waits on these to report to, and the workspace works without them.
    if let Err(e) = vault::decrypt(root, &ignored, state.key_store.as_ref()) {
        eprintln!("Failed to decrypt private pages: {e}");
    }
    let _ = app.asset_protocol_scope().allow_directory(root, true);
    if let Err(e) = search::open(&state.search_index, root, &ignored) {
        eprintln!("Failed to open the search index: {e}");
    }
    if let Err(e) = watcher::watch(app, state, root) {
        eprintln!("{e}");
    }
}
