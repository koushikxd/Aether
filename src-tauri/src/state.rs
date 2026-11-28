//! The app's state across commands: the open workspace, its settings, its
//! search index and file watcher, and the locks that keep git work apart.

use crate::pages::Page;
use crate::relink::Moved;
use crate::search::SearchIndex;
use crate::settings::Settings;
use crate::vault;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

/// The watcher of one workspace, which `watcher::watch` starts. Dropping it
/// stops the watching.
pub(crate) struct FileWatcher {
    pub(crate) root: PathBuf,
    pub(crate) _watcher: Box<dyn notify::Watcher + Send>,
}

pub struct AppState {
    pub(crate) workspace: RwLock<Option<PathBuf>>,
    /// The settings as last seen on disk, so the file watcher can tell when
    /// they changed. Commands that write settings update it.
    pub(crate) settings: RwLock<Settings>,
    pub(crate) file_watcher: Mutex<Option<FileWatcher>>,
    /// Written only to swap workspaces, so searches and index updates run side by side.
    pub(crate) search_index: Arc<RwLock<Option<SearchIndex>>>,
    pub(crate) debounce_map: Arc<Mutex<HashMap<PathBuf, Instant>>>,
    pub(crate) key_store: Arc<dyn vault::KeyStore>,
    /// Held by all git work, so the app's and the agent CLI's never interleave.
    pub(crate) git_lock: Arc<Mutex<()>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::with_store(vault::default_store())
    }
}

impl AppState {
    pub(crate) fn with_store(key_store: Arc<dyn vault::KeyStore>) -> Self {
        Self {
            workspace: RwLock::default(),
            settings: RwLock::default(),
            file_watcher: Mutex::default(),
            search_index: Arc::default(),
            debounce_map: Arc::default(),
            key_store,
            git_lock: Arc::default(),
        }
    }

    pub(crate) fn require_workspace(&self) -> Result<PathBuf, String> {
        self.workspace
            .read()
            .expect("workspace read lock")
            .clone()
            .ok_or_else(|| "Open a workspace first.".to_string())
    }

    pub(crate) fn ignored_dirs(&self) -> Vec<String> {
        self.settings
            .read()
            .expect("settings read lock")
            .ignored_dirs()
    }

    /// Records `settings` as what the settings file holds now.
    pub(crate) fn saw_settings(&self, settings: &Settings) {
        *self.settings.write().expect("settings write lock") = settings.clone();
    }

    /// Updates the search index after the files changed. The files are the
    /// truth and the index only finds them, so a failure here is logged and
    /// the change it follows still succeeds.
    fn update_index(&self, what: &str, update: impl FnOnce(&SearchIndex) -> anyhow::Result<()>) {
        let index = self.search_index.read().expect("search index read lock");
        if let Some(Err(e)) = index.as_ref().map(update) {
            eprintln!("Failed to {what} in the search index: {e}");
        }
    }

    pub(crate) fn index_page(&self, page: &Page) {
        self.update_index("add a page", |index| {
            index.index_page(&page.id, &page.content, page.modified)
        });
    }

    pub(crate) fn unindex_pages(&self, ids: &[String]) {
        self.update_index("remove pages", |index| index.delete_pages(ids));
    }

    /// Re-indexes the pages that moved. The file watcher re-indexes the other
    /// pages whose links changed.
    pub(crate) fn reindex_moved(&self, root: &Path, moved: &[Moved]) {
        self.update_index("move pages", |index| index.reindex(root, moved));
    }

    /// Indexes the workspace at `root` anew, after an import wrote many pages.
    pub(crate) fn reindex_all(&self, root: &Path) {
        if let Err(e) = rebuild_index(&self.search_index, root, &self.ignored_dirs()) {
            eprintln!("{e}");
        }
    }
}

/// Indexes the workspace at `root` anew. Takes the index alone, so that the
/// rebuild can run off the async runtime.
pub(crate) fn rebuild_index(
    index: &RwLock<Option<SearchIndex>>,
    root: &Path,
    ignored: &[String],
) -> Result<(), String> {
    let index = index.read().expect("search index read lock");
    let index = index.as_ref().ok_or("The search index is not open.")?;
    index
        .rebuild_index(root, ignored)
        .map_err(|e| format!("Could not rebuild the search index: {e}"))
}
