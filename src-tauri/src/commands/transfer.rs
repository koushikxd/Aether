use super::blocking;
use crate::export;
use crate::state::AppState;
use std::path::Path;
use tauri::State;

#[tauri::command]
pub(crate) async fn export_workspace_zip(
    dest: String,
    include_private: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    blocking(move || export::export_workspace(&root, &ignored, include_private, Path::new(&dest)))
        .await?
}

#[tauri::command]
pub(crate) async fn export_page_zip(
    id: String,
    markdown: String,
    dest: String,
    include_private: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    blocking(move || {
        let dest = Path::new(&dest);
        export::export_page(&root, &id, &markdown, &ignored, include_private, dest)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn import_zip(path: String, state: State<'_, AppState>) -> Result<usize, String> {
    let root = state.require_workspace()?;
    let workspace = root.clone();
    let written = blocking(move || export::import(&workspace, Path::new(&path))).await??;
    state.reindex_all(&root);
    Ok(written)
}
