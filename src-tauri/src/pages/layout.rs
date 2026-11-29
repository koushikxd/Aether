//! Page layout changes on disk: bare page files, free names, renames that
//! keep a page with its sub-pages, and empty sub-page folders.

use super::text::new_page_markdown;
use super::PageError;
use crate::paths::{abs_path, abs_path_from_id, bare_page_dir, leaf_of};
use std::path::Path;

pub fn bare_page_markdown(id: &str) -> String {
    new_page_markdown(leaf_of(id), "")
}

pub fn create_bare_page_file(
    workspace_root: &Path,
    id: &str,
    ignored_dirs: &[String],
) -> Result<(), PageError> {
    if bare_page_dir(workspace_root, id, ignored_dirs).is_some() {
        std::fs::write(
            abs_path_from_id(workspace_root, id)?,
            bare_page_markdown(id),
        )?;
    }
    Ok(())
}

/// Whether page `id` would take the name of an existing page, or of a folder
/// it would then pass off as its sub-pages. `own` holds the renamed page's
/// file and sub-page folder, which a case-only rename finds under the new
/// name on a case-insensitive file system.
pub fn page_name_taken(workspace_root: &Path, id: &str, own: &[&Path]) -> bool {
    let Ok(file) = abs_path_from_id(workspace_root, id) else {
        return false;
    };
    [file, abs_path(workspace_root, id)].iter().any(|path| {
        path.exists()
            && !own
                .iter()
                .any(|o| same_file::is_same_file(path, o).unwrap_or(false))
    })
}

/// Renames page file `from` to `to` and its sub-page folder, the folder
/// first. When the file cannot follow, the folder goes back, so a failure
/// leaves both where they were.
pub fn rename_page(
    from: &Path,
    to: &Path,
    sub_pages: Option<(&Path, &Path)>,
) -> std::io::Result<()> {
    if let Some((dir_from, dir_to)) = sub_pages {
        rename_path(dir_from, dir_to)?;
    }
    rename_path(from, to).inspect_err(|_| {
        if let Some((dir_from, dir_to)) = sub_pages {
            let _ = rename_path(dir_to, dir_from);
        }
    })
}

/// `std::fs::rename`, through a temporary name when only the case changes,
/// which some case-insensitive file systems need.
fn rename_path(from: &Path, to: &Path) -> std::io::Result<()> {
    let case_only =
        from != to && from.to_string_lossy().to_lowercase() == to.to_string_lossy().to_lowercase();
    if !case_only {
        return std::fs::rename(from, to);
    }
    let mut temp = to.as_os_str().to_owned();
    temp.push(".aether-rename");
    std::fs::rename(from, &temp)?;
    std::fs::rename(&temp, to).inspect_err(|_| {
        let _ = std::fs::rename(&temp, from);
    })
}

/// Removes `folder` when it is an empty sub-page folder, so its page becomes
/// a leaf page again. Plain folders stay, even when empty.
pub fn remove_empty_sub_page_dir(workspace_root: &Path, folder: &str) {
    let is_page = !folder.is_empty()
        && abs_path_from_id(workspace_root, folder).is_ok_and(|page| page.is_file());
    if is_page {
        // Fails, and keeps the folder, while anything is left in it.
        let _ = std::fs::remove_dir(abs_path(workspace_root, folder));
    }
}
