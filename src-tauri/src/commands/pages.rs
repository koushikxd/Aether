//! Page commands: list, read, create, save, move, duplicate, delete, search.

use super::blocking;
use crate::pages::{self, Page, PageInfo, PageMetadata, SubPageCounts};
use crate::search::SearchResult;
use crate::state::AppState;
use tauri::State;

/// Every page, in no order: the frontend sorts them.
#[tauri::command]
pub(crate) async fn list_pages(state: State<'_, AppState>) -> Result<Vec<PageMetadata>, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    blocking(move || pages::list(&root, &ignored)).await
}

#[tauri::command]
pub(crate) async fn read_page(id: String, state: State<'_, AppState>) -> Result<Page, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    Ok(blocking(move || pages::read(&root, &ignored, &id)).await??)
}

#[tauri::command]
pub(crate) async fn get_page_info(
    id: String,
    state: State<'_, AppState>,
) -> Result<PageInfo, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let created = blocking(move || pages::created(&root, &ignored, &id)).await??;
    Ok(PageInfo { created })
}

/// The absolute path of page `id`: its file, or the folder of a bare page.
#[tauri::command]
pub(crate) async fn page_path(id: String, state: State<'_, AppState>) -> Result<String, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let path = blocking(move || pages::on_disk(&root, &ignored, &id)).await??;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub(crate) async fn create_page(
    parent_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Page, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let template = state
        .settings
        .read()
        .expect("settings read lock")
        .default_page_name
        .clone();
    let page = blocking(move || {
        let (parent, template) = (parent_id.as_deref(), template.as_deref());
        pages::create_from_template(&root, &ignored, parent, template)
    })
    .await??;
    state.index_page(&page);
    Ok(page)
}

/// Saves `content` to page `id` (a new top-level page when None). A changed
/// title renames the page.
#[tauri::command]
pub(crate) async fn save_page(
    id: Option<String>,
    content: String,
    state: State<'_, AppState>,
) -> Result<Page, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let workspace = root.clone();
    let saved = blocking(move || {
        pages::save(
            &workspace,
            &ignored,
            id.as_deref(),
            &content,
            &pages::nothing_forbidden,
        )
    })
    .await??;
    if saved.renamed.moves.is_empty() {
        state.index_page(&saved.page);
    } else {
        state.reindex_moved(&root, &saved.renamed.moved);
    }
    Ok(saved.page)
}

/// Moves page `id` with its sub-pages into `parent_id` (`""` for the top
/// level). Returns its new id.
#[tauri::command]
pub(crate) async fn move_page(
    id: String,
    parent_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let workspace = root.clone();
    let (new_id, renamed) = blocking(move || {
        pages::move_page(
            &workspace,
            &ignored,
            &id,
            &parent_id,
            &pages::nothing_forbidden,
        )
    })
    .await??;
    state.reindex_moved(&root, &renamed.moved);
    Ok(new_id)
}

/// A copy of page `id` next to it, with " (Copy)" after its title. Its
/// sub-pages stay with the original.
#[tauri::command]
pub(crate) async fn duplicate_page(
    id: String,
    state: State<'_, AppState>,
) -> Result<PageMetadata, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let store = state.key_store.clone();
    let page = blocking(move || pages::duplicate(&root, &ignored, store.as_ref(), &id)).await??;
    state.index_page(&page);
    Ok(page.metadata())
}

/// Deletes page `id` with its sub-pages, and their pins.
#[tauri::command]
pub(crate) async fn delete_page(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let deleted = blocking(move || pages::delete(&root, &ignored, &id)).await??;
    state.unindex_pages(&deleted);
    Ok(())
}

#[tauri::command]
pub(crate) async fn sub_page_counts(
    id: String,
    state: State<'_, AppState>,
) -> Result<SubPageCounts, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    Ok(blocking(move || pages::sub_page_counts(&root, &ignored, &id)).await??)
}

#[tauri::command]
pub(crate) async fn search_pages(
    query: String,
    state: State<'_, AppState>,
) -> Result<Vec<SearchResult>, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let index = state.search_index.clone();
    blocking(move || {
        let index = index.read().expect("search index read lock");
        pages::search(&root, &ignored, index.as_ref(), &query, 20)
    })
    .await
}
