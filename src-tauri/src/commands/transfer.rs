//! Export and import commands: zips of pages, and Notion exports.

use super::blocking;
use crate::state::AppState;
use crate::{export, notion_import};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, State};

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

#[derive(Clone, Serialize)]
struct NotionImportProgress {
    current: usize,
    total: usize,
}

/// Imports Notion HTML export zips (the parts of one export) into the
/// workspace, top-level pages at its root. Emits `notion-import-progress` after
/// each page it writes.
#[tauri::command]
pub(crate) async fn import_notion(
    app: AppHandle,
    paths: Vec<String>,
    state: State<'_, AppState>,
) -> Result<notion_import::Summary, String> {
    let root = state.require_workspace()?;
    let workspace = root.clone();
    let ignored = state.ignored_dirs();
    let summary = blocking(move || {
        let zips: Vec<PathBuf> = paths.iter().map(PathBuf::from).collect();
        notion_import::import(&workspace, &zips, &ignored, |current, total| {
            let _ = app.emit(
                "notion-import-progress",
                NotionImportProgress { current, total },
            );
        })
    })
    .await??;
    state.reindex_all(&root);
    Ok(summary)
}
