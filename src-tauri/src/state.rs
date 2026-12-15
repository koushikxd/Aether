use crate::history::History;
use crate::key_store::KeyStore;
use crate::page_cache::PageCache;
use crate::pages::backlinks::LinkIndex;
use crate::pages::{Page, PageMetadata};
use crate::paths::Move;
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
    pub(crate) workspace_data: RwLock<Option<PathBuf>>,
    pub(crate) page_cache: Mutex<PageCache>,
    pub(crate) link_index: Mutex<LinkIndex>,
    pub(crate) last_listed: RwLock<Arc<Vec<PageMetadata>>>,
    pub(crate) history: Mutex<History>,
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
            workspace_data: RwLock::default(),
            page_cache: Mutex::default(),
            link_index: Mutex::default(),
            last_listed: RwLock::default(),
            history: Mutex::default(),
        }
    }

    pub(crate) fn require_workspace(&self) -> Result<PathBuf, String> {
        self.workspace
            .read()
            .expect("workspace read lock")
            .clone()
            .ok_or_else(|| "Open a workspace first.".to_string())
    }

    pub(crate) fn pinned_page_ids(&self) -> Vec<String> {
        self.settings
            .read()
            .expect("settings read lock")
            .pinned_page_ids
            .clone()
            .unwrap_or_default()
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

    pub(crate) fn list_pages(&self, root: &Path, ignored: &[String]) -> Vec<PageMetadata> {
        let mut cache = self.page_cache.lock().expect("page cache lock");
        let listed = crate::pages::list_cached(root, ignored, &mut cache);
        if cache.dirty {
            if let Some(data) = self
                .workspace_data
                .read()
                .expect("workspace data lock")
                .as_deref()
            {
                if let Err(e) = crate::page_cache::save(data, &mut cache) {
                    eprintln!("{e}");
                }
            }
        }
        *self.last_listed.write().expect("last listed lock") = Arc::new(listed.clone());
        listed
    }

    pub(crate) fn saved(&self, page: &crate::pages::Page) {
        let mut last = self.last_listed.write().expect("last listed lock");
        let Some(at) = last.iter().position(|listed| listed.id == page.id) else {
            return;
        };
        let listed = &mut Arc::make_mut(&mut last)[at];
        listed.title.clone_from(&page.title);
        listed.preview.clone_from(&page.preview);
        listed.modified = page.modified;
    }

    pub(crate) fn listed(&self, root: &Path, ignored: &[String]) -> Arc<Vec<PageMetadata>> {
        let last = self.last_listed.read().expect("last listed lock").clone();
        if !last.is_empty() {
            return last;
        }
        self.list_pages(root, ignored);
        self.last_listed.read().expect("last listed lock").clone()
    }

    pub(crate) fn change_history(&self, change: impl FnOnce(&mut History)) {
        let mut history = self.history.lock().expect("history lock");
        change(&mut history);
        if let Some(data) = self
            .workspace_data
            .read()
            .expect("workspace data lock")
            .as_deref()
        {
            if let Err(e) = crate::history::save(data, &history) {
                eprintln!("{e}");
            }
        }
    }

    pub(crate) fn follow_moves(&self, moves: &[Move]) {
        if !moves.is_empty() {
            self.change_history(|history| history.follow_moves(moves));
        }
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
