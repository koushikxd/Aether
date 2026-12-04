use state::AppState;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use window::Opened;

#[cfg(desktop)]
pub mod agent_git;
mod commands;
mod export;
pub mod git;
#[cfg(desktop)]
pub mod install;
mod merge;
#[cfg(desktop)]
mod notion_import;
pub mod pages;
pub mod paths;
pub mod relink;
mod search;
pub mod settings;
mod state;
#[cfg(test)]
mod test_support;
#[cfg(test)]
mod tests;
pub mod vault;
#[cfg(test)]
mod vault_tests;
// The same tests again, through libgit2 as on Android.
#[cfg(test)]
#[path = "vault_tests.rs"]
#[allow(clippy::duplicate_mod)]
mod vault_tests_libgit;
mod watcher;
mod window;
pub mod workspace;

/// Opens the `.md` files and folders in `args`, the app's command line: a
/// file in the workspace as its page, another file in a preview window, a
/// folder as the workspace. Returns whether it opened a preview window.
fn handle_cli_args(app: &AppHandle, args: &[String], cwd: &str) -> bool {
    #[cfg(desktop)]
    if let Some(id) = agent_git::request_id(args) {
        let mailbox = match agent_git::mailbox() {
            Ok(mailbox) => mailbox,
            Err(e) => {
                eprintln!("Agent request {id}: {e}");
                return false;
            }
        };
        let (app, id) = (app.clone(), id.to_string());
        tauri::async_runtime::spawn_blocking(move || {
            commands::git::answer_agent_request(&app, &mailbox, &id)
        });
        return false;
    }
    let mut opened_file = false;
    let mut opened_preview = false;

    for arg in args.iter().skip(1) {
        if arg.starts_with('-') {
            continue;
        }
        let path = PathBuf::from(cwd).join(arg);
        let opened = window::open_markdown_file(app, &path);
        if opened != Opened::Nothing {
            opened_file = true;
            opened_preview |= opened == Opened::Preview;
        } else if path.is_dir() {
            let canonical = dunce::canonicalize(&path).unwrap_or(path.clone());
            let state = app.state::<AppState>();
            match workspace::choose(app, &state, &canonical) {
                Ok(()) => {
                    // For when the app is already running (single-instance)
                    let _ = app.emit("set-workspace", canonical.to_string_lossy());
                    opened_file = true;
                }
                Err(e) => {
                    eprintln!("Failed to initialize workspace {:?}: {}", canonical, e);
                }
            }
            window::show_main(app);
        }
    }

    if !opened_file {
        window::show_main(app);
    }

    opened_preview
}

// On macOS, WKWebView reads per-app preferences from NSUserDefaults to decide
// whether to show the spelling underline and apply auto-correct in contenteditable
// regions. These keys default to off for new bundle IDs, which is why a fresh
// Tauri app gets neither the red underline nor auto-replace even when the HTML
// `spellcheck`/`autocorrect` attributes are set. Seed missing WebKit preferences
// before the webview is constructed; existing user-toggled values still win.
#[cfg(target_os = "macos")]
fn enable_webview_spellcheck_defaults() {
    use objc2_foundation::{NSString, NSUserDefaults};

    let keys = [
        "WebContinuousSpellCheckingEnabled",
        "WebGrammarCheckingEnabled",
        "WebAutomaticSpellingCorrectionEnabled",
    ];

    let defaults = NSUserDefaults::standardUserDefaults();
    for key in keys {
        let key = NSString::from_str(key);
        if defaults.objectForKey(&key).is_none() {
            defaults.setBool_forKey(true, &key);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "macos")]
    enable_webview_spellcheck_defaults();

    let context = tauri::generate_context!();
    #[cfg(target_os = "android")]
    let key_store: Arc<dyn vault::KeyStore> = Arc::new(vault::android_store::AndroidKeyStore);
    #[cfg(not(target_os = "android"))]
    let key_store: Arc<dyn vault::KeyStore> = Arc::new(vault::key_file::FileKeyStore::new(
        dirs::data_local_dir().map(|dir| dir.join(&context.config().identifier).join("vault-keys")),
    ));
    // Before any plugin, so every handler, the single-instance one too, finds it.
    let builder = tauri::Builder::default().manage(AppState::with_store(key_store));
    #[cfg(desktop)]
    let builder = builder
        // Single-instance: forward CLI args from subsequent launches to the running instance
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            handle_cli_args(app, &args, &cwd);
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Visibility stays with setup below, which hides the main window when
        // only a preview opens; native fullscreen is not restored.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .with_filter(|label| label == "main")
                .build(),
        );
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            #[cfg(desktop)]
            std::thread::spawn(agent_git::prune_mailbox);

            // Before any sync, so the first HTTPS remote already verifies.
            #[cfg(target_os = "android")]
            if let Err(e) = git::libgit::load_android_cas() {
                eprintln!("Failed to load the system CA certificates for git: {e}");
            }

            #[cfg(windows)]
            std::thread::spawn(|| {
                if let Err(e) = install::refresh_cli() {
                    eprintln!("Failed to update the installed CLI: {e}");
                }
            });

            workspace::restore(app.handle(), &app.state::<AppState>());

            // The main window starts hidden. A file opened from outside the workspace
            // shows only its preview window, unless no workspace is set yet: then the
            // main window shows too, so a new user can pick one in the WorkspacePicker.
            let args: Vec<String> = std::env::args().collect();
            let opened_preview = if args.len() > 1 {
                let cwd = std::env::current_dir()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned();
                handle_cli_args(app.handle(), &args, &cwd)
            } else {
                false
            };

            if let Some(main_window) = app.get_webview_window("main") {
                let has_workspace = app.state::<AppState>().require_workspace().is_ok();

                if opened_preview && has_workspace {
                    let _ = main_window.hide();
                } else {
                    let _ = main_window.show();
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                let app = window.app_handle();
                for path in paths {
                    window::open_markdown_file(app, path);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::workspace::get_workspace,
            commands::workspace::set_workspace,
            commands::workspace::rebuild_search_index,
            commands::pages::list_pages,
            commands::pages::read_page,
            commands::pages::get_page_info,
            commands::pages::page_path,
            commands::pages::save_page,
            commands::pages::delete_page,
            commands::pages::sub_page_counts,
            commands::pages::create_page,
            commands::pages::move_page,
            commands::pages::duplicate_page,
            commands::pages::search_pages,
            commands::settings::get_settings,
            commands::settings::patch_settings,
            commands::settings::set_page_pinned,
            commands::settings::set_page_order,
            commands::settings::preview_page_name,
            commands::settings::get_default_ignored_patterns,
            commands::assets::copy_image_to_assets,
            commands::assets::copy_file_to_assets,
            commands::assets::get_asset_size,
            commands::assets::open_asset,
            commands::assets::read_asset_base64,
            commands::assets::save_clipboard_image,
            commands::transfer::export_workspace_zip,
            commands::transfer::export_page_zip,
            commands::transfer::import_zip,
            #[cfg(desktop)]
            commands::notion::import_notion,
            commands::files::write_file,
            commands::files::read_file_direct,
            commands::files::save_file_direct,
            commands::files::import_file_to_workspace,
            commands::git::git_is_available,
            commands::git::git_get_status,
            commands::git::git_init_repo,
            commands::git::git_commit,
            commands::git::git_sync,
            commands::git::git_is_enabled,
            commands::git::git_fetch,
            commands::git::git_add_remote,
            commands::git::git_set_remote_url,
            commands::git::git_remove_remote,
            commands::git::git_push_with_upstream,
            commands::git::git_conflicts,
            commands::git::git_resolve_conflict,
            commands::git::git_finish_merge,
            commands::git::git_abort_merge,
            commands::git::git_clone_workspace,
            commands::git::git_has_token,
            commands::git::git_set_token,
            commands::git::git_remove_token,
            commands::git::git_get_author,
            commands::git::git_set_author,
            commands::git::remove_workspace,
            commands::vault::vault_status,
            commands::vault::vault_generate_key,
            commands::vault::vault_enter_key,
            commands::vault::vault_show_key,
            commands::vault::vault_set_private,
            #[cfg(desktop)]
            commands::ai::ai_check_claude_cli,
            #[cfg(desktop)]
            commands::ai::ai_check_codex_cli,
            #[cfg(desktop)]
            commands::ai::ai_check_opencode_cli,
            #[cfg(desktop)]
            commands::ai::ai_check_ollama_cli,
            #[cfg(desktop)]
            commands::ai::ai_execute_claude,
            #[cfg(desktop)]
            commands::ai::ai_execute_codex,
            #[cfg(desktop)]
            commands::ai::ai_execute_opencode,
            #[cfg(desktop)]
            commands::ai::ai_execute_ollama,
            commands::system::copy_to_clipboard,
            commands::system::open_in_file_manager,
            commands::system::open_url_safe,
            #[cfg(desktop)]
            commands::install::install_cli,
            #[cfg(desktop)]
            commands::install::uninstall_cli,
            #[cfg(desktop)]
            commands::install::get_cli_status,
            #[cfg(desktop)]
            commands::install::get_skill_status,
            #[cfg(desktop)]
            commands::install::install_skill,
            commands::system::set_title_bar_theme,
        ])
        .build(context)
        .expect("error while building tauri application");

    // Use .run() callback to handle macOS "Open With" file events
    // RunEvent::Opened is macOS-only in Tauri v2
    app.run(|_app_handle, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = _event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    window::open_markdown_file(_app_handle, &path);
                }
            }
        }
    });
}
