//! Private page commands: the vault key, and marking pages private.

use super::git::with_vault;
use crate::state::AppState;
use crate::{pages, vault};
use tauri::State;

#[tauri::command]
pub(crate) async fn vault_status(state: State<'_, AppState>) -> Result<vault::VaultStatus, String> {
    with_vault(&state, vault::status).await?
}

#[tauri::command]
pub(crate) async fn vault_generate_key(state: State<'_, AppState>) -> Result<String, String> {
    with_vault(&state, |root, _, store| vault::generate_key(root, store)).await?
}

#[tauri::command]
pub(crate) async fn vault_enter_key(
    key: String,
    state: State<'_, AppState>,
) -> Result<vault::VaultStatus, String> {
    with_vault(&state, move |root, ignored, store| {
        vault::enter_key(root, ignored, store, &key)?;
        vault::status(root, ignored, store)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn vault_show_key(state: State<'_, AppState>) -> Result<String, String> {
    with_vault(&state, |root, _, store| vault::show_key(root, store)).await?
}

#[tauri::command]
pub(crate) async fn vault_set_private(
    ids: Vec<String>,
    is_private: bool,
    state: State<'_, AppState>,
) -> Result<vault::VaultStatus, String> {
    with_vault(&state, move |root, ignored, store| {
        pages::set_private(root, ignored, store, &ids, is_private)?;
        vault::status(root, ignored, store)
    })
    .await?
}
