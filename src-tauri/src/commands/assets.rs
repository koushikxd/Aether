//! Asset commands: images and attachments in the workspace's `assets/` folder.

use crate::state::AppState;
use crate::{pages, paths};
use base64::Engine;
use std::path::{Path, PathBuf};
use tauri::State;
use tokio::fs;

fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("jpg"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        [b'B', b'M', ..] => Some("bmp"),
        [b'I', b'I', b'*', 0, ..] | [b'M', b'M', 0, b'*', ..] => Some("tiff"),
        _ => None,
    }
}

#[tauri::command]
pub(crate) async fn save_clipboard_image(
    base64_data: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    const NO_IMAGE: &str =
        "Could not paste the image: the clipboard held no image data. Copy the image again, then paste.";
    if base64_data.trim().is_empty() {
        return Err(NO_IMAGE.to_string());
    }

    let root = state.require_workspace()?;

    let image_data = base64::engine::general_purpose::STANDARD
        .decode(&base64_data)
        .map_err(|_| NO_IMAGE.to_string())?;

    if image_data.is_empty() {
        return Err(NO_IMAGE.to_string());
    }
    let extension = image_extension(&image_data).ok_or(
        "Could not paste this image: Aether reads only PNG, JPEG, GIF, WebP, BMP, and TIFF. Paste one of those instead.",
    )?;

    let assets_dir = root.join(paths::ASSETS_DIR);
    fs::create_dir_all(&assets_dir)
        .await
        .map_err(assets_folder_error)?;

    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let (target_name, _) = pages::first_free(
        |n| {
            format!(
                "{}.{extension}",
                pages::numbered(&format!("screenshot-{timestamp}"), n)
            )
        },
        |name| assets_dir.join(name).exists(),
    );
    let target_path = assets_dir.join(&target_name);

    fs::write(&target_path, &image_data)
        .await
        .map_err(|e| {
            format!("Could not save the pasted image: {e}. Check that you can write to the workspace folder.")
        })?;

    Ok(format!("{}/{target_name}", paths::ASSETS_DIR))
}

async fn copy_into_assets(state: &AppState, source: &Path) -> Result<String, String> {
    let assets_dir = state.require_workspace()?.join(paths::ASSETS_DIR);

    fs::create_dir_all(&assets_dir)
        .await
        .map_err(assets_folder_error)?;

    let target_name = pages::asset_name(&assets_dir, source);
    fs::copy(source, assets_dir.join(&target_name))
        .await
        .map_err(|e| {
            format!("Could not copy the file into the workspace: {e}. Check that it still exists and that you can write to the workspace folder.")
        })?;
    Ok(format!("{}/{target_name}", paths::ASSETS_DIR))
}

fn assets_folder_error(e: std::io::Error) -> String {
    format!("Could not create the assets folder: {e}. Check that you can write to the workspace folder.")
}

pub(crate) const IMAGE_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "tiff", "tif", "ico", "avif",
];

#[tauri::command]
pub(crate) async fn copy_image_to_assets(
    source_path: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let source = PathBuf::from(&source_path);
    if !source.exists() {
        return Err(
            "Could not find that image. It may have been moved or deleted, so pick it again."
                .to_string(),
        );
    }

    let extension = source
        .extension()
        .and_then(|e| e.to_str())
        .ok_or("Invalid file extension")?;

    if !IMAGE_EXTENSIONS.contains(&extension.to_lowercase().as_str()) {
        return Err("Only image files can be copied to assets".to_string());
    }

    copy_into_assets(&state, &source).await
}

#[tauri::command]
pub(crate) async fn copy_file_to_assets(
    source_path: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let source = PathBuf::from(&source_path);
    if !source.is_file() {
        return Err("Only files can be attached".to_string());
    }
    copy_into_assets(&state, &source).await
}

fn asset_file(workspace_root: &Path, path: &str) -> Result<PathBuf, String> {
    let resolved = Path::new(path).canonicalize();
    let assets = workspace_root.join(paths::ASSETS_DIR).canonicalize();
    match (resolved, assets) {
        (Ok(path), Ok(assets)) if path.starts_with(&assets) && path.is_file() => Ok(path),
        _ => Err("Not a file in the assets folder".to_string()),
    }
}

/// Size in bytes of a file in `<workspace>/assets/`, given its absolute path.
#[tauri::command]
pub(crate) async fn get_asset_size(
    path: String,
    state: State<'_, AppState>,
) -> Result<u64, String> {
    let path = asset_file(&state.require_workspace()?, &path)?;
    let meta = fs::metadata(&path).await.map_err(|e| e.to_string())?;
    Ok(meta.len())
}

/// Extensions of files that the OS runs, or that point it at something to run,
/// rather than opening them in an app.
const EXECUTABLE_EXTENSIONS: &[&str] = &[
    "exe", "com", "bat", "cmd", "msi", "msp", "scr", "pif", "cpl", "hta", "lnk", "url", "reg",
    "vbs", "vbe", "js", "jse", "wsf", "wsh", "ps1", "psm1", "jar", "app", "command", "tool",
    "terminal", "workflow", "action", "pkg", "mpkg", "sh", "bash", "zsh", "csh", "ksh", "fish",
    "py", "pyw", "pl", "rb", "desktop", "appimage", "run",
];

pub(crate) fn openable_asset(workspace_root: &Path, path: &str) -> Result<PathBuf, String> {
    let path = asset_file(workspace_root, path)?;
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if EXECUTABLE_EXTENSIONS.contains(&extension.as_str()) {
        return Err(
            "Aether won't open executable files. Open it from your file manager instead."
                .to_string(),
        );
    }
    Ok(path)
}

/// Opens a file in `<workspace>/assets/`, given its absolute path, in the OS's
/// default app for it.
#[tauri::command]
pub(crate) async fn open_asset(
    app: tauri::AppHandle,
    path: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let path = openable_asset(&state.require_workspace()?, &path)?;
    #[cfg(target_os = "android")]
    return tauri::async_runtime::spawn_blocking(move || open_on_android(&app, &path))
        .await
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        tauri_plugin_opener::open_path(&path, None::<&str>)
            .map_err(|e| {
                format!("Could not open the file: {e}. Check that an app that opens this kind of file is installed.")
            })
    }
}

/// The opener hands Android a bare path, which no other app may read;
/// MainActivity.openFile grants a content URI instead.
#[cfg(target_os = "android")]
fn open_on_android(app: &tauri::AppHandle, path: &Path) -> Result<(), String> {
    use tauri::Manager;
    let window = app
        .get_webview_window("main")
        .ok_or("Could not open the file")?;
    let (tx, rx) = std::sync::mpsc::channel();
    let path = path.to_string_lossy().into_owned();
    window
        .with_webview(move |webview| {
            webview.jni_handle().exec(move |env, activity, _| {
                let mut call = || -> jni::errors::Result<Option<String>> {
                    let path = env.new_string(&path)?;
                    let error = env
                        .call_method(
                            activity,
                            "openFile",
                            "(Ljava/lang/String;)Ljava/lang/String;",
                            &[jni::objects::JValue::Object(&path)],
                        )?
                        .l()?;
                    if error.is_null() {
                        return Ok(None);
                    }
                    Ok(Some(env.get_string(&error.into())?.into()))
                };
                let result = call();
                if result.is_err() {
                    let _ = env.exception_clear();
                }
                let _ = tx.send(result);
            });
        })
        .map_err(|e| e.to_string())?;
    match rx.recv_timeout(std::time::Duration::from_secs(5)) {
        Ok(Ok(None)) => Ok(()),
        Ok(Ok(Some(error))) => Err(error),
        _ => Err("Could not open the file".to_string()),
    }
}

/// An image in the workspace, given its path relative to it, as base64.
#[tauri::command]
pub(crate) async fn read_asset_base64(
    path: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let root = state.require_workspace()?;
    let rel = Path::new(&path);
    if !rel
        .components()
        .all(|c| matches!(c, std::path::Component::Normal(_)))
    {
        return Err("Not a file in the workspace".to_string());
    }
    let extension = rel
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !IMAGE_EXTENSIONS.contains(&extension.as_str()) {
        return Err("Only images can be embedded".to_string());
    }
    let bytes = fs::read(root.join(rel))
        .await
        .map_err(|_| format!("Could not read {path}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}
