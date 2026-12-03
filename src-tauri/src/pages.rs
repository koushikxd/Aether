//! The page core, free of Tauri types, so the app's commands and the `aether`
//! CLI share one implementation. Every function takes the workspace `root`
//! and the user's ignored folder names, and does every follow-up a change
//! needs: links, private-page marks, and pins follow a rename or move, and a
//! delete drops the marks and pins of what it removed.
//!
//! A follow-up runs after the files changed, so its failure cannot undo the
//! change. A private-page follow-up that fails is still an error, since
//! plaintext could reach git; a pin that fails to follow is only logged.

mod layout;
mod names;
pub mod text;

pub(crate) use layout::rename_page;
pub use names::{
    asset_name, expand_name_template, first_free, numbered, sanitize_filename, template_title,
};
use text::display_title;
pub use text::{extract_title, generate_preview, new_page_markdown, UNTITLED};

use crate::paths::{
    abs_path, abs_path_from_id, bare_page_dir, child_id, has_exact_name, id_from_abs_path,
    is_hidden_dir, leaf_of, modified_secs, page_files_under, page_moves, parent_of, sub_page_dir,
    unix_secs, validate_parent_id, InvalidPath, Move,
};
use crate::relink::Moved;
use crate::search::{SearchIndex, SearchResult};
use layout::{create_bare_page_file, page_name_taken, remove_empty_sub_page_dir};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// The title the app shows for a page with markdown `content`. The CLI shows
/// it too; `extract_title` gives the text the file name follows.
fn shown_title(content: &str) -> String {
    display_title(&extract_title(content))
}

/// A page in a list: what the sidebar and search show.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageMetadata {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub modified: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Page {
    pub id: String,
    pub title: String,
    pub content: String,
    pub path: String,
    pub modified: i64,
}

impl Page {
    pub fn metadata(&self) -> PageMetadata {
        PageMetadata {
            id: self.id.clone(),
            title: self.title.clone(),
            preview: generate_preview(&self.content),
            modified: self.modified,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageInfo {
    /// File birth time in Unix seconds, `None` when the platform does not record it.
    pub created: Option<i64>,
}

/// What deleting a page takes along: the pages and the other files in its
/// sub-page folder.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubPageCounts {
    pub sub_pages: usize,
    pub other_files: usize,
}

/// Why a page operation failed. The app shows the sentence; the CLI maps the
/// kind to its exit codes.
#[derive(Debug, PartialEq, Eq)]
pub enum PageError {
    NotFound,
    /// The name is one the caller passed as forbidden.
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

/// Names a new or renamed page may not take, nor pass over on its way to a
/// free name: a caller that hides some pages (the CLI hides private ones)
/// would otherwise give their names away.
pub type Forbidden<'a> = &'a dyn Fn(&str) -> bool;

/// For callers that see every page.
pub fn nothing_forbidden(_: &str) -> bool {
    false
}

/// What a rename or move did: the moves made on disk, and the pages that
/// moved with their markdown now. Empty when nothing moved.
#[derive(Default)]
pub struct Renamed {
    pub moves: Vec<Move>,
    pub moved: Vec<Moved>,
}

pub struct Saved {
    pub page: Page,
    pub renamed: Renamed,
}

/// Every page: `.md` files, and bare pages (folders with no matching `.md`), in
/// the order the walk finds them.
pub fn list(root: &Path, ignored: &[String]) -> Vec<PageMetadata> {
    let scan = crate::paths::scan(root, ignored);
    let files = scan.files.into_iter().filter_map(|(id, entry)| {
        let content = std::fs::read_to_string(entry.path()).ok()?;
        Some(PageMetadata {
            id,
            title: shown_title(&content),
            preview: generate_preview(&content),
            modified: entry.metadata().map(|m| modified_secs(&m)).unwrap_or(0),
        })
    });
    let bare = scan.bare_pages.into_iter().map(|(id, entry)| PageMetadata {
        title: leaf_of(&id).to_string(),
        modified: entry.metadata().map(|m| modified_secs(&m)).unwrap_or(0),
        id,
        preview: String::new(),
    });
    files.chain(bare).collect()
}

/// Page `id`. A bare page reads as its title, without writing a file.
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
        content,
        path: file_path.to_string_lossy().into_owned(),
        modified: modified_secs(&metadata),
    })
}

pub fn created(root: &Path, ignored: &[String], id: &str) -> Result<Option<i64>, PageError> {
    let metadata = std::fs::metadata(on_disk(root, ignored, id)?)?;
    Ok(unix_secs(metadata.created()))
}

/// Where page `id` is on disk: its file, or the folder of a bare page.
pub fn on_disk(root: &Path, ignored: &[String], id: &str) -> Result<PathBuf, PageError> {
    let file_path = abs_path_from_id(root, id)?;
    if file_path.is_file() {
        return Ok(file_path);
    }
    bare_page_dir(root, id, ignored).ok_or(PageError::NotFound)
}

/// The first of `candidate(0)`, `candidate(1)`, ... that is free: no page or
/// folder holds it (other than `own`, the renamed page's file and folder),
/// and it is not named like a folder that holds no pages, where its sub-pages
/// would not show. `keep` is a page's current id, which stays free for it.
/// A forbidden name on the way fails unless the page keeps its id.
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

/// Whether a new page may not take `id`: a page or folder holds it (other
/// than `own`), or a page there would hide its sub-pages in a folder the
/// walk skips.
fn name_taken(root: &Path, ignored: &[String], id: &str, own: &[&Path]) -> bool {
    is_hidden_dir(leaf_of(id), ignored) || page_name_taken(root, id, own)
}

/// The first free id of `base`, `base-1`, ... for a new page, also passing
/// over the ids `taken` holds.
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
    // A sub-page of a page named like a skipped folder would not show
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
    // `create_new`, so a page written since the check above is never overwritten.
    {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&file_path)?;
        file.write_all(content.as_bytes())?;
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

/// Writes a new page named by name template `template` (the "Default page
/// name" setting; "Untitled" when unset) in sub-page folder `parent`. Its
/// heading is the name, so that its first save keeps the file name.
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
        // The editor shows "Untitled" over an empty page, so that title needs no text.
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

/// Writes a copy of page `id` next to it, with ` (Copy)` after a heading
/// title, named after its title. Its sub-pages stay with the original. The
/// copy of a private page is private.
pub fn duplicate(
    root: &Path,
    ignored: &[String],
    store: &dyn crate::vault::KeyStore,
    id: &str,
) -> Result<Page, PageError> {
    let original = read(root, ignored, id)?;
    let content = text::copy_markdown(&original.content);
    let parent = Some(parent_of(id)).filter(|p| !p.is_empty());
    let private = crate::vault::private_pages(root).map_err(PageError::Failed)?;
    let copy = create_with_content(root, ignored, parent, &content, &nothing_forbidden)?;
    // A copy inside a private page is private already; a copy of a marked page needs its own mark.
    if private.has_page(id) && !private.has_page(&copy.id) {
        if let Err(e) = set_private(root, ignored, store, std::slice::from_ref(&copy.id), true) {
            // Unmarked, the copy's plaintext would go into the next commit.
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

/// Where page `id` goes when saved with `content`: None when its name
/// already follows the title, else the new id.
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

/// Whether page `id`'s file name follows the title in `content`, so that
/// saving it renames nothing.
pub fn follows_title(
    root: &Path,
    ignored: &[String],
    id: &str,
    content: &str,
) -> Result<bool, PageError> {
    rename_target(root, ignored, id, content, &nothing_forbidden).map(|target| target.is_none())
}

/// Saves `content` to page `id`, or to a new page at the top level when None.
/// The file name follows the first heading: a changed title renames the
/// page and its sub-page folder.
pub fn save(
    root: &Path,
    ignored: &[String],
    id: Option<&str>,
    content: &str,
    forbidden: Forbidden,
) -> Result<Saved, PageError> {
    let Some(id) = id else {
        let page = create_with_content(root, ignored, None, content, forbidden)?;
        return Ok(Saved {
            page,
            renamed: Renamed::default(),
        });
    };
    let old_path = abs_path_from_id(root, id)?;
    let target = rename_target(root, ignored, id, content, forbidden)?
        .map(|new_id| abs_path_from_id(root, &new_id).map(|path| (new_id, path)))
        .transpose()?;
    // A rename saves in place first, so a failed rename loses no edits
    std::fs::write(&old_path, content)?;
    let Some((new_id, new_path)) = target else {
        let page = saved_page(root, ignored, id, content.to_string(), &old_path)?;
        return Ok(Saved {
            page,
            renamed: Renamed::default(),
        });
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
    let renamed = after_moves(root, ignored, page_moves(id, &new_id, sub_pages.is_some()))?;
    // A rename can rewrite links in this page too (links to itself)
    let content = std::fs::read_to_string(&new_path)?;
    let page = saved_page(root, ignored, &new_id, content, &new_path)?;
    Ok(Saved { page, renamed })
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
        content,
        path: path.to_string_lossy().into_owned(),
        modified: modified_secs(&metadata),
    })
}

/// Moves page `id` and its sub-pages into parent page `parent_id`
/// (`""` for the top level). Returns the new id and what moved.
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
    let renamed = after_moves(root, ignored, page_moves(id, &new_id, sub_pages.is_some()))?;
    Ok((new_id, renamed))
}

fn after_moves(root: &Path, ignored: &[String], moves: Vec<Move>) -> Result<Renamed, PageError> {
    let moved = crate::relink::relink_pages(root, &moves, ignored);
    // After the relink, so private assets are found through the rewritten links.
    crate::vault::follow_moves(root, ignored, &moves).map_err(|e| {
        PageError::Failed(format!(
            "The page moved, but its private-page marks could not follow it: {}. If this page or its sub-pages were private, mark them private again before you commit.",
            e.trim_end_matches('.')
        ))
    })?;
    if let Err(e) = crate::settings::follow_moves(root, &moves) {
        eprintln!("Failed to update pinned pages and the sidebar order after a move: {e}");
    }
    Ok(Renamed { moves, moved })
}

/// Deletes page `id` with its sub-pages (a bare page is its folder), and
/// drops their private-page marks and pins. Returns the ids of the pages it
/// removed: `id`, and its sub-pages with files.
pub fn delete(root: &Path, ignored: &[String], id: &str) -> Result<Vec<String>, PageError> {
    let file_path = abs_path_from_id(root, id)?;
    let mut deleted = vec![id.to_string()];
    if has_exact_name(&file_path) {
        std::fs::remove_file(&file_path)?;
    }
    if let Some(sub_pages) = sub_page_dir(root, id, ignored) {
        deleted.extend(page_files_under(root, &sub_pages, ignored).map(|(id, _)| id));
        std::fs::remove_dir_all(&sub_pages)?;
    }
    remove_empty_sub_page_dir(root, parent_of(id));
    crate::vault::prune_marks(root, ignored).map_err(|e| {
        PageError::Failed(format!(
            "The page was deleted, but its private-page marks could not be removed: {e}"
        ))
    })?;
    if let Err(e) = crate::settings::forget_deleted(root, id) {
        eprintln!("Failed to unpin deleted pages and drop their sidebar order: {e}");
    }
    Ok(deleted)
}

/// Marks or unmarks pages private. A bare page gets its file first, so
/// the exclude block lists it, and the pins and sidebar ranks split anew
/// between the settings file and this device's files.
pub fn set_private(
    root: &Path,
    ignored: &[String],
    store: &dyn crate::vault::KeyStore,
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
    // Every file, ignored folders too: the delete removes the whole folder.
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

/// The pages matching `query`, best first: from the search index when it
/// finds any, else from a substring search over every page, which also
/// finds parts of words inside a word.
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
    for page in list(root, ignored) {
        let mut score = 0.0f32;
        if page.title.to_lowercase().contains(&query) {
            score += 50.0;
        }
        let mut preview = page.preview;
        let content = abs_path_from_id(root, &page.id)
            .ok()
            .and_then(|path| std::fs::read_to_string(path).ok());
        if let Some(content) = content {
            // The query is one line of input, so a content match lies on one line
            if let Some(line) = content.lines().find(|l| l.to_lowercase().contains(&query)) {
                preview = line.trim().to_string();
                score += if score == 0.0 { 10.0 } else { 5.0 };
            }
        }
        if score > 0.0 {
            results.push(SearchResult {
                id: page.id,
                title: page.title,
                preview,
                modified: page.modified,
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
