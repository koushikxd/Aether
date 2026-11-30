//! Git sync commands, the merge editor's, and the agent CLI's requests. All
//! git work holds one lock, so the app's and an agent's never interleave.

#[cfg(desktop)]
use crate::agent_git;
use crate::git::sync::{self, SyncOutcome};
use crate::state::AppState;
use crate::{git, merge, vault};
use std::path::Path;
use std::sync::Mutex;
use tauri::State;
#[cfg(desktop)]
use tauri::{AppHandle, Emitter, Manager};

/// The git lock. A panic during git work leaves nothing for the next to wait on.
pub(crate) fn lock_git(lock: &Mutex<()>) -> std::sync::MutexGuard<'_, ()> {
    lock.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub(crate) async fn with_git<T: Send + 'static>(
    state: &AppState,
    f: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let lock = state.git_lock.clone();
    super::blocking(move || {
        let _git = lock_git(&lock);
        f()
    })
    .await
}

pub(crate) async fn with_vault<T: Send + 'static>(
    state: &AppState,
    f: impl FnOnce(&Path, &[String], &dyn vault::KeyStore) -> T + Send + 'static,
) -> Result<T, String> {
    let root = state.require_workspace()?;
    let ignored = state.ignored_dirs();
    let store = state.key_store.clone();
    with_git(state, move || f(&root, &ignored, store.as_ref())).await
}

#[cfg(desktop)]
pub(crate) fn run_agent_request(
    state: &AppState,
    request: &agent_git::Request,
) -> agent_git::Reply {
    // After the lock, so a request that waited sees the workspace open now.
    let _git = lock_git(&state.git_lock);
    let root = state.require_workspace().ok();
    let git_enabled = root.as_deref().is_some_and(|root| {
        state
            .settings
            .read()
            .expect("settings read lock")
            .git_is_enabled(root)
    });
    let ignored = state.ignored_dirs();
    agent_git::answer(
        request,
        &agent_git::Open {
            root: root.as_deref(),
            git_enabled,
            ignored: &ignored,
            store: state.key_store.as_ref(),
        },
    )
}

#[cfg(desktop)]
pub(crate) fn answer_agent_request<R: tauri::Runtime>(
    app: &AppHandle<R>,
    mailbox: &Path,
    id: &str,
) {
    let state = app.state::<AppState>();
    let reply = agent_git::serve(mailbox, id, |request| run_agent_request(&state, request));
    let _ = app.emit("git-state-changed", ());
    if reply.outcome == agent_git::Outcome::HandedOff {
        crate::window::show_main(app);
    }
}

#[tauri::command]
pub(crate) async fn git_conflicts(
    state: State<'_, AppState>,
) -> Result<Vec<merge::ConflictFile>, String> {
    with_vault(&state, |root, _, store| merge::conflicts(root, store)).await?
}

#[tauri::command]
pub(crate) async fn git_resolve_conflict(
    path: String,
    resolution: merge::ConflictResolution,
    state: State<'_, AppState>,
) -> Result<(), String> {
    with_vault(&state, move |root, _, store| {
        merge::resolve(root, store, &path, resolution)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn git_finish_merge(state: State<'_, AppState>) -> Result<SyncOutcome, String> {
    with_vault(&state, sync::finish).await
}

#[tauri::command]
pub(crate) async fn git_abort_merge(state: State<'_, AppState>) -> Result<git::GitResult, String> {
    with_vault(&state, sync::abort).await?
}

#[tauri::command]
pub(crate) async fn git_is_available() -> bool {
    super::blocking(git::is_available).await.unwrap_or(false)
}

#[tauri::command]
pub(crate) async fn git_is_enabled(state: State<'_, AppState>) -> Result<bool, String> {
    let root = state.require_workspace()?;
    Ok(state
        .settings
        .read()
        .expect("settings read lock")
        .git_is_enabled(&root))
}

#[tauri::command]
pub(crate) async fn git_get_status(state: State<'_, AppState>) -> Result<git::GitStatus, String> {
    with_vault(&state, |root, ignored, _| sync::status(root, ignored)).await
}

#[tauri::command]
pub(crate) async fn git_init_repo(state: State<'_, AppState>) -> Result<(), String> {
    with_vault(&state, |root, _, _| git::git_init(root)).await?
}

#[tauri::command]
pub(crate) async fn git_commit(
    message: String,
    state: State<'_, AppState>,
) -> Result<git::GitResult, String> {
    with_vault(&state, move |root, ignored, store| {
        sync::commit(root, ignored, store, &message)
    })
    .await
}

#[tauri::command]
pub(crate) async fn git_sync(state: State<'_, AppState>) -> Result<SyncOutcome, String> {
    with_vault(&state, sync::sync).await
}

#[tauri::command]
pub(crate) async fn git_fetch(state: State<'_, AppState>) -> Result<git::GitResult, String> {
    with_vault(&state, |root, _, _| git::fetch(root)).await
}

#[tauri::command]
pub(crate) async fn git_add_remote(
    url: String,
    state: State<'_, AppState>,
) -> Result<git::GitResult, String> {
    with_vault(&state, move |root, _, _| git::add_remote(root, &url)).await
}

#[tauri::command]
pub(crate) async fn git_set_remote_url(
    url: String,
    state: State<'_, AppState>,
) -> Result<git::GitResult, String> {
    with_vault(&state, move |root, _, _| git::set_remote_url(root, &url)).await
}

#[tauri::command]
pub(crate) async fn git_remove_remote(
    state: State<'_, AppState>,
) -> Result<git::GitResult, String> {
    with_vault(&state, |root, _, _| git::remove_remote(root)).await
}

#[tauri::command]
pub(crate) async fn git_push_with_upstream(
    state: State<'_, AppState>,
) -> Result<git::GitResult, String> {
    with_vault(&state, |root, _, _| git::push_with_upstream(root)).await
}
