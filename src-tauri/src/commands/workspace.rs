use crate::state::AppState;
use crate::workspace;
use serde::Serialize;
use tauri::{AppHandle, State};

#[tauri::command]
pub(crate) fn get_workspace(state: State<AppState>) -> Option<String> {
    state
        .require_workspace()
        .ok()
        .map(|root| root.to_string_lossy().into_owned())
}

#[derive(Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct MainWindowStart {
    pub workspace: Option<String>,
    pub page: Option<String>,
}

#[tauri::command]
pub(crate) fn main_window_ready(state: State<AppState>) -> MainWindowStart {
    let mut listening = state
        .main_window_listening
        .lock()
        .expect("main window lock");
    *listening = true;
    MainWindowStart {
        workspace: state
            .require_workspace()
            .ok()
            .map(|root| root.to_string_lossy().into_owned()),
        page: state.launch_page.lock().expect("launch page lock").take(),
    }
}

#[tauri::command]
pub(crate) fn take_workspace_problems(state: State<AppState>) -> Vec<String> {
    std::mem::take(
        &mut state
            .workspace_problems
            .lock()
            .expect("workspace problems lock"),
    )
}

#[tauri::command]
pub(crate) fn set_workspace(
    app: AppHandle,
    path: String,
    state: State<AppState>,
) -> Result<(), String> {
    let root = workspace::normalize_path(&path)?;
    workspace::choose(&app, &state, &root)
}

#[tauri::command]
pub(crate) async fn rebuild_search_index(state: State<'_, AppState>) -> Result<(), String> {
    let index = state.search_index.clone();
    let (root, ignored) = (state.require_workspace()?, state.ignored_dirs());
    super::blocking(move || crate::state::rebuild_index(&index, &root, &ignored)).await?
}
