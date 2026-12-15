use super::shown_title;
use crate::created::{self, Times};
use crate::git::libgit::{err, open};
use crate::key_store::KeyStore;
use crate::paths::{leaf_of, page_file, page_files, page_id};
use crate::relink::rewrite_links;
use crate::vault::{self, Key};
use git2::{Delta, Oid, Repository, Sort, Tree};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;

const SAME_PAGE: f64 = 0.5;

#[derive(Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct PageVersion {
    pub commit: String,
    pub file: String,
    pub title: String,
    pub committed: i64,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct PageVersions {
    pub current_committed: bool,
    pub versions: Vec<PageVersion>,
}

#[derive(Clone)]
struct Found {
    file: String,
    blob: Oid,
    path: String,
    text: String,
}

struct History<'a> {
    root: &'a Path,
    shown_at: String,
    repo: Repository,
    key: Option<Key>,
}

impl<'a> History<'a> {
    fn open(root: &'a Path, store: &dyn KeyStore, id: &str) -> Result<Self, String> {
        Ok(History {
            root,
            shown_at: page_file(id),
            repo: open(root)?,
            key: vault::key_for(root, store)?,
        })
    }

    fn find(&self, tree: &Tree, file: &str) -> Option<Found> {
        let encrypted = vault::file_blob_id(file);
        if encrypted.is_none() {
            page_id(file)?;
        }
        let blob = tree.get_path(Path::new(file)).ok()?.id();
        let stored = self.repo.find_blob(blob).ok()?;
        let (path, content) = match encrypted {
            Some(id) => vault::open_file_blob(self.key.as_ref()?, &id, stored.content()).ok()?,
            None => (file.to_string(), stored.content().to_vec()),
        };
        page_id(&path)?;
        let markdown = String::from_utf8_lossy(&content);
        Some(Found {
            file: file.to_string(),
            blob,
            text: rewrite_links(self.root, &markdown, &path, &self.shown_at, &[]),
            path,
        })
    }

    fn created_in(&self, tree: &Tree) -> Times {
        tree.get_path(Path::new(created::TRACKED))
            .and_then(|entry| self.repo.find_blob(entry.id()))
            .map(|blob| created::parse(&String::from_utf8_lossy(blob.content())))
            .unwrap_or_default()
    }

    fn removed(&self, before: &Tree, after: &Tree) -> Vec<Found> {
        let Ok(diff) = self.repo.diff_tree_to_tree(Some(before), Some(after), None) else {
            return Vec::new();
        };
        diff.deltas()
            .filter(|delta| delta.status() == Delta::Deleted)
            .filter_map(|delta| self.find(before, delta.old_file().path()?.to_str()?))
            .collect()
    }

    fn in_parent(&self, page: &Found, tree: &Tree, parent: &Tree) -> Option<Found> {
        let unchanged = parent
            .get_path(Path::new(&page.file))
            .is_ok_and(|entry| entry.id() == page.blob);
        if unchanged {
            return Some(page.clone());
        }
        self.find(parent, &page.file).or_else(|| {
            let created = created_at(&self.created_in(tree), &page.path);
            let removed = self.removed(parent, tree);
            earlier_self(page, created, removed, &self.created_in(parent))
        })
    }

    fn uncommitted_in_head(
        &self,
        page: &Found,
        head: &Tree,
        ignored: &[String],
    ) -> Result<Option<Found>, String> {
        let encrypted = vault::encrypted_files(self.root)?;
        let at_same_path = encrypted
            .get(&page.path)
            .and_then(|file| self.find(head, file))
            .or_else(|| self.find(head, &page.path));
        if at_same_path.is_some() {
            return Ok(at_same_path);
        }
        let on_disk: BTreeSet<String> = page_files(self.root, ignored)
            .map(|(id, _)| page_file(&id))
            .collect();
        let gone = self
            .page_files_in(head)
            .into_iter()
            .chain(encrypted)
            .filter(|(path, _)| !on_disk.contains(path))
            .filter_map(|(_, file)| self.find(head, &file))
            .collect();
        let created = created_at(&created::load(self.root), &page.path);
        Ok(earlier_self(page, created, gone, &self.created_in(head)))
    }

    fn page_files_in(&self, tree: &Tree) -> BTreeMap<String, String> {
        let mut files = BTreeMap::new();
        let _ = tree.walk(git2::TreeWalkMode::PreOrder, |dir, entry| {
            if let Ok(name) = entry.name() {
                let path = format!("{dir}{name}");
                if page_id(&path).is_some() {
                    files.insert(path.clone(), path);
                }
            }
            git2::TreeWalkResult::Ok
        });
        files
    }
}

fn created_at(times: &Times, path: &str) -> Option<i64> {
    times.get(page_id(path)?).copied()
}

fn words(markdown: &str) -> HashMap<&str, usize> {
    let mut words = HashMap::new();
    for word in markdown
        .lines()
        .filter(|line| !line.starts_with("# "))
        .flat_map(|line| line.split(|c: char| !c.is_alphanumeric()))
        .filter(|word| !word.is_empty())
    {
        *words.entry(word).or_default() += word.len();
    }
    words
}

fn similarity(a: &HashMap<&str, usize>, b: &HashMap<&str, usize>) -> f64 {
    let shared: usize = a
        .iter()
        .filter_map(|(word, n)| Some(*n.min(b.get(word)?)))
        .sum();
    let total: usize = a.values().chain(b.values()).sum();
    if total == 0 {
        return 0.0;
    }
    2.0 * shared as f64 / total as f64
}

fn earlier_self(
    page: &Found,
    created: Option<i64>,
    gone: Vec<Found>,
    times: &Times,
) -> Option<Found> {
    let path = page.path.to_lowercase();
    if let Some(same_path) = gone.iter().find(|old| old.path.to_lowercase() == path) {
        return Some(same_path.clone());
    }
    let mut same_time = gone
        .iter()
        .filter(|old| created.is_some() && created_at(times, &old.path) == created);
    if let (Some(only), None) = (same_time.next(), same_time.next()) {
        return Some(only.clone());
    }
    let now = words(&page.text);
    gone.iter()
        .map(|old| {
            let same_name = leaf_of(&old.path) == leaf_of(&page.path);
            (similarity(&now, &words(&old.text)), same_name, old)
        })
        .filter(|(alike, ..)| *alike >= SAME_PAGE)
        .max_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)))
        .map(|(.., old)| old.clone())
}

pub fn list(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
    id: &str,
) -> Result<PageVersions, String> {
    let current = super::read(root, ignored, id)?.content;
    let history = History::open(root, store, id)?;
    let mut listed = PageVersions::default();
    let Ok(head) = history.repo.head().and_then(|head| head.peel_to_commit()) else {
        return Ok(listed);
    };
    let on_disk = Found {
        file: String::new(),
        blob: Oid::ZERO_SHA1,
        path: page_file(id),
        text: current,
    };
    let head_tree = head.tree().map_err(err)?;
    let mut pages: HashMap<Oid, Found> = history
        .uncommitted_in_head(&on_disk, &head_tree, ignored)?
        .map(|page| (head.id(), page))
        .into_iter()
        .collect();
    let mut walk = history.repo.revwalk().map_err(err)?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)
        .map_err(err)?;
    walk.push(head.id()).map_err(err)?;
    for oid in walk {
        if pages.is_empty() {
            break;
        }
        let oid = oid.map_err(err)?;
        let Some(page) = pages.remove(&oid) else {
            continue;
        };
        let commit = history.repo.find_commit(oid).map_err(err)?;
        let tree = commit.tree().map_err(err)?;
        let mut changed = true;
        for parent in commit.parents() {
            let parent_tree = parent.tree().map_err(err)?;
            let Some(earlier) = history.in_parent(&page, &tree, &parent_tree) else {
                continue;
            };
            changed &= earlier.text != page.text;
            pages.entry(parent.id()).or_insert(earlier);
        }
        if page.text == on_disk.text {
            listed.current_committed = true;
        } else if changed {
            listed.versions.push(PageVersion {
                commit: oid.to_string(),
                title: shown_title(&page.text),
                file: page.file,
                committed: commit.time().seconds(),
            });
        }
    }
    Ok(listed)
}

pub fn read(
    root: &Path,
    store: &dyn KeyStore,
    id: &str,
    commit: &str,
    file: &str,
) -> Result<String, String> {
    let history = History::open(root, store, id)?;
    let tree = Oid::from_str(commit)
        .and_then(|oid| history.repo.find_commit(oid))
        .and_then(|commit| commit.tree())
        .map_err(err)?;
    history
        .find(&tree, file)
        .map(|page| page.text)
        .ok_or_else(|| {
            "This version could not be read. Close the page history and open it again.".to_string()
        })
}
