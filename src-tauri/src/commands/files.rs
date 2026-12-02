//! Markdown files outside the page model: the file a preview window shows,
//! and importing one as a page.

use crate::state::AppState;
use crate::{pages, paths, window};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};
use tokio::fs;

#[tauri::command]
pub(crate) async fn write_file(path: String, contents: Vec<u8>) -> Result<(), String> {
    // No path: the suggested file name is the page's title, and the page may be private.
    fs::write(&path, contents).await.map_err(|e| {
        format!("Could not save the file: {e}. Check that you can write to the folder you picked, then try again.")
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileContent {
    pub path: String,
    pub content: String,
    pub title: String,
    pub modified: i64,
}

/// The markdown file at `path`, which must exist.
fn markdown_file(path: &str) -> Result<PathBuf, String> {
    let file_path = PathBuf::from(path);
    if !paths::is_markdown_extension(&file_path) {
        return Err("Only .md and .markdown files are allowed".to_string());
    }
    let canonical = file_path
        .canonicalize()
        .map_err(|_| format!("Could not find {path}. It may have been moved or deleted."))?;
    if !canonical.is_file() {
        return Err(format!("Not a file: {}", path));
    }
    Ok(canonical)
}

async fn file_content(path: String, file: &Path, content: String) -> Result<FileContent, String> {
    let metadata = fs::metadata(file)
        .await
        .map_err(|e| format!("Could not read {path}: {e}. Check that the file still exists."))?;
    Ok(FileContent {
        path,
        title: pages::extract_title(&content),
        content,
        modified: paths::modified_secs(&metadata),
    })
}

#[tauri::command]
pub(crate) async fn read_file_direct(path: String) -> Result<FileContent, String> {
    let file = markdown_file(&path)?;
    let content = fs::read_to_string(&file)
        .await
        .map_err(|e| format!("Could not read {path}: {e}. Check that the file still exists."))?;
    file_content(path, &file, content).await
}

#[tauri::command]
pub(crate) async fn save_file_direct(path: String, content: String) -> Result<FileContent, String> {
    let file = markdown_file(&path)?;
    fs::write(&file, &content).await.map_err(|e| {
        format!(
            "Could not save {path}: {e}. Check that you can write to that file, then save again."
        )
    })?;
    file_content(path, &file, content).await
}

#[tauri::command]
pub(crate) async fn import_file_to_workspace(
    app: AppHandle,
    path: String,
    state: State<'_, AppState>,
) -> Result<pages::PageMetadata, String> {
    let source = markdown_file(&path)?;
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let page = super::blocking(move || pages::import_file(&root, &ignored, &source)).await??;
    state.index_page(&page);
    window::select_page(&app, &page.id);
    Ok(page.metadata())
}
