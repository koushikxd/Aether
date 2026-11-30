use crate::state::AppState;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::test::MockRuntime;
use tauri::{App, AppHandle, Manager, State};
use tempfile::TempDir;
use walkdir::WalkDir;

/// The workspaces that `git::libgit` picks libgit2 for. By root rather than
/// by thread, because commands run off the test's thread.
static LIBGIT_ROOTS: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());

pub fn uses_libgit(root: &Path) -> bool {
    LIBGIT_ROOTS
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .contains(root)
}

/// A temporary workspace wired into a mock Tauri app, so tests can call
/// `#[tauri::command]` functions directly with `workspace.state()`.
pub struct TestWorkspace {
    dir: TempDir,
    app: App<MockRuntime>,
}

impl TestWorkspace {
    pub fn new() -> Self {
        let dir = TempDir::new().expect("create temp workspace");
        let app = tauri::test::mock_app();
        let state = AppState::default();
        *state.workspace.write().expect("workspace write lock") = Some(dir.path().to_path_buf());
        app.manage(state);
        Self { dir, app }
    }

    /// A workspace whose git work goes through libgit2, as on Android.
    pub fn with_libgit() -> Self {
        let workspace = Self::new();
        LIBGIT_ROOTS
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(workspace.root().to_path_buf());
        workspace
    }

    pub fn handle(&self) -> &AppHandle<MockRuntime> {
        self.app.handle()
    }

    pub fn state(&self) -> State<'_, AppState> {
        self.app.state::<AppState>()
    }

    pub fn root(&self) -> &Path {
        self.dir.path()
    }

    pub fn write(&self, rel: &str, content: &str) {
        self.write_bytes(rel, content.as_bytes());
    }

    pub fn write_bytes(&self, rel: &str, bytes: &[u8]) {
        let path = self.root().join(rel);
        std::fs::create_dir_all(path.parent().expect("parent dir")).expect("create parent dirs");
        std::fs::write(path, bytes).expect("write file");
    }

    pub fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.root().join(rel)).expect("read file")
    }

    /// Sets the pinned pages to `ids`, in that order.
    pub fn pin(&self, ids: &[&str]) {
        crate::settings::update(self.root(), |s| {
            s.pinned_page_ids = Some(ids.iter().map(|id| id.to_string()).collect())
        })
        .expect("pin");
    }

    /// Marks `ids` private as the app does: a key, then the marks.
    pub fn mark_private(&self, ids: &[&str]) {
        use tauri::async_runtime::block_on;
        block_on(crate::commands::vault::vault_generate_key(self.state())).expect("generate key");
        let ids = ids.iter().map(|id| id.to_string()).collect();
        block_on(crate::commands::vault::vault_set_private(
            ids,
            true,
            self.state(),
        ))
        .expect("mark private");
    }

    pub fn tree(&self) -> Vec<String> {
        let mut files: Vec<String> = WalkDir::new(self.root())
            .into_iter()
            .flatten()
            .filter(|e| e.file_type().is_file())
            .map(|e| {
                e.path()
                    .strip_prefix(self.root())
                    .expect("inside root")
                    .to_string_lossy()
                    .replace('\\', "/")
            })
            .collect();
        files.sort();
        files
    }

    /// Writes the file tree and every file's text to
    /// `target/test-artifacts/<name>.txt` for inspection after the run.
    pub fn save_artifact(&self, name: &str) -> PathBuf {
        let mut dump = String::new();
        for rel in self.tree() {
            let bytes = std::fs::read(self.root().join(&rel)).expect("read file");
            dump.push_str(&format!("=== {rel}\n{}\n", String::from_utf8_lossy(&bytes)));
        }
        save_text_artifact(name, &dump)
    }
}

pub fn save_text_artifact(name: &str, text: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/test-artifacts");
    std::fs::create_dir_all(&dir).expect("create artifact dir");
    let path = dir.join(format!("{name}.txt"));
    std::fs::write(&path, text).expect("write artifact");
    path
}
