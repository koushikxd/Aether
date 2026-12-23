use super::blocking;
use super::git::{with_git, with_vault};
use crate::history::{RankedPage, Titled};
use crate::pages::archive::{self, ArchivedPage};
use crate::pages::backlinks::Backlinks;
use crate::pages::find::{self, FoundPage};
use crate::pages::versions::{self, PageVersions};
use crate::pages::{self, Page, PageInfo, PageMetadata, SubPageCounts};
use crate::relink::HeadingRename;
use crate::search::SearchResult;
use crate::state::AppState;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

#[tauri::command]
pub(crate) async fn list_pages<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<Vec<PageMetadata>, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    blocking(move || app.state::<AppState>().list_pages(&root, &ignored)).await
}

#[tauri::command]
pub(crate) async fn rank_pages<R: Runtime>(
    app: AppHandle<R>,
    query: String,
    limit: usize,
    state: State<'_, AppState>,
) -> Result<Vec<RankedPage>, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    blocking(move || {
        let state = app.state::<AppState>();
        let listed = state.listed(&root, &ignored);
        let pins = state.pinned_page_ids();
        let titled: Vec<Titled> = listed
            .iter()
            .map(|page| Titled {
                id: &page.id,
                title: &page.title,
                preview: &page.preview,
                modified: page.modified,
                pinned: pins.contains(&page.id),
            })
            .collect();
        let history = state.history.lock().expect("history lock");
        history.rank(&titled, &query, crate::created::now(), limit)
    })
    .await
}

#[tauri::command]
pub(crate) async fn record_page_open<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    query: Option<String>,
) -> Result<(), String> {
    blocking(move || {
        app.state::<AppState>()
            .change_history(|history| history.record(&id, query.as_deref(), crate::created::now()))
    })
    .await
}

#[tauri::command]
pub(crate) async fn clear_search_history<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    blocking(move || {
        app.state::<AppState>()
            .change_history(|history| *history = Default::default())
    })
    .await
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

#[tauri::command]
pub(crate) async fn list_backlinks<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    state: State<'_, AppState>,
) -> Result<Backlinks, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    blocking(move || {
        let state = app.state::<AppState>();
        let mut index = state.link_index.lock().expect("link index lock");
        pages::backlinks::backlinks(&root, &ignored, &mut index, &id)
    })
    .await
}

#[tauri::command]
pub(crate) async fn list_page_versions(
    id: String,
    state: State<'_, AppState>,
) -> Result<PageVersions, String> {
    with_vault(&state, move |root, ignored, store| {
        versions::list(root, ignored, store, &id)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn read_page_version(
    id: String,
    commit: String,
    file: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    with_vault(&state, move |root, _, store| {
        versions::read(root, store, &id, &commit, &file)
    })
    .await?
}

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
    title: Option<String>,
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
    let page = with_git(&state, move || {
        let parent = parent_id.as_deref();
        match title {
            Some(title) => pages::create_titled(&root, &ignored, parent, &title),
            None => pages::create_from_template(&root, &ignored, parent, template.as_deref()),
        }
    })
    .await??;
    state.index_page(&page);
    Ok(page)
}

#[tauri::command]
pub(crate) async fn save_page<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<Page, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let workspace = root.clone();
    let saved = with_git(&state, move || {
        pages::save(
            &workspace,
            &ignored,
            &id,
            &content,
            &pages::nothing_forbidden,
        )
    })
    .await??;
    if saved.renamed.moves.is_empty() {
        state.index_page(&saved.page);
        state.saved(&saved.page);
    } else {
        state.reindex_moved(&root, &saved.renamed.moved);
        state.follow_moves(&saved.renamed.moves);
    }
    report_stale_links(&app, &saved.renamed.stale_links);
    Ok(saved.page)
}

#[tauri::command]
pub(crate) async fn move_page<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    parent_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let workspace = root.clone();
    let (new_id, renamed) = with_git(&state, move || {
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
    state.follow_moves(&renamed.moves);
    report_stale_links(&app, &renamed.stale_links);
    Ok(new_id)
}

#[tauri::command]
pub(crate) async fn rename_headings<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    renamed: Vec<HeadingRename>,
    own_links: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let stale = with_git(&state, move || {
        pages::rename_headings(&root, &ignored, &id, &renamed, own_links)
    })
    .await??;
    report_stale_links(&app, &stale);
    Ok(())
}

fn report_stale_links<R: Runtime>(app: &AppHandle<R>, stale: &[String]) {
    if !stale.is_empty() {
        let _ = app.emit("links-not-updated", stale);
    }
}

#[tauri::command]
pub(crate) async fn duplicate_page(
    id: String,
    state: State<'_, AppState>,
) -> Result<PageMetadata, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let store = state.key_store.clone();
    let page = with_git(&state, move || {
        pages::duplicate(&root, &ignored, store.as_ref(), &id)
    })
    .await??;
    state.index_page(&page);
    Ok(page.metadata(crate::created::now()))
}

#[tauri::command]
pub(crate) async fn delete_page(
    id: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let deleted = with_git(&state, move || pages::delete(&root, &ignored, &id)).await??;
    state.unindex_pages(&deleted.ids);
    state.change_history(|history| history.forget(&deleted.ids));
    Ok(deleted.archive_key)
}

#[tauri::command]
pub(crate) async fn list_archived_pages(
    state: State<'_, AppState>,
) -> Result<Vec<ArchivedPage>, String> {
    let root = state.require_workspace()?;
    with_git(&state, move || archive::list(&root)).await
}

#[tauri::command]
pub(crate) async fn restore_archived_page(
    key: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let workspace = root.clone();
    let restored = with_git(&state, move || archive::restore(&workspace, &ignored, &key)).await??;
    state.reindex_moved(&root, &restored.pages);
    Ok(restored.id)
}

#[tauri::command]
pub(crate) async fn delete_archived_pages(
    keys: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let root = state.require_workspace()?;
    Ok(with_git(&state, move || archive::remove(&root, &keys)).await??)
}

#[tauri::command]
pub(crate) async fn clean_archive(days: u32, state: State<'_, AppState>) -> Result<(), String> {
    let root = state.require_workspace()?;
    with_git(&state, move || {
        crate::settings::check_readable(&root)?;
        Ok(archive::clean(&root, days)?)
    })
    .await?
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
pub(crate) async fn find_pages<R: Runtime>(
    app: AppHandle<R>,
    query: String,
    limit: usize,
    state: State<'_, AppState>,
) -> Result<Vec<FoundPage>, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    blocking(move || {
        let state = app.state::<AppState>();
        let listed = state.listed(&root, &ignored);
        let pins = state.pinned_page_ids();
        let index = state.search_index.read().expect("search index read lock");
        let in_text = |limit| pages::search(&root, &ignored, index.as_ref(), &query, limit);
        let history = state.history.lock().expect("history lock");
        let now = crate::created::now();
        find::find(&listed, &pins, &history, in_text, &query, now, limit)
    })
    .await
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
