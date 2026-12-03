//! Settings commands. Each write goes to the workspace's settings file and
//! returns the settings after it.

use crate::settings::{self, Settings};
use crate::state::AppState;
use crate::{pages, paths};
use tauri::State;

#[tauri::command]
pub(crate) fn get_settings(state: State<AppState>) -> Settings {
    state
        .require_workspace()
        .map(|root| settings::load(&root))
        .unwrap_or_default()
}

/// Replaces the fields in `patch` and keeps the rest. A null clears a field.
#[tauri::command]
pub(crate) fn patch_settings(
    patch: serde_json::Map<String, serde_json::Value>,
    state: State<AppState>,
) -> Result<Settings, String> {
    let root = state.require_workspace()?;
    let settings = settings::patch(&root, patch)?;
    state.saw_settings(&settings);
    Ok(settings)
}

#[tauri::command]
pub(crate) fn set_page_pinned(
    id: String,
    pinned: bool,
    state: State<AppState>,
) -> Result<Settings, String> {
    let root = state.require_workspace()?;
    paths::abs_path_from_id(&root, &id)?;
    let settings = settings::set_pinned(&root, &id, pinned)?;
    state.saw_settings(&settings);
    Ok(settings)
}

/// Ranks `ids`, the sibling pages of one level of the sidebar, in that order.
#[tauri::command]
pub(crate) fn set_page_order(ids: Vec<String>, state: State<AppState>) -> Result<Settings, String> {
    let root = state.require_workspace()?;
    for id in &ids {
        paths::abs_path_from_id(&root, id)?;
    }
    let settings = settings::set_page_order(&root, &ids)?;
    state.saw_settings(&settings);
    Ok(settings)
}

/// The name a new page gets from name template `template` now.
#[tauri::command]
pub(crate) fn preview_page_name(template: String) -> String {
    let expanded = pages::expand_name_template(&template);
    pages::sanitize_filename(&pages::template_title(&expanded, 0))
}

#[tauri::command]
pub(crate) fn get_default_ignored_patterns() -> Vec<String> {
    paths::default_ignored_dirs()
}
