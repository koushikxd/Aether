//! Export and import commands: zips of pages.

use super::blocking;
use crate::export;
use crate::state::AppState;
use std::path::Path;
use tauri::State;

/// Zips the whole workspace to `dest`, without private pages unless
/// `include_private`.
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

/// Zips the page `id`, whose current content is `markdown`, with its
/// sub-pages and their assets, without private pages unless `include_private`.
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

/// Unpacks an exported zip into the workspace; returns the number of files written.
#[tauri::command]
pub(crate) async fn import_zip(path: String, state: State<'_, AppState>) -> Result<usize, String> {
    let root = state.require_workspace()?;
    let workspace = root.clone();
    let written = blocking(move || export::import(&workspace, Path::new(&path))).await??;
    state.reindex_all(&root);
    Ok(written)
}
