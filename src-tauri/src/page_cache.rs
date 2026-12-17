use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const VERSION: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stamp {
    modified_ns: u64,
    size: u64,
}

impl Stamp {
    pub fn of(metadata: &std::fs::Metadata) -> Self {
        let modified_ns = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |since| since.as_nanos() as u64);
        Self {
            modified_ns,
            size: metadata.len(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Cached {
    pub stamp: Stamp,
    pub title: String,
    pub preview: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct PageCache {
    version: u32,
    pub entries: HashMap<String, Cached>,
    #[serde(skip)]
    pub dirty: bool,
}

pub fn file(workspace_data: &Path) -> PathBuf {
    workspace_data.join("page-cache.json")
}

pub fn load(workspace_data: &Path) -> PageCache {
    std::fs::read_to_string(file(workspace_data))
        .ok()
        .and_then(|text| serde_json::from_str::<PageCache>(&text).ok())
        .filter(|cache| cache.version == VERSION)
        .unwrap_or_default()
}

pub fn save(workspace_data: &Path, cache: &mut PageCache) -> Result<(), String> {
    let could_not = |e: std::io::Error| {
        format!("Could not save the page list cache: {e}. Check that you can write to Aether's app data folder.")
    };
    cache.version = VERSION;
    std::fs::create_dir_all(workspace_data).map_err(could_not)?;
    let text = serde_json::to_string(cache).map_err(|e| e.to_string())?;
    let temp = workspace_data.join(format!(".page-cache.{}.tmp", std::process::id()));
    std::fs::write(&temp, text).map_err(could_not)?;
    std::fs::rename(&temp, file(workspace_data)).map_err(could_not)?;
    cache.dirty = false;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestWorkspace;

    fn titles(listed: &[crate::pages::PageMetadata]) -> Vec<(String, String)> {
        let mut titles: Vec<_> = listed
            .iter()
            .map(|page| (page.id.clone(), page.title.clone()))
            .collect();
        titles.sort();
        titles
    }

    #[test]
    fn a_cached_list_matches_a_fresh_one_after_edits_adds_and_deletes() {
        let workspace = TestWorkspace::new();
        let root = workspace.root();
        workspace.write("Home.md", "# Home\n\nfirst\n");
        workspace.write("Gone.md", "# Gone\n");
        let mut cache = PageCache::default();
        crate::pages::list_cached(root, &[], &mut cache);
        cache.dirty = false;

        std::fs::write(root.join("Home.md"), "# Home page\n\nedited\n").expect("edit");
        std::fs::remove_file(root.join("Gone.md")).expect("delete");
        workspace.write("New.md", "# New\n");
        let cached = crate::pages::list_cached(root, &[], &mut cache);

        assert!(cache.dirty);
        assert_eq!(titles(&cached), titles(&crate::pages::list(root, &[])));
        assert_eq!(
            cached
                .iter()
                .find(|p| p.id == "Home")
                .expect("Home")
                .preview,
            "edited"
        );
        assert_eq!(cache.entries.len(), 2);
    }

    #[test]
    fn an_unchanged_workspace_lists_from_the_cache_without_marking_it_dirty() {
        let workspace = TestWorkspace::new();
        workspace.write("Home.md", "# Home\n");
        let mut cache = PageCache::default();
        crate::pages::list_cached(workspace.root(), &[], &mut cache);
        cache.dirty = false;
        cache.entries.get_mut("Home").expect("cached").title = "From cache".into();

        let listed = crate::pages::list_cached(workspace.root(), &[], &mut cache);

        assert!(!cache.dirty);
        assert_eq!(listed[0].title, "From cache");
    }

    #[test]
    fn a_saved_cache_loads_back_and_one_from_another_version_is_dropped() {
        let workspace = TestWorkspace::new();
        workspace.write("Home.md", "# Home\n");
        let data = tempfile::TempDir::new().expect("data dir");
        let mut cache = PageCache::default();
        crate::pages::list_cached(workspace.root(), &[], &mut cache);

        save(data.path(), &mut cache).expect("save");
        let loaded = load(data.path());
        let text = std::fs::read_to_string(file(data.path())).expect("read");
        std::fs::write(
            file(data.path()),
            text.replace(&format!("\"version\":{VERSION}"), "\"version\":0"),
        )
        .expect("rewrite");

        assert!(!cache.dirty);
        assert_eq!(loaded.entries["Home"].title, "Home");
        assert!(load(data.path()).entries.is_empty());
    }
}
