//! App and OS helpers: the file manager, links, the clipboard, the
//! CLI and agent skill installs, and the Windows title bar.

use crate::install;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CliStatus {
    pub installed: bool,
    pub path: Option<String>,
}

#[tauri::command]
pub(crate) fn copy_to_clipboard(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn open_in_file_manager(path: String) -> Result<(), String> {
    if !Path::new(&path).is_dir() {
        return Err("Path does not exist or is not a directory".to_string());
    }
    tauri_plugin_opener::open_path(&path, None::<&str>)
        .map_err(|e| format!("Could not open the folder: {e}"))
}

#[tauri::command]
pub(crate) async fn open_url_safe(url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|e| format!("Invalid URL: {}", e))?;

    match parsed.scheme() {
        "http" | "https" | "mailto" => {}
        scheme => {
            return Err(format!(
                "URL scheme '{}' is not allowed. Only http, https, and mailto are permitted.",
                scheme
            ))
        }
    }

    tauri_plugin_opener::open_url(&url, None::<&str>)
        .map_err(|e| format!("Failed to open URL: {}", e))
}

#[tauri::command]
pub(crate) fn get_cli_status() -> Result<CliStatus, String> {
    let target = install::cli_target()?;
    let installed = install::bundled_cli().is_ok_and(|cli| install::cli_installed(&target, &cli));
    Ok(CliStatus {
        installed,
        path: installed.then(|| target.to_string_lossy().into_owned()),
    })
}

#[tauri::command]
pub(crate) fn install_cli() -> Result<String, String> {
    let target = install::cli_target()?;
    install::install_cli(&target, &install::bundled_cli()?)?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
pub(crate) fn uninstall_cli() -> Result<(), String> {
    install::uninstall_cli(&install::cli_target()?)
}

#[tauri::command]
pub(crate) fn get_skill_status() -> Result<install::SkillStatus, String> {
    let home = dirs::home_dir().ok_or("Cannot find the home folder")?;
    Ok(install::skill_status(&home))
}

#[tauri::command]
pub(crate) fn install_skill() -> Result<(), String> {
    let home = dirs::home_dir().ok_or("Cannot find the home folder")?;
    install::install_skill(&home)
}

#[cfg(target_os = "windows")]
mod windows_title_bar {
    use tauri::WebviewWindow;

    #[allow(non_snake_case)]
    mod dwm {
        pub const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
        pub const DWMWA_CAPTION_COLOR: u32 = 35;
        pub const DWMWA_BORDER_COLOR: u32 = 34;

        extern "system" {
            pub fn DwmSetWindowAttribute(
                hwnd: isize,
                attr: u32,
                value: *const std::ffi::c_void,
                size: u32,
            ) -> i32;
        }
    }

    pub fn apply_title_bar_theme(window: &WebviewWindow, is_dark: bool, rgb: (u8, u8, u8)) {
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        let hwnd = hwnd.0 as isize;

        // Windows COLORREF is little-endian 0x00BBGGRR
        let (r, g, b) = rgb;
        let caption_color: u32 = ((b as u32) << 16) | ((g as u32) << 8) | (r as u32);

        unsafe {
            let set_attr = |attr: u32, value: *const std::ffi::c_void, size: u32| {
                let _ = dwm::DwmSetWindowAttribute(hwnd, attr, value, size);
            };

            let dark_mode: i32 = if is_dark { 1 } else { 0 };
            set_attr(
                dwm::DWMWA_USE_IMMERSIVE_DARK_MODE,
                &dark_mode as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<i32>() as u32,
            );
            set_attr(
                dwm::DWMWA_CAPTION_COLOR,
                &caption_color as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
            set_attr(
                dwm::DWMWA_BORDER_COLOR,
                &caption_color as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

#[tauri::command]
pub(crate) fn set_title_bar_theme(
    app: AppHandle,
    is_dark: bool,
    r: u8,
    g: u8,
    b: u8,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use tauri::Manager;
        for (label, window) in app.webview_windows() {
            if label == "main" || label.starts_with(crate::window::PREVIEW_LABEL_PREFIX) {
                windows_title_bar::apply_title_bar_theme(&window, is_dark, (r, g, b));
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, is_dark, r, g, b);
    }
    Ok(())
}
