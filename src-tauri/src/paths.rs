use std::path::{Component, Path, PathBuf};

pub const ASSETS_DIR: &str = "assets";
pub const APP_DIR: &str = ".aether";
pub const GIT_DIR: &str = ".git";

const APP_DIRS: &[&str] = &[GIT_DIR, APP_DIR, ".obsidian", ".trash"];

const DEFAULT_IGNORED_DIRS: &[&str] = &[
    "node_modules",
    ".next",
    ".nuxt",
    "dist",
    "build",
    "out",
    "target",
    "vendor",
    "__pycache__",
    ".venv",
    "venv",
    ".cache",
    "coverage",
    ".svn",
    ".hg",
    "bower_components",
    ".turbo",
    ".parcel-cache",
];

pub fn default_ignored_dirs() -> Vec<String> {
    DEFAULT_IGNORED_DIRS.iter().map(|s| s.to_string()).collect()
}

pub fn is_app_dir(name: &str) -> bool {
    APP_DIRS.iter().any(|d| d.eq_ignore_ascii_case(name))
}

pub fn is_reserved_dir(name: &str) -> bool {
    is_app_dir(name) || name.eq_ignore_ascii_case(ASSETS_DIR)
}

pub fn is_hidden_dir(name: &str, ignored_dirs: &[String]) -> bool {
    is_reserved_dir(name) || ignored_dirs.iter().any(|d| d == name)
}

pub fn in_hidden_folder(ignored_dirs: &[String], id: &str) -> bool {
    parent_of(id)
        .split('/')
        .any(|dir| is_hidden_dir(dir, ignored_dirs))
}

pub fn is_markdown_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("markdown"))
}

pub fn page_file(id: &str) -> String {
    format!("{id}.md")
}

pub fn page_id(rel: &str) -> Option<&str> {
    rel.strip_suffix(".md").filter(|id| !id.is_empty())
}

pub fn id_or_path(rel: &str) -> &str {
    page_id(rel).unwrap_or(rel)
}

pub fn in_assets(rel: &str) -> bool {
    rel.strip_prefix(ASSETS_DIR)
        .is_some_and(|rest| rest.starts_with('/'))
}

pub fn rel_path(root: &Path, path: &Path) -> Option<String> {
    let parts: Option<Vec<&str>> = path
        .strip_prefix(root)
        .ok()?
        .components()
        .map(|c| c.as_os_str().to_str())
        .collect();
    Some(parts?.join("/"))
}

pub fn abs_path(root: &Path, rel: &str) -> PathBuf {
    root.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR))
}

#[derive(Debug, PartialEq, Eq)]
pub struct InvalidPath(pub String);

impl std::fmt::Display for InvalidPath {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl From<InvalidPath> for String {
    fn from(e: InvalidPath) -> Self {
        e.0
    }
}

fn escape_reason(rel: &str) -> Option<&'static str> {
    if rel.contains('\\') {
        return Some("it holds a backslash");
    }
    Path::new(rel).components().find_map(|c| match c {
        Component::ParentDir => Some("it holds \"..\""),
        Component::CurDir => Some("it holds \".\""),
        Component::RootDir | Component::Prefix(_) => Some("it is an absolute path"),
        Component::Normal(_) => None,
    })
}

pub fn abs_path_from_id(root: &Path, id: &str) -> Result<PathBuf, InvalidPath> {
    let invalid = |why: &str| InvalidPath(format!("Invalid page id \"{id}\": {why}."));
    if let Some(why) = escape_reason(id) {
        return Err(invalid(why));
    }
    let mut file = root.join(id).into_os_string();
    file.push(".md");
    let file = PathBuf::from(file);
    if !file.starts_with(root) {
        return Err(invalid("it leaves the workspace"));
    }
    Ok(file)
}

pub fn id_from_abs_path(root: &Path, path: &Path, ignored_dirs: &[String]) -> Option<String> {
    if path.extension()? != "md" {
        return None;
    }
    let rel = rel_path(root, path)?;
    if in_hidden_folder(ignored_dirs, &rel) {
        return None;
    }
    page_id(&rel).map(str::to_string)
}

pub fn validate_parent_id(parent_id: &str) -> Result<(), InvalidPath> {
    let invalid = |why: &str| {
        Err(InvalidPath(format!(
            "Invalid parent page \"{parent_id}\": {why}."
        )))
    };
    if parent_id.is_empty() {
        return invalid("it is empty");
    }
    if let Some(why) = escape_reason(parent_id) {
        return invalid(why);
    }
    match parent_id.split('/').find(|name| is_reserved_dir(name)) {
        Some(name) => invalid(&format!("\"{name}\" is a folder Aether keeps for itself")),
        None => Ok(()),
    }
}

pub fn parent_of(id: &str) -> &str {
    id.rsplit_once('/').map_or("", |(parent, _)| parent)
}

pub fn leaf_of(id: &str) -> &str {
    id.rsplit('/').next().unwrap_or(id)
}

pub fn child_id(parent: Option<&str>, leaf: &str) -> String {
    match parent.map(|p| p.trim_end_matches('/')) {
        Some(parent) if !parent.is_empty() => format!("{parent}/{leaf}"),
        _ => leaf.to_string(),
    }
}

pub fn unix_secs(time: std::io::Result<std::time::SystemTime>) -> Option<i64> {
    let since = time.ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(since.as_secs() as i64)
}

pub fn modified_secs(metadata: &std::fs::Metadata) -> i64 {
    unix_secs(metadata.modified()).unwrap_or(0)
}

pub fn has_exact_name(path: &Path) -> bool {
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => lists(parent, name),
        _ => false,
    }
}

fn lists(dir: &Path, name: &std::ffi::OsStr) -> bool {
    std::fs::read_dir(dir)
        .is_ok_and(|mut entries| entries.any(|entry| entry.is_ok_and(|e| e.file_name() == name)))
}

pub fn spelled_as_on_disk(root: &Path, rel: &str) -> bool {
    let mut dir = root.to_path_buf();
    for part in rel.split('/') {
        let path = dir.join(part);
        if path.symlink_metadata().is_err() {
            return true;
        }
        if !lists(&dir, part.as_ref()) {
            return false;
        }
        dir = path;
    }
    true
}

pub fn is_visible_workspace_entry(entry: &walkdir::DirEntry, ignored_dirs: &[String]) -> bool {
    entry.depth() == 0
        || !entry.file_type().is_dir()
        || !is_hidden_dir(entry.file_name().to_str().unwrap_or(""), ignored_dirs)
}

pub fn walk<'a>(
    dir: &Path,
    ignored_dirs: &'a [String],
    mut keep: impl FnMut(&walkdir::DirEntry) -> bool + 'a,
) -> impl Iterator<Item = walkdir::Result<walkdir::DirEntry>> + 'a {
    walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_entry(move |e| is_visible_workspace_entry(e, ignored_dirs) && keep(e))
}

pub fn page_files<'a>(
    root: &'a Path,
    ignored_dirs: &'a [String],
) -> impl Iterator<Item = (String, walkdir::DirEntry)> + 'a {
    page_files_under(root, root, ignored_dirs)
}

pub fn page_files_under<'a>(
    root: &'a Path,
    dir: &Path,
    ignored_dirs: &'a [String],
) -> impl Iterator<Item = (String, walkdir::DirEntry)> + 'a {
    walk(dir, ignored_dirs, |_| true)
        .flatten()
        .filter_map(move |entry| {
            if !entry.file_type().is_file() {
                return None;
            }
            id_from_abs_path(root, entry.path(), ignored_dirs).map(|id| (id, entry))
        })
}

fn may_be_bare_page(name: &str) -> bool {
    !name.starts_with('.')
}

pub fn scan(root: &Path, ignored_dirs: &[String]) -> Scan {
    let mut scan = Scan::default();
    let mut folders = Vec::new();
    for entry in walk(root, ignored_dirs, |_| true).flatten() {
        if entry.file_type().is_file() {
            if let Some(id) = id_from_abs_path(root, entry.path(), ignored_dirs) {
                scan.files.push((id, entry));
            }
        } else if entry.depth() > 0
            && entry.file_type().is_dir()
            && may_be_bare_page(&entry.file_name().to_string_lossy())
        {
            folders.extend(rel_path(root, entry.path()).map(|id| (id, entry)));
        }
    }
    let files: std::collections::HashSet<&str> =
        scan.files.iter().map(|(id, _)| id.as_str()).collect();
    let bare: Vec<_> = folders
        .into_iter()
        .filter(|(id, _)| !files.contains(id.as_str()))
        .collect();
    scan.bare_pages = bare;
    scan
}

#[derive(Default)]
pub struct Scan {
    pub files: Vec<(String, walkdir::DirEntry)>,
    pub bare_pages: Vec<(String, walkdir::DirEntry)>,
}

pub fn sub_page_dir(root: &Path, id: &str, ignored_dirs: &[String]) -> Option<PathBuf> {
    let dir = abs_path(root, id);
    let name = dir.file_name()?;
    if !dir.is_dir() || is_hidden_dir(&name.to_string_lossy(), ignored_dirs) {
        return None;
    }
    has_exact_name(&dir).then_some(dir)
}

pub fn bare_page_dir(root: &Path, id: &str, ignored_dirs: &[String]) -> Option<PathBuf> {
    if !may_be_bare_page(leaf_of(id)) || abs_path_from_id(root, id).ok()?.exists() {
        return None;
    }
    sub_page_dir(root, id, ignored_dirs)
}

pub type Move = (String, String);

pub fn relocate(path: &str, from: &str, to: &str) -> Option<String> {
    if path == from {
        return Some(to.to_string());
    }
    let rest = path.strip_prefix(from)?.strip_prefix('/')?;
    Some(format!("{to}/{rest}"))
}

pub fn after_moves(path: &str, moves: &[Move]) -> String {
    moves
        .iter()
        .find_map(|(from, to)| relocate(path, from, to))
        .unwrap_or_else(|| path.to_string())
}

pub fn moved_id(id: &str, moves: &[Move]) -> String {
    id_or_path(&after_moves(&page_file(id), moves)).to_string()
}

pub fn page_moves(id: &str, new_id: &str, has_sub_pages: bool) -> Vec<Move> {
    let mut moves = vec![(page_file(id), page_file(new_id))];
    if has_sub_pages {
        moves.push((id.to_string(), new_id.to_string()));
    }
    moves
}
