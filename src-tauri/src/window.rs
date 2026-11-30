//! The app's windows: the main one, and a preview window for each markdown
//! file opened from outside the workspace.

use crate::paths;
use crate::state::AppState;
use std::path::Path;
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// The start of every preview window's label.
#[cfg(desktop)]
pub(crate) const PREVIEW_LABEL_PREFIX: &str = "preview-";

/// Brings the main window up, shown and focused.
pub(crate) fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }
}

/// Opens page `id` in the main window and brings it up.
pub(crate) fn select_page<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let _ = app.emit_to("main", "select-page", id);
    show_main(app);
}

/// What opening a file from the OS did.
#[derive(PartialEq, Eq)]
pub(crate) enum Opened {
    /// Not a markdown file, or not one that exists.
    Nothing,
    /// A page of the workspace, in the main window.
    Page,
    Preview,
}

/// Opens markdown file `path`, from the command line, a drop, or Open With:
/// as its page when it is one of the workspace, else in a preview window.
pub(crate) fn open_markdown_file(app: &AppHandle, path: &Path) -> Opened {
    if !paths::is_markdown_extension(path) || !path.is_file() {
        return Opened::Nothing;
    }
    if let Some(id) = workspace_page(app, path) {
        select_page(app, &id);
        return Opened::Page;
    }
    match create_preview_window(app, path) {
        Ok(()) => Opened::Preview,
        Err(e) => {
            eprintln!("{e}");
            Opened::Nothing
        }
    }
}

/// The id of the workspace page at `path`, if it is one.
fn workspace_page(app: &AppHandle, path: &Path) -> Option<String> {
    let state = app.state::<AppState>();
    let root = state.require_workspace().ok()?.canonicalize().ok()?;
    let file = path.canonicalize().ok()?;
    paths::id_from_abs_path(&root, &file, &state.ignored_dirs())
}

#[cfg(mobile)]
fn create_preview_window(_app: &AppHandle, _path: &Path) -> Result<(), String> {
    Err("Opening a file in its own window works only on desktop.".to_string())
}

#[cfg(desktop)]
fn create_preview_window(app: &AppHandle, path: &Path) -> Result<(), String> {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    use tauri::{webview::WebviewWindowBuilder, WebviewUrl};

    let file_path = path.to_string_lossy();
    let mut hasher = DefaultHasher::new();
    file_path.hash(&mut hasher);
    let label = format!("{PREVIEW_LABEL_PREFIX}{:x}", hasher.finish());

    if let Some(window) = app.get_webview_window(&label) {
        return window.set_focus().map_err(|e| e.to_string());
    }

    let filename = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Preview".to_string());
    let url = format!(
        "index.html?mode=preview&file={}",
        urlencoding::encode(&file_path)
    );

    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title(format!("{filename} — Aether"))
        .inner_size(800.0, 600.0)
        .min_inner_size(400.0, 300.0)
        .resizable(true)
        .decorations(true);

    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);

    let window = builder
        .build()
        .map_err(|e| format!("Failed to create preview window: {e}"))?;

    // During a cold start the main window can take focus back when its
    // webview finishes loading, so focus the preview again a moment later.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(500));
        let _ = window.set_focus();
    });

    Ok(())
}
