pub mod archive;
pub mod backlinks;
mod layout;
mod names;
pub mod text;
pub mod versions;

pub(crate) use layout::rename_page;
pub use names::{
    asset_name, expand_name_template, first_free, numbered, sanitize_filename, template_title,
};
use text::display_title;
pub use text::{extract_title, generate_preview, new_page_markdown, UNTITLED};

use crate::key_store::KeyStore;
use crate::page_cache::{Cached, PageCache, Stamp};
use crate::paths::{
    abs_path, abs_path_from_id, bare_page_dir, child_id, id_from_abs_path, is_hidden_dir, leaf_of,
    modified_secs, page_moves, parent_of, sub_page_dir, unix_secs, validate_parent_id, InvalidPath,
    Move,
};
use crate::relink::{HeadingRename, Moved, Retitled};
use crate::search::{SearchIndex, SearchResult};
use layout::{create_bare_page_file, page_name_taken, remove_empty_sub_page_dir};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

fn shown_title(content: &str) -> String {
    display_title(&extract_title(content))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct PageMetadata {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub modified: i64,
    pub created: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Page {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub content: String,
    pub path: String,
    pub modified: i64,
}

impl Page {
    pub fn metadata(&self, created: i64) -> PageMetadata {
        PageMetadata {
            id: self.id.clone(),
            title: self.title.clone(),
            preview: self.preview.clone(),
            modified: self.modified,
            created,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct PageInfo {
    pub created: Option<i64>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SubPageCounts {
    pub sub_pages: usize,
    pub other_files: usize,
}

#[derive(Debug, PartialEq, Eq)]
pub enum PageError {
    NotFound,
    Unavailable,
    Invalid(String),
    Failed(String),
}

impl std::fmt::Display for PageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PageError::NotFound => {
                f.write_str("Page not found. It may have been moved or deleted.")
            }
            PageError::Unavailable => {
                f.write_str("That name belongs to a page that can't be changed here.")
            }
            PageError::Invalid(message) | PageError::Failed(message) => f.write_str(message),
        }
    }
}

impl From<std::io::Error> for PageError {
    fn from(e: std::io::Error) -> Self {
        PageError::Failed(format!(
            "Could not read or write the page's file: {e}. Check that the workspace folder still exists and that you can edit it."
        ))
    }
}

impl From<InvalidPath> for PageError {
    fn from(e: InvalidPath) -> Self {
        PageError::Invalid(e.0)
    }
}

impl From<PageError> for String {
    fn from(e: PageError) -> Self {
        e.to_string()
    }
}

pub type Forbidden<'a> = &'a dyn Fn(&str) -> bool;

pub fn nothing_forbidden(_: &str) -> bool {
    false
}

#[derive(Default)]
pub struct Renamed {
    pub moves: Vec<Move>,
    pub moved: Vec<Moved>,
    pub stale_links: Vec<String>,
}

pub struct Saved {
    pub page: Page,
    pub renamed: Renamed,
}

pub fn list(root: &Path, ignored: &[String]) -> Vec<PageMetadata> {
    list_cached(root, ignored, &mut PageCache::default())
}

pub fn list_cached(root: &Path, ignored: &[String], cache: &mut PageCache) -> Vec<PageMetadata> {
    let scan = crate::paths::scan(root, ignored);
    let times = crate::created::load(root);
    let created = |id: &str, metadata: &std::fs::Metadata| {
        times
            .get(id)
            .copied()
            .or_else(|| crate::created::birthtime(metadata))
            .unwrap_or_else(|| modified_secs(metadata))
    };
    let mut fresh = HashMap::with_capacity(scan.files.len());
    let mut listed = Vec::with_capacity(scan.files.len() + scan.bare_pages.len());
    for (id, entry) in scan.files {
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let stamp = Stamp::of(&metadata);
        let cached = match cache.entries.remove(&id) {
            Some(cached) if cached.stamp == stamp => cached,
            _ => {
                let Ok(content) = std::fs::read_to_string(entry.path()) else {
                    continue;
                };
                cache.dirty = true;
                Cached {
                    stamp,
                    title: shown_title(&content),
                    preview: generate_preview(&content),
                }
            }
        };
        listed.push(PageMetadata {
            title: cached.title.clone(),
            preview: cached.preview.clone(),
            modified: modified_secs(&metadata),
            created: created(&id, &metadata),
            id: id.clone(),
        });
        fresh.insert(id, cached);
    }
    cache.dirty |= !cache.entries.is_empty();
    cache.entries = fresh;
    for (id, entry) in scan.bare_pages {
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        listed.push(PageMetadata {
            title: leaf_of(&id).to_string(),
            modified: modified_secs(&metadata),
            created: created(&id, &metadata),
            id,
            preview: String::new(),
        });
    }
    listed
}

pub fn read(root: &Path, ignored: &[String], id: &str) -> Result<Page, PageError> {
    let file_path = abs_path_from_id(root, id)?;
    let (content, metadata) = if file_path.exists() {
        (
            std::fs::read_to_string(&file_path)?,
            std::fs::metadata(&file_path)?,
        )
    } else {
        let dir = bare_page_dir(root, id, ignored).ok_or(PageError::NotFound)?;
        (layout::bare_page_markdown(id), std::fs::metadata(&dir)?)
    };
    Ok(Page {
        id: id.to_string(),
        title: shown_title(&content),
        preview: generate_preview(&content),
        content,
        path: file_path.to_string_lossy().into_owned(),
        modified: modified_secs(&metadata),
    })
}

pub fn created(root: &Path, ignored: &[String], id: &str) -> Result<Option<i64>, PageError> {
    let metadata = std::fs::metadata(on_disk(root, ignored, id)?)?;
    let recorded = crate::created::load(root).get(id).copied();
    Ok(recorded.or_else(|| unix_secs(metadata.created())))
}

pub fn on_disk(root: &Path, ignored: &[String], id: &str) -> Result<PathBuf, PageError> {
    let file_path = abs_path_from_id(root, id)?;
    if file_path.is_file() {
        return Ok(file_path);
    }
    bare_page_dir(root, id, ignored).ok_or(PageError::NotFound)
}

fn free_id(
    root: &Path,
    ignored: &[String],
    candidate: impl Fn(usize) -> String,
    keep: Option<(&str, &[&Path])>,
    forbidden: Forbidden,
) -> Result<(String, usize), PageError> {
    let (current, own) = keep.unwrap_or(("", &[]));
    let mut hit_forbidden = false;
    let (id, n) = first_free(candidate, |id| {
        if keep.is_some() && id == current {
            return false;
        }
        if forbidden(id) {
            hit_forbidden = true;
            return true;
        }
        name_taken(root, ignored, id, own)
    });
    if hit_forbidden && (keep.is_none() || id != current) {
        return Err(PageError::Unavailable);
    }
    Ok((id, n))
}

fn name_taken(root: &Path, ignored: &[String], id: &str, own: &[&Path]) -> bool {
    is_hidden_dir(leaf_of(id), ignored) || page_name_taken(root, id, own)
}

pub fn free_page_id(
    root: &Path,
    ignored: &[String],
    base: &str,
    taken: impl Fn(&str) -> bool,
) -> String {
    first_free(
        |n| numbered(base, n),
        |id| taken(id) || name_taken(root, ignored, id, &[]),
    )
    .0
}

fn create_at(
    root: &Path,
    ignored: &[String],
    parent: Option<&str>,
    id_for: impl Fn(usize) -> String,
    content_for: impl Fn(usize) -> String,
    forbidden: Forbidden,
) -> Result<Page, PageError> {
    if let Some(hidden) = parent
        .iter()
        .flat_map(|p| p.split('/'))
        .find(|dir| is_hidden_dir(dir, ignored))
    {
        return Err(PageError::Invalid(format!(
            "The sidebar hides pages in a folder named \"{hidden}\". Rename the page first."
        )));
    }
    let (id, n) = free_id(root, ignored, id_for, None, forbidden)?;
    let content = content_for(n);
    let file_path = abs_path_from_id(root, &id)?;
    if let Some(dir) = file_path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&file_path)?;
        file.write_all(content.as_bytes())?;
    }
    if let Err(e) = crate::created::record(root, &id, crate::created::now()) {
        eprintln!("Failed to record when {id} was created: {e}");
    }
    saved_page(root, ignored, &id, content, &file_path)
}

pub fn create(
    root: &Path,
    ignored: &[String],
    parent: Option<&str>,
    title: &str,
    body: &str,
    forbidden: Forbidden,
) -> Result<Page, PageError> {
    let content = new_page_markdown(title, body);
    create_with_content(root, ignored, parent, &content, forbidden)
}

fn create_with_content(
    root: &Path,
    ignored: &[String],
    parent: Option<&str>,
    content: &str,
    forbidden: Forbidden,
) -> Result<Page, PageError> {
    let leaf = sanitize_filename(&extract_title(content));
    create_at(
        root,
        ignored,
        parent,
        |n| child_id(parent, &numbered(&leaf, n)),
        |_| content.to_string(),
        forbidden,
    )
}

pub fn create_titled(
    root: &Path,
    ignored: &[String],
    parent: Option<&str>,
    title: &str,
) -> Result<Page, PageError> {
    let heading = text::escape_markdown(title);
    create(root, ignored, parent, &heading, "", &nothing_forbidden)
}

pub fn create_from_template(
    root: &Path,
    ignored: &[String],
    parent: Option<&str>,
    template: Option<&str>,
) -> Result<Page, PageError> {
    let expanded = expand_name_template(template.unwrap_or(UNTITLED));
    let counted = expanded.contains("{counter}");
    let id_for = |n| {
        let leaf = sanitize_filename(&template_title(&expanded, n));
        child_id(parent, &if counted { leaf } else { numbered(&leaf, n) })
    };
    let content_for = |n| {
        let title = template_title(&expanded, n);
        if sanitize_filename(&title) == UNTITLED {
            String::new()
        } else {
            new_page_markdown(title.trim(), "")
        }
    };
    create_at(
        root,
        ignored,
        parent,
        id_for,
        content_for,
        &nothing_forbidden,
    )
}

pub fn duplicate(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
    id: &str,
) -> Result<Page, PageError> {
    let original = read(root, ignored, id)?;
    let content = text::copy_markdown(&original.content);
    let parent = Some(parent_of(id)).filter(|p| !p.is_empty());
    let private = crate::vault::private_pages(root).map_err(PageError::Failed)?;
    let copy = create_with_content(root, ignored, parent, &content, &nothing_forbidden)?;
    if private.has_page(id) && !private.has_page(&copy.id) {
        if let Err(e) = set_private(root, ignored, store, std::slice::from_ref(&copy.id), true) {
            std::fs::remove_file(abs_path(root, &crate::paths::page_file(&copy.id)))?;
            return Err(e);
        }
    }
    Ok(copy)
}

pub fn import_file(root: &Path, ignored: &[String], source: &Path) -> Result<Page, PageError> {
    let content = std::fs::read_to_string(source).map_err(|e| {
        PageError::Failed(format!(
            "Could not read {}: {e}. Check that the file still exists.",
            source.display()
        ))
    })?;
    create_with_content(root, ignored, None, &content, &nothing_forbidden)
}

fn rename_target(
    root: &Path,
    ignored: &[String],
    id: &str,
    content: &str,
    forbidden: Forbidden,
) -> Result<Option<String>, PageError> {
    let desired = child_id(
        Some(parent_of(id)),
        &sanitize_filename(&extract_title(content)),
    );
    if desired == id {
        return Ok(None);
    }
    let file = abs_path_from_id(root, id)?;
    let sub_pages = sub_page_dir(root, id, ignored);
    let own: Vec<&Path> = [Some(file.as_path()), sub_pages.as_deref()]
        .into_iter()
        .flatten()
        .collect();
    let (new_id, _) = free_id(
        root,
        ignored,
        |n| numbered(&desired, n),
        Some((id, &own)),
        forbidden,
    )?;
    Ok((new_id != id).then_some(new_id))
}

pub fn follows_title(
    root: &Path,
    ignored: &[String],
    id: &str,
    content: &str,
) -> Result<bool, PageError> {
    rename_target(root, ignored, id, content, &nothing_forbidden).map(|target| target.is_none())
}

pub fn save(
    root: &Path,
    ignored: &[String],
    id: &str,
    content: &str,
    forbidden: Forbidden,
) -> Result<Saved, PageError> {
    let old_path = abs_path_from_id(root, id)?;
    let target = rename_target(root, ignored, id, content, forbidden)?
        .map(|new_id| abs_path_from_id(root, &new_id).map(|path| (new_id, path)))
        .transpose()?;
    let title_before = std::fs::read_to_string(&old_path)
        .map_or_else(|_| leaf_of(id).to_string(), |content| shown_title(&content));
    let title = shown_title(content);
    let new_file = crate::paths::page_file(target.as_ref().map_or(id, |(new_id, _)| new_id));
    let retitled = (title != title_before).then(|| Retitled {
        path: &new_file,
        shown_before: [&title_before, leaf_of(id)],
        title: &title,
    });
    std::fs::write(&old_path, content)?;
    let Some((new_id, new_path)) = target else {
        let renamed = match &retitled {
            Some(_) => after_moves(root, ignored, Vec::new(), retitled.as_ref())?,
            None => Renamed::default(),
        };
        let page = saved_page(root, ignored, id, content.to_string(), &old_path)?;
        return Ok(Saved { page, renamed });
    };
    let sub_pages = sub_page_dir(root, id, ignored);
    let new_dir = abs_path(root, &new_id);
    rename_page(
        &old_path,
        &new_path,
        sub_pages.as_deref().map(|dir| (dir, new_dir.as_path())),
    )
    .map_err(|e| {
        PageError::Failed(format!(
            "Could not rename the page: {e}. Check that you can write to the workspace folder, then change the title again."
        ))
    })?;
    let renamed = after_moves(
        root,
        ignored,
        page_moves(id, &new_id, sub_pages.is_some()),
        retitled.as_ref(),
    )?;
    let content = std::fs::read_to_string(&new_path)?;
    let page = saved_page(root, ignored, &new_id, content, &new_path)?;
    Ok(Saved { page, renamed })
}

pub fn rename_headings(
    root: &Path,
    ignored: &[String],
    id: &str,
    renamed: &[HeadingRename],
    own_links: bool,
) -> Result<Vec<String>, PageError> {
    abs_path_from_id(root, id)?;
    let path = crate::paths::page_file(id);
    Ok(crate::relink::relink_headings(
        root, &path, renamed, own_links, ignored,
    ))
}

fn saved_page(
    root: &Path,
    ignored: &[String],
    id: &str,
    content: String,
    path: &Path,
) -> Result<Page, PageError> {
    let metadata = std::fs::metadata(path)?;
    crate::vault::page_saved(root, ignored, id, &content).map_err(|e| {
        PageError::Failed(format!(
            "The page was saved, but its private files could not be updated: {}. Save the page again before you commit.",
            e.trim_end_matches('.')
        ))
    })?;
    Ok(Page {
        id: id.to_string(),
        title: shown_title(&content),
        preview: generate_preview(&content),
        content,
        path: path.to_string_lossy().into_owned(),
        modified: modified_secs(&metadata),
    })
}

pub fn move_page(
    root: &Path,
    ignored: &[String],
    id: &str,
    parent_id: &str,
    forbidden: Forbidden,
) -> Result<(String, Renamed), PageError> {
    let source_path = abs_path_from_id(root, id)?;
    let sub_pages = sub_page_dir(root, id, ignored);
    if !source_path.exists() && sub_pages.is_none() {
        return Err(PageError::NotFound);
    }
    let new_id = if parent_id.is_empty() {
        leaf_of(id).to_string()
    } else {
        validate_parent_id(parent_id)?;
        child_id(Some(parent_id), leaf_of(id))
    };
    if new_id == id {
        return Ok((new_id, Renamed::default()));
    }
    if parent_id == id || parent_id.starts_with(&format!("{id}/")) {
        return Err(PageError::Invalid(
            "A page can't move into its own sub-pages. Pick a different destination.".to_string(),
        ));
    }
    if forbidden(&new_id) {
        return Err(PageError::Unavailable);
    }
    if page_name_taken(root, &new_id, &[]) {
        return Err(PageError::Invalid(
            "A page with that name is already there. Rename this page, then move it again."
                .to_string(),
        ));
    }
    let dest_path = abs_path_from_id(root, &new_id)?;
    if let Some(parent) = dest_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    create_bare_page_file(root, id, ignored)?;
    let sub_pages_dest = abs_path(root, &new_id);
    rename_page(
        &source_path,
        &dest_path,
        sub_pages
            .as_deref()
            .map(|dir| (dir, sub_pages_dest.as_path())),
    )?;
    remove_empty_sub_page_dir(root, parent_of(id));
    let renamed = after_moves(
        root,
        ignored,
        page_moves(id, &new_id, sub_pages.is_some()),
        None,
    )?;
    Ok((new_id, renamed))
}

fn after_moves(
    root: &Path,
    ignored: &[String],
    moves: Vec<Move>,
    retitled: Option<&Retitled>,
) -> Result<Renamed, PageError> {
    let (moved, stale_links) = crate::relink::relink_pages(root, &moves, retitled, ignored);
    crate::vault::follow_moves(root, ignored, &moves).map_err(|e| {
        PageError::Failed(format!(
            "The page moved, but its private-page marks could not follow it: {}. If this page or its sub-pages were private, mark them private again before you commit.",
            e.trim_end_matches('.')
        ))
    })?;
    if let Err(e) = crate::settings::follow_moves(root, &moves) {
        eprintln!("Failed to update pinned pages and the sidebar order after a move: {e}");
    }
    if let Err(e) = crate::created::follow_moves(root, &moves) {
        eprintln!("Failed to move when pages were created after a move: {e}");
    }
    archive::follow_moves(root, &moves);
    Ok(Renamed {
        moves,
        moved,
        stale_links,
    })
}

pub struct Deleted {
    pub archive_key: Option<String>,
    pub ids: Vec<String>,
}

pub fn delete(root: &Path, ignored: &[String], id: &str) -> Result<Deleted, PageError> {
    crate::vault::hold_assets(root, ignored).map_err(PageError::Failed)?;
    let archive::Taken { mut entry, ids } = archive::take(root, ignored, id)?;
    remove_empty_sub_page_dir(root, parent_of(id));
    crate::vault::prune_marks(root, ignored).map_err(|e| {
        PageError::Failed(format!(
            "The page was deleted, but its private-page marks could not be removed: {e}"
        ))
    })?;
    let settings = crate::settings::forget_deleted(root, id).unwrap_or_else(|e| {
        eprintln!("Failed to unpin deleted pages and drop their sidebar order: {e}");
        Default::default()
    });
    let created = crate::created::forget_deleted(root, id).unwrap_or_else(|e| {
        eprintln!("Failed to forget when deleted pages were created: {e}");
        Default::default()
    });
    if let Some(entry) = &mut entry {
        entry.record.settings = settings;
        entry.record.created = created;
        if let Err(e) = entry.save() {
            eprintln!("Failed to keep the pins and created times of a deleted page: {e}");
        }
    }
    Ok(Deleted {
        archive_key: entry.map(|entry| entry.key()),
        ids,
    })
}

pub fn set_private(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
    ids: &[String],
    private: bool,
) -> Result<(), PageError> {
    if private {
        for id in ids {
            create_bare_page_file(root, id, ignored)?;
        }
    }
    crate::vault::set_private(root, ignored, store, ids, private).map_err(PageError::Failed)?;
    crate::settings::resplit_private(root).map_err(PageError::Failed)
}

pub fn sub_page_counts(
    root: &Path,
    ignored: &[String],
    id: &str,
) -> Result<SubPageCounts, PageError> {
    abs_path_from_id(root, id)?;
    let mut counts = SubPageCounts::default();
    let Some(dir) = sub_page_dir(root, id, ignored) else {
        return Ok(counts);
    };
    for entry in walkdir::WalkDir::new(dir).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        if id_from_abs_path(root, entry.path(), ignored).is_some() {
            counts.sub_pages += 1;
        } else {
            counts.other_files += 1;
        }
    }
    Ok(counts)
}

pub fn search(
    root: &Path,
    ignored: &[String],
    index: Option<&SearchIndex>,
    query: &str,
    limit: usize,
) -> Vec<SearchResult> {
    let query = query.trim();
    if query.is_empty() {
        return Vec::new();
    }
    match index.map(|index| index.search(query, limit)) {
        Some(Ok(results)) if !results.is_empty() => {
            return results
                .into_iter()
                .map(|r| SearchResult {
                    title: display_title(&r.title),
                    ..r
                })
                .collect()
        }
        Some(Ok(_)) | None => {}
        Some(Err(e)) => eprintln!("Search index failed, searching the files instead: {e}"),
    }
    substring_search(root, ignored, query, limit)
}

fn substring_search(
    root: &Path,
    ignored: &[String],
    query: &str,
    limit: usize,
) -> Vec<SearchResult> {
    let query = query.to_lowercase();
    let mut results: Vec<SearchResult> = Vec::new();
    for (id, entry) in crate::paths::page_files(root, ignored) {
        let Ok(content) = std::fs::read_to_string(entry.path()) else {
            continue;
        };
        let title = shown_title(&content);
        let mut score = 0.0f32;
        if title.to_lowercase().contains(&query) {
            score += 50.0;
        }
        let mut preview = None;
        if let Some(line) = content.lines().find(|l| l.to_lowercase().contains(&query)) {
            preview = Some(line.trim().to_string());
            score += if score == 0.0 { 10.0 } else { 5.0 };
        }
        if score > 0.0 {
            results.push(SearchResult {
                id,
                preview: preview.unwrap_or_else(|| generate_preview(&content)),
                title,
                modified: entry.metadata().map(|m| modified_secs(&m)).unwrap_or(0),
                score,
            });
        }
    }
    results.sort_by(|a, b| b.score.total_cmp(&a.score));
    results.truncate(limit);
    results
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestWorkspace;

    #[test]
    fn listed_and_read_titles_drop_markdown_but_the_file_name_follows_the_heading() {
        let workspace = TestWorkspace::new();
        workspace.write("--Bold-- plan.md", "# **Bold** plan\n");
        let root = workspace.root();
        assert_eq!(list(root, &[])[0].title, "Bold plan");
        assert_eq!(read(root, &[], "--Bold-- plan").unwrap().title, "Bold plan");
        assert!(follows_title(root, &[], "--Bold-- plan", "# **Bold** plan\n").unwrap());
    }
}
