use crate::key_store::KeyStore;
use crate::pages::Page;
use crate::relink::Moved;
use crate::search::SearchIndex;
use crate::settings::Settings;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

pub(crate) struct FileWatcher {
    pub(crate) root: PathBuf,
    pub(crate) _watcher: Box<dyn notify::Watcher + Send>,
}

#[derive(Default)]
pub(crate) enum MainPage {
    #[default]
    Loading,
    LoadingWithPreview(String),
    Loaded,
}

pub struct AppState {
    pub(crate) workspace: RwLock<Option<PathBuf>>,
    pub(crate) settings: RwLock<Settings>,
    pub(crate) file_watcher: Mutex<Option<FileWatcher>>,
    pub(crate) search_index: Arc<RwLock<Option<SearchIndex>>>,
    pub(crate) key_store: Arc<dyn KeyStore>,
    pub(crate) git_lock: Arc<Mutex<()>>,
    pub(crate) main_window_listening: Mutex<bool>,
    pub(crate) launch_page: Mutex<Option<String>>,
    pub(crate) main_page: Mutex<MainPage>,
    pub(crate) workspace_problems: Mutex<Vec<String>>,
}

#[cfg(test)]
impl Default for AppState {
    fn default() -> Self {
        Self::with_store(crate::key_store::default_store())
    }
}

impl AppState {
    pub(crate) fn with_store(key_store: Arc<dyn KeyStore>) -> Self {
        Self {
            workspace: RwLock::default(),
            settings: RwLock::default(),
            file_watcher: Mutex::default(),
            search_index: Arc::default(),
            key_store,
            git_lock: Arc::default(),
            main_window_listening: Mutex::default(),
            launch_page: Mutex::default(),
            main_page: Mutex::default(),
            workspace_problems: Mutex::default(),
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

    pub(crate) fn saw_settings(&self, settings: &Settings) {
        *self.settings.write().expect("settings write lock") = settings.clone();
    }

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

    pub(crate) fn reindex_moved(&self, root: &Path, moved: &[Moved]) {
        self.update_index("move pages", |index| index.reindex(root, moved));
    }

    pub(crate) fn reindex_all(&self, root: &Path) {
        if let Err(e) = rebuild_index(&self.search_index, root, &self.ignored_dirs()) {
            eprintln!("{e}");
        }
    }
}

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
