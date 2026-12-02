//! Zip export of pages with the assets they use, and import of such zips.

use crate::paths::{self, Move};
use crate::relink;
use crate::vault::{self, PrivateSet};
use std::collections::BTreeSet;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use zip::read::ZipFile;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

type Zip = ZipWriter<File>;

fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn import_error(e: impl std::fmt::Display) -> String {
    format!("Could not import the zip: {e}. Check that the zip is complete and that you can write to the workspace folder, then import again.")
}

fn add_file(zip: &mut Zip, name: &str, mut content: impl Read) -> Result<(), String> {
    zip.start_file(name, SimpleFileOptions::default())
        .map_err(message)?;
    std::io::copy(&mut content, zip).map_err(message)?;
    Ok(())
}

fn add_asset(zip: &mut Zip, root: &Path, path: &str) -> Result<(), String> {
    add_file(
        zip,
        path,
        File::open(paths::abs_path(root, path)).map_err(message)?,
    )
}

fn used_assets(root: &Path, markdown: &str, page_path: &str) -> Vec<String> {
    relink::linked_paths(markdown, page_path)
        .into_iter()
        .filter(|path| paths::in_assets(path) && paths::abs_path(root, path).is_file())
        .collect()
}

/// The pages an export leaves out: none when the user opted into private
/// pages, else the private set.
fn left_out(
    root: &Path,
    ignored_dirs: &[String],
    include_private: bool,
) -> Result<PrivateSet, String> {
    if include_private {
        Ok(PrivateSet::default())
    } else {
        vault::current_private_set(root, ignored_dirs)
    }
}

fn write_zip(dest: &Path, fill: impl FnOnce(&mut Zip) -> Result<(), String>) -> Result<(), String> {
    let failed = |e: String| {
        format!("Could not export the zip: {e}. Check that you can write to the folder you picked, then export again.")
    };
    let mut zip = ZipWriter::new(File::create(dest).map_err(|e| failed(e.to_string()))?);
    let result = fill(&mut zip).and_then(|()| zip.finish().map(drop).map_err(message));
    if result.is_err() {
        let _ = std::fs::remove_file(dest);
    }
    result.map_err(failed)
}

/// Adds the pages under `folder` (`""` for the whole workspace) and its
/// subfolders, at the paths `moves` gives them. With `assets`, each page's
/// relative paths are rewritten for its zipped path and the files in
/// `assets/` it links to go into `assets`; without, pages go byte for byte.
/// App and ignored folders, files other than pages, and the files in
/// `private` are left out.
fn add_pages_under(
    zip: &mut Zip,
    root: &Path,
    folder: &str,
    ignored_dirs: &[String],
    private: &PrivateSet,
    moves: &[Move],
    mut assets: Option<&mut BTreeSet<String>>,
) -> Result<(), String> {
    let entries = paths::walk(&paths::abs_path(root, folder), ignored_dirs, |e| {
        !(e.file_type().is_dir()
            && paths::rel_path(root, e.path()).is_some_and(|dir| private.contains_dir(&dir)))
    });
    for entry in entries {
        let entry = entry.map_err(message)?;
        // Names that are not UTF-8 are no pages and could not be linked to.
        let Some(path) = paths::rel_path(root, entry.path()).filter(|_| entry.depth() > 0) else {
            continue;
        };
        let zipped = paths::after_moves(&path, moves);
        if entry.file_type().is_dir() {
            zip.add_directory(zipped, SimpleFileOptions::default())
                .map_err(message)?;
            continue;
        }
        if paths::id_from_abs_path(root, entry.path(), ignored_dirs).is_none()
            || private.contains(&path)
        {
            continue;
        }
        let mut bytes = std::fs::read(entry.path()).map_err(message)?;
        if let Some(assets) = assets.as_deref_mut() {
            // Pages that are not UTF-8 are not ones Aether edits; they go as they are.
            if let Ok(markdown) = std::str::from_utf8(&bytes) {
                assets.extend(used_assets(root, markdown, &path));
                bytes = relink::rewrite_links(root, markdown, &path, &zipped, moves).into_bytes();
            }
        }
        add_file(zip, &zipped, bytes.as_slice())?;
    }
    Ok(())
}

/// Zips the page `id` as `<name>.md` at the zip root and its sub-pages in
/// `<name>/`, with the files in `assets/` they link to beside them. Their
/// relative paths are rewritten for the new location. Ignored folders are
/// left out, and so are private pages unless `include_private`.
pub fn export_page(
    root: &Path,
    id: &str,
    markdown: &str,
    ignored_dirs: &[String],
    include_private: bool,
    dest: &Path,
) -> Result<(), String> {
    paths::abs_path_from_id(root, id)?;
    let private = &left_out(root, ignored_dirs, include_private)?;
    let page_path = paths::page_file(id);
    let name = paths::leaf_of(id);
    let moves = paths::page_moves(id, name, true);
    let mut assets = BTreeSet::new();
    write_zip(dest, |zip| {
        if !private.contains(&page_path) {
            assets.extend(used_assets(root, markdown, &page_path));
            let rewritten = relink::rewrite_links(root, markdown, &page_path, &moves[0].1, &moves);
            add_file(zip, &moves[0].1, rewritten.as_bytes())?;
        }
        if paths::sub_page_dir(root, id, ignored_dirs).is_some() && !private.contains_dir(id) {
            add_pages_under(
                zip,
                root,
                id,
                ignored_dirs,
                private,
                &moves,
                Some(&mut assets),
            )?;
        }
        assets
            .iter()
            .try_for_each(|path| add_asset(zip, root, path))
    })
}

/// Zips the whole workspace byte for byte: its pages and folders, and all
/// of `assets/`. App and ignored folders and files other than pages are left
/// out, and so are private pages unless `include_private`.
pub fn export_workspace(
    root: &Path,
    ignored_dirs: &[String],
    include_private: bool,
    dest: &Path,
) -> Result<(), String> {
    let private = &left_out(root, ignored_dirs, include_private)?;
    write_zip(dest, |zip| {
        add_pages_under(zip, root, "", ignored_dirs, private, &[], None)?;
        let assets_dir = root.join(paths::ASSETS_DIR);
        if !assets_dir.is_dir() {
            return Ok(());
        }
        for entry in walkdir::WalkDir::new(&assets_dir) {
            let entry = entry.map_err(message)?;
            let Some(path) = paths::rel_path(root, entry.path()) else {
                continue;
            };
            if entry.file_type().is_dir() {
                zip.add_directory(path, SimpleFileOptions::default())
                    .map_err(message)?;
            } else if !private.contains(&path) {
                add_asset(zip, root, &path)?;
            }
        }
        Ok(())
    })
}

fn same_content(path: &Path, entry: &mut impl Read, size: u64) -> Result<bool, String> {
    if !std::fs::metadata(path).is_ok_and(|m| m.is_file() && m.len() == size) {
        return Ok(false);
    }
    let mut zipped = Vec::new();
    entry.read_to_end(&mut zipped).map_err(import_error)?;
    Ok(std::fs::read(path).map_err(import_error)? == zipped)
}

/// The path of the zip entry `name`, or None when it is absolute or climbs
/// out with `..`. enclosed_name drops a leading `/` and resolves `..`; any
/// entry it had to change is refused rather than written somewhere unexpected.
pub fn safe_entry_path(entry: &ZipFile<'_, impl Read>, name: &str) -> Option<PathBuf> {
    entry.enclosed_name().filter(|p| {
        p.to_string_lossy().replace('\\', "/") == name.replace('\\', "/").trim_end_matches('/')
    })
}

/// Unpacks the zip at `zip_path` into `root` and returns how many files it
/// wrote. Entries in app folders (`.git`, `.aether`, ...) are skipped, and so
/// are files identical to ones already there. Nothing is written when an
/// entry's path would leave `root` or a different file already has its path.
pub fn import(root: &Path, zip_path: &Path) -> Result<usize, String> {
    let file = File::open(zip_path)
        .map_err(|_| "Could not open the zip. Check that it still exists, then import again.")?;
    let mut archive = ZipArchive::new(file)
        .map_err(|_| "This file is not a zip Aether can read. Pick a valid zip file.")?;
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut files: Vec<(usize, PathBuf)> = Vec::new();
    let mut conflicts: Vec<String> = Vec::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(import_error)?;
        let name = entry.name().map_err(import_error)?.into_owned();
        let rel = safe_entry_path(&entry, &name).ok_or_else(|| {
            format!("Nothing was imported: the zip holds an unsafe path, \"{name}\"")
        })?;
        let in_app_dir = rel
            .components()
            .any(|c| c.as_os_str().to_str().is_some_and(paths::is_app_dir));
        if in_app_dir {
            continue;
        }
        let target = root.join(&rel);
        if entry.is_dir() {
            dirs.push(target);
        } else if !target.exists() {
            files.push((index, target));
        } else {
            let size = entry.size();
            if !same_content(&target, &mut entry, size)? {
                conflicts.push(name);
            }
        }
    }
    if let Some(first) = conflicts.first() {
        return Err(format!(
            "Nothing was imported: {} file(s) already exist with different content, such as \"{first}\". Import into an empty folder.",
            conflicts.len()
        ));
    }
    for dir in dirs {
        std::fs::create_dir_all(dir).map_err(import_error)?;
    }
    for (index, target) in &files {
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(import_error)?;
        }
        let mut out = File::create_new(target).map_err(import_error)?;
        let mut entry = archive.by_index(*index).map_err(import_error)?;
        std::io::copy(&mut entry, &mut out).map_err(import_error)?;
    }
    Ok(files.len())
}
