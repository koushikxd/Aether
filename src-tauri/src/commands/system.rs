use std::path::Path;
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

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
    check_web_link(&url)?;
    tauri_plugin_opener::open_url(&url, None::<&str>).map_err(|e| {
        format!(
            "Could not open the link: {e}. Check that a default app is set for this kind of link."
        )
    })
}

fn check_web_link(url: &str) -> Result<(), String> {
    let parsed = url::Url::parse(url).map_err(|e| {
        format!("This link is not a valid web address: {e}. Edit the link, then try again.")
    })?;
    match parsed.scheme() {
        "http" | "https" | "mailto" => Ok(()),
        scheme => Err(format!(
            "URL scheme '{scheme}' is not allowed. Only http, https, and mailto are permitted."
        )),
    }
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
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        let _ = (r, g, b);
        if let Some(window) = app.get_webview_window("main") {
            window
                .with_webview(move |webview| {
                    webview.jni_handle().exec(move |env, activity, _| {
                        let dark = jni::objects::JValue::Bool(is_dark.into());
                        let _ = env.call_method(activity, "setDarkBars", "(Z)V", &[dark]);
                    });
                })
                .map_err(|e| e.to_string())?;
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    {
        let _ = (app, is_dark, r, g, b);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::check_web_link;

    #[test]
    fn only_web_and_mail_links_open_in_the_browser() {
        for allowed in [
            "https://example.com",
            "http://example.com/a?b=1",
            "mailto:a@example.com",
        ] {
            assert_eq!(check_web_link(allowed), Ok(()), "{allowed}");
        }
        for refused in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "ms-settings:",
            "example.com",
        ] {
            assert!(check_web_link(refused).is_err(), "{refused}");
        }
    }
}
