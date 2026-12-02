//! The Tauri commands, by area. Each one parses its arguments, calls the core,
//! updates the search index, and emits what the frontend listens for.

#[cfg(desktop)]
pub(crate) mod ai;
pub(crate) mod assets;
pub(crate) mod files;
pub(crate) mod git;
#[cfg(desktop)]
pub(crate) mod install;
#[cfg(desktop)]
pub(crate) mod notion;
pub(crate) mod pages;
pub(crate) mod settings;
pub(crate) mod system;
pub(crate) mod transfer;
pub(crate) mod vault;
pub(crate) mod workspace;

pub(crate) async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())
}
