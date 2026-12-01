//! Notion import. Desktop only: an export arrives as zips the user picks on disk.

use super::blocking;
use crate::notion_import;
use crate::state::AppState;
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, State};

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
