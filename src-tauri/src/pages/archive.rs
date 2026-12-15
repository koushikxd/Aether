use super::layout::rename_page;
use super::{free_page_id, on_disk, shown_title, PageError};
use crate::paths::{
    abs_path, abs_path_from_id, after_moves, child_id, has_exact_name, leaf_of, modified_secs,
    moved_id, page_file, page_files_under, page_moves, parent_of, sub_page_dir, Move, APP_DIR,
    GIT_DIR,
};
use crate::relink::{rewrite_links, Moved};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const RECORD: &str = "entry.json";
const PAGE: &str = "page.md";
const SUB_PAGES: &str = "pages";
const DAY_SECS: i64 = 86_400;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Record {
    id: String,
    restore_as: String,
    title: String,
    sub_pages: usize,
    archived: i64,
    private_roots: Vec<String>,
    pub(super) settings: crate::settings::Forgotten,
    pub(super) created: crate::created::Times,
}

pub(super) struct Entry {
    dir: PathBuf,
    pub(super) record: Record,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ArchivedPage {
    pub key: String,
    pub id: String,
    pub title: String,
    pub sub_pages: usize,
    pub archived: i64,
}

pub struct Restored {
    pub id: String,
    pub pages: Vec<Moved>,
}

fn in_git(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-archive")
}

fn without_git(root: &Path) -> PathBuf {
    root.join(APP_DIR).join("archive")
}

fn create_dir(root: &Path) -> std::io::Result<PathBuf> {
    let archive = if root.join(GIT_DIR).is_dir() {
        in_git(root)
    } else {
        let archive = without_git(root);
        std::fs::create_dir_all(&archive)?;
        std::fs::write(archive.join(".gitignore"), "*\n")?;
        archive
    };
    let dir = archive.join(crate::vault::new_id());
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn entry_dirs(root: &Path) -> impl Iterator<Item = PathBuf> {
    [in_git(root), without_git(root)]
        .into_iter()
        .filter_map(|archive| std::fs::read_dir(archive).ok())
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
}

fn key_of(dir: &Path) -> String {
    dir.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn move_content(
    page: (&Path, &Path),
    sub_pages: Option<(&Path, &Path)>,
    has_page: bool,
) -> std::io::Result<()> {
    if has_page {
        rename_page(page.0, page.1, sub_pages)
    } else {
        sub_pages.map_or(Ok(()), |(from, to)| std::fs::rename(from, to))
    }
}

impl Entry {
    fn open(dir: PathBuf) -> Option<Self> {
        let text = std::fs::read(dir.join(RECORD)).ok()?;
        let record = serde_json::from_slice(&text).ok()?;
        Some(Entry { dir, record })
    }

    pub(super) fn save(&self) -> std::io::Result<()> {
        let temp = self.dir.join("entry.json.tmp");
        std::fs::write(&temp, serde_json::to_vec(&self.record)?)?;
        std::fs::rename(temp, self.dir.join(RECORD))
    }

    pub(super) fn key(&self) -> String {
        key_of(&self.dir)
    }

    fn page(&self) -> PathBuf {
        self.dir.join(PAGE)
    }

    fn sub_pages(&self) -> PathBuf {
        self.dir.join(SUB_PAGES)
    }

    fn holds_content(&self) -> bool {
        self.page().exists() || self.sub_pages().exists()
    }

    fn put_at(&self, root: &Path, id: &str) -> Result<(), PageError> {
        let file = abs_path_from_id(root, id)?;
        if let Some(parent) = file.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let (folder, archived) = (abs_path(root, id), self.sub_pages());
        let sub_pages = archived
            .exists()
            .then_some((archived.as_path(), folder.as_path()));
        Ok(move_content(
            (&self.page(), &file),
            sub_pages,
            self.page().exists(),
        )?)
    }

    fn take_from(&self, root: &Path, ignored: &[String], id: &str) -> Result<(), PageError> {
        let file = abs_path_from_id(root, id)?;
        let (folder, archived) = (sub_page_dir(root, id, ignored), self.sub_pages());
        let sub_pages = folder.as_deref().map(|dir| (dir, archived.as_path()));
        Ok(move_content(
            (&file, &self.page()),
            sub_pages,
            has_exact_name(&file),
        )?)
    }
}

pub(super) struct Taken {
    pub entry: Option<Entry>,
    pub ids: Vec<String>,
}

pub(super) fn take(root: &Path, ignored: &[String], id: &str) -> Result<Taken, PageError> {
    let file = abs_path_from_id(root, id)?;
    let folder = sub_page_dir(root, id, ignored);
    let has_page = has_exact_name(&file);
    let mut ids = vec![id.to_string()];
    if !has_page && folder.is_none() {
        return Ok(Taken { entry: None, ids });
    }
    if let Some(folder) = &folder {
        ids.extend(page_files_under(root, folder, ignored).map(|(id, _)| id));
    }
    let title = std::fs::read_to_string(&file)
        .map_or_else(|_| leaf_of(id).to_string(), |content| shown_title(&content));
    let private = crate::vault::private_pages(root).map_err(PageError::Failed)?;
    let entry = Entry {
        dir: create_dir(root)?,
        record: Record {
            id: id.to_string(),
            restore_as: id.to_string(),
            title,
            sub_pages: ids.len() - 1,
            archived: crate::created::now(),
            private_roots: private.roots_within(id),
            settings: Default::default(),
            created: Default::default(),
        },
    };
    let taken = entry
        .save()
        .map_err(PageError::from)
        .and_then(|()| entry.take_from(root, ignored, id));
    if let Err(e) = taken {
        if !entry.holds_content() {
            let _ = std::fs::remove_dir_all(&entry.dir);
        }
        return Err(e);
    }
    Ok(Taken {
        entry: Some(entry),
        ids,
    })
}

fn entries(root: &Path) -> impl Iterator<Item = Entry> {
    entry_dirs(root)
        .filter_map(Entry::open)
        .filter(Entry::holds_content)
}

pub fn list(root: &Path) -> Vec<ArchivedPage> {
    let mut pages: Vec<ArchivedPage> = entries(root)
        .map(|entry| ArchivedPage {
            key: entry.key(),
            id: entry.record.restore_as,
            title: entry.record.title,
            sub_pages: entry.record.sub_pages,
            archived: entry.record.archived,
        })
        .collect();
    pages.sort_by(|a, b| {
        b.archived
            .cmp(&a.archived)
            .then_with(|| a.title.cmp(&b.title))
    });
    pages
}

pub fn remove(root: &Path, keys: &[String]) -> Result<(), PageError> {
    for dir in entry_dirs(root).filter(|dir| keys.contains(&key_of(dir))) {
        std::fs::remove_dir_all(dir)?;
    }
    Ok(())
}

pub fn clean(root: &Path, days: u32) -> Result<(), PageError> {
    let before = crate::created::now() - i64::from(days) * DAY_SECS;
    for dir in entry_dirs(root) {
        let archived = match Entry::open(dir.clone()) {
            Some(entry) => entry.record.archived,
            None => modified_secs(&std::fs::metadata(&dir)?),
        };
        if archived <= before {
            std::fs::remove_dir_all(dir)?;
        }
    }
    Ok(())
}

pub fn follow_moves(root: &Path, moves: &[Move]) {
    for mut entry in entries(root) {
        let restore_as = &entry.record.restore_as;
        let parent = parent_of(restore_as);
        if parent.is_empty() {
            continue;
        }
        let followed = child_id(Some(&moved_id(parent, moves)), leaf_of(restore_as));
        if followed == *restore_as {
            continue;
        }
        entry.record.restore_as = followed;
        if let Err(e) = entry.save() {
            eprintln!("Failed to follow a moved page in the archive: {e}");
        }
    }
}

fn nearest_parent<'a>(root: &Path, ignored: &[String], id: &'a str) -> &'a str {
    let mut parent = parent_of(id);
    while !parent.is_empty() && on_disk(root, ignored, parent).is_err() {
        parent = parent_of(parent);
    }
    parent
}

pub fn restore(root: &Path, ignored: &[String], key: &str) -> Result<Restored, PageError> {
    let entry = entries(root)
        .find(|entry| entry.key() == key)
        .ok_or_else(|| PageError::Failed("This page is no longer in the archive.".to_string()))?;
    let record = &entry.record;
    let parent = nearest_parent(root, ignored, &record.restore_as);
    let wanted = child_id(Some(parent), leaf_of(&record.restore_as));
    let id = free_page_id(root, ignored, &wanted, |_| false);
    let moves = page_moves(&record.id, &id, true);
    let private: Vec<String> = record
        .private_roots
        .iter()
        .map(|page| moved_id(page, &moves))
        .collect();
    let mark = || {
        crate::vault::mark_private(root, ignored, &private).map_err(|e| {
            PageError::Failed(format!(
                "The page could not be brought back as a private page: {e}"
            ))
        })
    };
    let unmark = |e: PageError| {
        let _ = crate::vault::prune_marks(root, ignored);
        e
    };
    mark()?;
    entry.put_at(root, &id).map_err(unmark)?;
    if let Err(e) = mark() {
        entry.take_from(root, ignored, &id)?;
        return Err(unmark(e));
    }
    if let Err(e) = crate::settings::remember(root, &record.settings, &moves) {
        eprintln!("Failed to bring back the pins and sidebar order of a deleted page: {e}");
    }
    if let Err(e) = crate::created::remember(root, &record.created, &moves) {
        eprintln!("Failed to bring back when a deleted page was created: {e}");
    }
    if let Err(e) = std::fs::remove_dir_all(&entry.dir) {
        eprintln!("Failed to remove the archive entry of a restored page: {e}");
    }
    Ok(Restored {
        pages: relinked(root, ignored, record, &id),
        id,
    })
}

fn relinked(root: &Path, ignored: &[String], record: &Record, id: &str) -> Vec<Moved> {
    let back = page_moves(id, &record.id, true);
    let parents = page_moves(parent_of(&record.id), parent_of(&record.restore_as), true);
    let moves = [page_moves(&record.id, id, true), parents].concat();
    let under = sub_page_dir(root, id, ignored)
        .into_iter()
        .flat_map(|dir| page_files_under(root, &dir, ignored).collect::<Vec<_>>())
        .map(|(id, _)| id);
    std::iter::once(id.to_string())
        .chain(under)
        .filter_map(|id| {
            let path = page_file(&id);
            let file = abs_path(root, &path);
            let mut markdown = std::fs::read_to_string(&file).ok()?;
            let rewritten =
                rewrite_links(root, &markdown, &after_moves(&path, &back), &path, &moves);
            if rewritten != markdown {
                match std::fs::write(&file, &rewritten) {
                    Ok(()) => markdown = rewritten,
                    Err(e) => eprintln!("Failed to update the links of a restored page: {e}"),
                }
            }
            Some(Moved {
                markdown,
                old_path: path.clone(),
                new_path: path,
            })
        })
        .collect()
}
