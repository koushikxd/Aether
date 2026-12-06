use crate::paths;
use crate::state::{AppState, MainPage};
use std::path::Path;
use tauri::{AppHandle, Emitter, Manager, Runtime};

#[cfg(desktop)]
pub(crate) const PREVIEW_LABEL_PREFIX: &str = "preview-";

pub(crate) fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }
}

pub(crate) fn select_page<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let state = app.state::<AppState>();
    let listening = state
        .main_window_listening
        .lock()
        .expect("main window lock");
    if *listening {
        let _ = app.emit_to("main", "select-page", id);
    } else {
        *state.launch_page.lock().expect("launch page lock") = Some(id.to_string());
    }
    drop(listening);
    show_main(app);
}

pub(crate) fn focus_after_main_loads<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let state = app.state::<AppState>();
    let mut main_page = state.main_page.lock().expect("main page lock");
    if !matches!(*main_page, MainPage::Loaded) {
        *main_page = MainPage::LoadingWithPreview(label.to_string());
    }
}

pub(crate) fn main_page_loaded<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let state = app.state::<AppState>();
    let before = std::mem::replace(
        &mut *state.main_page.lock().expect("main page lock"),
        MainPage::Loaded,
    );
    let MainPage::LoadingWithPreview(label) = before else {
        return None;
    };
    if let Some(preview) = app.get_webview_window(&label) {
        let _ = preview.set_focus();
    }
    Some(label)
}

#[derive(PartialEq, Eq)]
pub(crate) enum Opened {
    Nothing,
    Page,
    Preview,
}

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

    builder
        .build()
        .map_err(|e| format!("Failed to create preview window: {e}"))?;
    focus_after_main_loads(app, &label);
    Ok(())
}
