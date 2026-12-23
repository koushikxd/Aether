use state::AppState;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Manager};
use window::Opened;

#[cfg(desktop)]
pub mod agent_git;
#[cfg(desktop)]
pub mod app_dirs;
mod commands;
pub mod created;
mod export;
pub mod git;
pub mod history;
#[cfg(desktop)]
pub mod install;
mod key_store;
mod merge;
#[cfg(desktop)]
mod notion_import;
pub mod page_cache;
pub mod pages;
pub mod paths;
#[cfg(test)]
mod perf_tests;
mod process;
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
#[cfg(test)]
#[path = "vault_tests.rs"]
#[allow(clippy::duplicate_mod)]
mod vault_tests_libgit;
mod watcher;
mod window;
pub mod workspace;

fn handle_cli_args(
    app: &AppHandle,
    args: &[String],
    cwd: &str,
    open_folder: fn(&AppHandle, &Path),
) -> bool {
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
            open_folder(app, &dunce::canonicalize(&path).unwrap_or(path));
            opened_file = true;
            window::show_main(app);
        }
    }

    if !opened_file {
        window::show_main(app);
    }

    opened_preview
}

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
    let key_store: Arc<dyn key_store::KeyStore> = Arc::new(key_store::android::AndroidKeyStore);
    #[cfg(not(target_os = "android"))]
    let key_store: Arc<dyn key_store::KeyStore> = Arc::new(key_store::file::FileKeyStore::new(
        app_dirs::local_data().map(|dir| dir.join("vault-keys")),
    ));
    let builder = tauri::Builder::default().manage(AppState::with_store(key_store));
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            handle_cli_args(app, &args, &cwd, |app, folder| {
                workspace::open_from_launch(app, &app.state(), folder)
            });
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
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

            let args: Vec<String> = std::env::args().collect();
            let opened_preview = if args.len() > 1 {
                let cwd = std::env::current_dir()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned();
                handle_cli_args(app.handle(), &args, &cwd, |app, folder| {
                    if let Err(e) = workspace::choose(app, &app.state(), folder) {
                        eprintln!("Failed to initialize workspace {folder:?}: {e}");
                    }
                })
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
        .on_page_load(|webview, payload| {
            if webview.label() == "main"
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            {
                window::main_page_loaded(webview.app_handle());
            }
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
            commands::workspace::main_window_ready,
            commands::workspace::take_workspace_problems,
            commands::workspace::set_workspace,
            commands::workspace::rebuild_search_index,
            commands::pages::list_pages,
            commands::pages::read_page,
            commands::pages::get_page_info,
            commands::pages::list_backlinks,
            commands::pages::list_page_versions,
            commands::pages::read_page_version,
            commands::pages::page_path,
            commands::pages::save_page,
            commands::pages::rename_headings,
            commands::pages::delete_page,
            commands::pages::list_archived_pages,
            commands::pages::restore_archived_page,
            commands::pages::delete_archived_pages,
            commands::pages::clean_archive,
            commands::pages::sub_page_counts,
            commands::pages::create_page,
            commands::pages::move_page,
            commands::pages::duplicate_page,
            commands::pages::search_pages,
            commands::pages::find_pages,
            commands::pages::rank_pages,
            commands::pages::record_page_open,
            commands::pages::clear_search_history,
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
            commands::ai::ai_check,
            #[cfg(desktop)]
            commands::ai::ai_execute,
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
