use crate::git::{self, conflict_markers, GitResult};
use crate::key_store::KeyStore;
use crate::paths::{
    self, abs_path, id_or_path, in_assets, page_file, page_id, Move, ASSETS_DIR, GIT_DIR,
};
use crate::relink;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const KEY_PREFIX: &str = "aether-key-";
const KEY_CHECK: &[u8] = b"aether-key-check";
const KEY_CHECK_AAD: &str = "keyCheck";
const NONCE_LEN: usize = 24;
const BLOCK_BEGIN: &str = "# aether-private-begin";
const BLOCK_END: &str = "# aether-private-end";
const HOOK_MARKER: &str = "# aether-private-pages";
fn hook() -> String {
    format!(
        r##"#!/bin/sh
{HOOK_MARKER}
# Installed by Aether. Refuses commits that hold private pages unencrypted.
exclude=$(git rev-parse --git-path info/exclude)
[ -f "$exclude" ] || exit 0
while IFS= read -r line; do
	case $line in
	"{BLOCK_BEGIN}") on=1 ;;
	"{BLOCK_END}") on= ;;
	*) [ -n "$on" ] && set -- "$@" "--exclude=$line" ;;
	esac
done <"$exclude"
[ $# -eq 0 ] && exit 0
leaks=$(git ls-files --cached --ignored "$@")
[ -z "$leaks" ] && exit 0
{{
	echo "Aether: these files belong to private pages and would be committed unencrypted:"
	echo "$leaks" | sed 's/^/  /'
	echo "Commit from the Aether app, which encrypts them first."
}} >&2
exit 1
"##
    )
}

const DAMAGED: &str = "A private page could not be decrypted: its encrypted copy in .aether/vault is damaged or was changed outside Aether.";

const FILES: &str = "files";
const VAULT_DIR: &str = ".aether/vault";
pub const VAULT_FILE: &str = ".aether/vault/vault.json";
const ROOTS: &str = "roots";

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct VaultStatus {
    pub has_vault: bool,
    pub unlocked: bool,
    pub locked_count: usize,
    pub private_roots: Vec<String>,
    pub private_page_ids: Vec<String>,
}

pub struct Key([u8; 32]);

impl Key {
    pub fn generate() -> Self {
        Key(rand::random())
    }

    fn text(&self) -> String {
        format!("{KEY_PREFIX}{}", URL_SAFE_NO_PAD.encode(self.0))
    }

    fn parse(text: &str) -> Option<Self> {
        let bytes = URL_SAFE_NO_PAD
            .decode(text.trim().strip_prefix(KEY_PREFIX)?)
            .ok()?;
        Some(Key(bytes.try_into().ok()?))
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(&self.0.into())
    }
}

pub fn seal(key: &Key, aad: &str, plaintext: &[u8]) -> Vec<u8> {
    let nonce: [u8; NONCE_LEN] = rand::random();
    let payload = Payload {
        msg: plaintext,
        aad: aad.as_bytes(),
    };
    let sealed = key
        .cipher()
        .encrypt(&XNonce::from(nonce), payload)
        .expect("XChaCha20-Poly1305 seals any page-sized input");
    [nonce.as_slice(), &sealed].concat()
}

pub fn open(key: &Key, aad: &str, blob: &[u8]) -> Result<Vec<u8>, String> {
    let damaged = || DAMAGED.to_string();
    let nonce: [u8; NONCE_LEN] = blob
        .get(..NONCE_LEN)
        .and_then(|n| n.try_into().ok())
        .ok_or_else(damaged)?;
    let payload = Payload {
        msg: &blob[NONCE_LEN..],
        aad: aad.as_bytes(),
    };
    key.cipher()
        .decrypt(&XNonce::from(nonce), payload)
        .map_err(|_| damaged())
}

fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub(crate) fn new_id() -> String {
    rand::random::<[u8; 16]>()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn io(e: std::io::Error) -> String {
    format!("Could not update the private pages files: {e}. Check that you can write to the workspace folder, then try again.")
}

fn relative(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

fn inside(path: &str, dir: &str) -> bool {
    path.strip_prefix(dir)
        .is_some_and(|rest| rest.starts_with('/'))
}

fn vault_dir(root: &Path) -> PathBuf {
    root.join(VAULT_DIR)
}

fn blob_name(kind: &str, id: &str) -> String {
    format!("{kind}/{id}")
}

pub fn file_blob_path(id: &str) -> String {
    format!("{VAULT_DIR}/{FILES}/{id}.enc")
}

pub fn file_blob_id(path: &str) -> Option<String> {
    let id = path
        .strip_prefix(VAULT_DIR)?
        .strip_prefix('/')?
        .strip_prefix(FILES)?
        .strip_prefix('/')?
        .strip_suffix(".enc")?;
    (!id.contains('/')).then(|| id.to_string())
}

fn blob_file(root: &Path, kind: &str, id: &str) -> PathBuf {
    vault_dir(root).join(kind).join(format!("{id}.enc"))
}

fn blobs(root: &Path, kind: &str) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let dir = vault_dir(root).join(kind);
    let mut found = BTreeMap::new();
    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(found);
    };
    for entry in entries {
        let path = entry.map_err(io)?.path();
        let Some(id) = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_suffix(".enc"))
        else {
            continue;
        };
        found.insert(id.to_string(), fs::read(&path).map_err(io)?);
    }
    Ok(found)
}

pub fn file_blobs(root: &Path) -> Result<BTreeMap<String, Vec<u8>>, String> {
    blobs(root, FILES)
}

pub fn open_file_blob(key: &Key, id: &str, blob: &[u8]) -> Result<(String, Vec<u8>), String> {
    let plain = open(key, &blob_name(FILES, id), blob)?;
    let split = plain.iter().position(|&b| b == 0).ok_or(DAMAGED)?;
    let path = String::from_utf8(plain[..split].to_vec()).map_err(|_| DAMAGED)?;
    let safe = !path.is_empty()
        && !path.starts_with(".git/")
        && path.split('/').all(|part| !matches!(part, "" | "." | ".."));
    if !safe {
        return Err(DAMAGED.to_string());
    }
    Ok((path, plain[split + 1..].to_vec()))
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct VaultFile {
    version: u32,
    vault_id: String,
    key_check: String,
}

fn vault_file_damaged() -> String {
    format!("This workspace's private pages file, {VAULT_FILE}, is damaged. Restore it from Git, then try again.")
}

fn read_vault(root: &Path) -> Result<Option<VaultFile>, String> {
    match fs::read_to_string(root.join(VAULT_FILE)) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|_| vault_file_damaged()),
        Err(_) => Ok(None),
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Local {
    marks: BTreeSet<String>,
    roots: BTreeMap<String, CachedRoot>,
    files: BTreeMap<String, CachedFile>,
    held_assets: BTreeSet<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedRoot {
    path: String,
    blob_hash: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedFile {
    blob: String,
    hash: String,
    blob_hash: String,
}

pub fn state_file(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-vault.json")
}

const LOCK_WAIT: std::time::Duration = std::time::Duration::from_secs(60);

pub fn lock_state(root: &Path) -> Result<Option<fs::File>, String> {
    let git_dir = root.join(GIT_DIR);
    if !git_dir.is_dir() {
        return Ok(None);
    }
    let unusable = |e: std::io::Error| {
        format!("Could not lock .git/aether-lock: {e}. Check that you can write to the workspace's .git folder, then try again.")
    };
    let file = fs::File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(git_dir.join("aether-lock"))
        .map_err(unusable)?;
    let started = std::time::Instant::now();
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(Some(file)),
            Err(fs::TryLockError::WouldBlock) if started.elapsed() < LOCK_WAIT => {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            Err(fs::TryLockError::WouldBlock) => {
                return Err("Aether has been busy with git work in this workspace for a minute. Try again once it finishes.".to_string());
            }
            Err(fs::TryLockError::Error(e)) => return Err(unusable(e)),
        }
    }
}

fn load(root: &Path) -> Result<Local, String> {
    match fs::read_to_string(state_file(root)) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|_| {
                "This device's private pages state, in .git/aether-vault.json, is damaged. Restore it from a backup, then try again.".to_string()
            }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound || !root.join(GIT_DIR).is_dir() => {
            Ok(Local::default())
        }
        Err(e) => Err(format!(
            "Could not read this device's private pages state, in .git/aether-vault.json: {e}. Check that you can read the workspace folder, then try again."
        )),
    }
}

fn save(root: &Path, local: &Local) -> Result<(), String> {
    let text = serde_json::to_string_pretty(local).map_err(|e| e.to_string())?;
    fs::write(state_file(root), text).map_err(io)
}

fn stash_dir(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-stash")
}

pub(crate) fn is_stashed(root: &Path, file: &Path) -> bool {
    file.strip_prefix(root)
        .is_ok_and(|rel| stash_dir(root).join(rel).is_file())
}

fn require_repo(root: &Path) -> Result<(), String> {
    if git::is_git_repo(root) {
        Ok(())
    } else {
        Err("Set up Git for this workspace first.".to_string())
    }
}

pub fn key_for(root: &Path, store: &dyn KeyStore) -> Result<Option<Key>, String> {
    if !git::is_git_repo(root) {
        return Ok(None);
    }
    let Some(vault) = read_vault(root)? else {
        return Ok(None);
    };
    Ok(store
        .get(&vault.vault_id)?
        .and_then(|text| Key::parse(&text)))
}

#[derive(Default)]
pub struct PrivateSet {
    roots: BTreeSet<String>,
    assets: BTreeSet<String>,
    linked_from_public: BTreeSet<String>,
}

impl PrivateSet {
    pub fn is_empty(&self) -> bool {
        self.roots.is_empty()
    }

    fn pages(marks: &BTreeSet<String>) -> Self {
        PrivateSet {
            roots: marks.clone(),
            ..PrivateSet::default()
        }
    }

    fn in_pages(&self, path: &str) -> bool {
        self.roots
            .iter()
            .any(|r| page_id(path) == Some(r.as_str()) || inside(path, r))
    }

    pub fn contains(&self, path: &str) -> bool {
        self.assets.contains(path) || self.in_pages(path)
    }

    pub fn has_page(&self, id: &str) -> bool {
        self.in_pages(&page_file(id))
    }

    pub fn roots_within(&self, id: &str) -> Vec<String> {
        if self.has_page(id) {
            return vec![id.to_string()];
        }
        self.roots
            .iter()
            .filter(|r| inside(r, id))
            .cloned()
            .collect()
    }

    pub fn contains_dir(&self, dir: &str) -> bool {
        self.roots.iter().any(|r| dir == r || inside(dir, r))
    }

    pub fn hides(&self, root: &Path, path: &str) -> bool {
        self.contains(path) || through_symlink(root, path)
    }

    pub fn hides_page(&self, root: &Path, id: &str) -> bool {
        self.contains_dir(id) || self.hides(root, &page_file(id)) || through_symlink(root, id)
    }

    pub fn linked_from_public(&self, path: &str) -> bool {
        self.linked_from_public.contains(path)
    }

    fn files(&self, root: &Path) -> BTreeSet<String> {
        let mut files = self.assets.clone();
        for r in &self.roots {
            let page = page_file(r);
            if abs_path(root, &page).is_file() {
                files.insert(page);
            }
            let under = WalkDir::new(abs_path(root, r))
                .min_depth(1)
                .into_iter()
                .flatten();
            files.extend(
                under
                    .filter(|e| e.file_type().is_file())
                    .map(|e| relative(root, e.path())),
            );
        }
        files
    }
}

fn through_symlink(root: &Path, rel: &str) -> bool {
    let mut path = root.to_path_buf();
    rel.split('/').any(|part| {
        path.push(part);
        path.symlink_metadata()
            .is_ok_and(|m| m.file_type().is_symlink())
    })
}

fn page_files(root: &Path, ignored: &[String]) -> Vec<String> {
    paths::page_files(root, ignored)
        .map(|(id, _)| page_file(&id))
        .collect()
}

fn wikilinks(markdown: &str) -> Vec<String> {
    let mut links = Vec::new();
    let mut rest = markdown;
    while let Some(start) = rest.find("[[") {
        rest = &rest[start + 2..];
        let line = rest.lines().next().unwrap_or_default();
        let end = line
            .char_indices()
            .map(|(i, _)| i)
            .find(|&i| i > 0 && line[i..].starts_with("]]") && !line[i + 2..].starts_with(']'));
        if let Some(end) = end {
            links.push(line[..end].to_lowercase());
            rest = &rest[end + 2..];
        }
    }
    links
}

fn private_set(root: &Path, local: &Local, ignored: &[String]) -> PrivateSet {
    let mut set = PrivateSet::pages(&local.marks);
    if local.marks.is_empty() && local.files.is_empty() && local.held_assets.is_empty() {
        return set;
    }
    let mut private: BTreeSet<String> = local
        .files
        .keys()
        .filter(|p| in_assets(p))
        .chain(&local.held_assets)
        .cloned()
        .collect();
    let mut public = BTreeSet::new();
    let mut private_titles = BTreeSet::new();
    let mut public_wikilinks = Vec::new();
    for path in page_files(root, ignored) {
        let Ok(markdown) = fs::read_to_string(abs_path(root, &path)) else {
            continue;
        };
        let links = relink::linked_paths(&markdown, &path);
        let used = links.iter().filter(|p| in_assets(p)).cloned();
        if set.in_pages(&path) {
            private.extend(used);
            let heading = crate::pages::text::extract_title(&markdown);
            private_titles.insert(crate::pages::text::display_title(&heading).to_lowercase());
            private_titles.insert(heading.to_lowercase());
        } else {
            public.extend(used);
            if links.iter().any(|p| set.in_pages(p)) {
                set.linked_from_public.insert(path);
            } else {
                public_wikilinks.push((path, wikilinks(&markdown)));
            }
        }
    }
    for (path, titles) in public_wikilinks {
        if titles.iter().any(|t| private_titles.contains(t)) {
            set.linked_from_public.insert(path);
        }
    }
    set.assets = private
        .difference(&public)
        .filter(|p| abs_path(root, p).is_file())
        .cloned()
        .collect();
    set
}

pub fn current_private_set(root: &Path, ignored: &[String]) -> Result<PrivateSet, String> {
    Ok(private_set(root, &load(root)?, ignored))
}

pub fn private_pages(root: &Path) -> Result<PrivateSet, String> {
    Ok(PrivateSet::pages(&load(root)?.marks))
}

fn escape_pattern(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        if matches!(c, '\\' | '*' | '?' | '[') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

fn write_exclude(root: &Path, set: &PrivateSet) -> Result<(), String> {
    let path = root.join(GIT_DIR).join("info").join("exclude");
    let current = match fs::read(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        read => read.map_err(io)?,
    };
    let mut text = Vec::new();
    let mut in_block = false;
    for line in current.split_inclusive(|&b| b == b'\n') {
        let line = line.strip_suffix(b"\n").unwrap_or(line);
        match line.strip_suffix(b"\r").unwrap_or(line) {
            l if l == BLOCK_BEGIN.as_bytes() => in_block = true,
            l if l == BLOCK_END.as_bytes() => in_block = false,
            l if !in_block => {
                text.extend_from_slice(l);
                text.push(b'\n');
            }
            _ => {}
        }
    }
    let mut patterns: Vec<String> = Vec::new();
    for r in &set.roots {
        patterns.push(format!("/{}.md", escape_pattern(r)));
        patterns.push(format!("/{}/", escape_pattern(r)));
    }
    patterns.extend(set.assets.iter().map(|a| format!("/{}", escape_pattern(a))));
    if !patterns.is_empty() {
        install_hook(root)?;
        text.extend_from_slice(
            format!("{BLOCK_BEGIN}\n{}\n{BLOCK_END}\n", patterns.join("\n")).as_bytes(),
        );
    }
    if text == current {
        return Ok(());
    }
    fs::create_dir_all(path.parent().expect("exclude has a parent")).map_err(io)?;
    fs::write(path, text).map_err(io)
}

fn install_hook(root: &Path) -> Result<(), String> {
    let hook = hook();
    for name in ["pre-commit", "pre-merge-commit"] {
        let path = root.join(GIT_DIR).join("hooks").join(name);
        if let Ok(current) = fs::read(&path) {
            let ours = String::from_utf8_lossy(&current)
                .lines()
                .any(|line| line == HOOK_MARKER);
            if current == hook.as_bytes() || !ours {
                continue;
            }
        }
        if git::hooks_path_set(root) {
            return Ok(());
        }
        fs::create_dir_all(path.parent().expect("hook has a parent")).map_err(io)?;
        fs::write(&path, &hook).map_err(io)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).map_err(io)?;
        }
    }
    Ok(())
}

fn save_and_exclude(root: &Path, local: &Local, ignored: &[String]) -> Result<(), String> {
    save(root, local)?;
    let set = private_set(root, local, ignored);
    write_exclude(root, &set)?;
    if git::merge_in_progress(root) {
        return Ok(());
    }
    untrack(root, &set.files(root))
}

pub fn page_saved(root: &Path, ignored: &[String], id: &str, markdown: &str) -> Result<(), String> {
    let local = load(root)?;
    let path = page_file(id);
    let uses_assets = || {
        relink::linked_paths(markdown, &path)
            .iter()
            .any(|p| in_assets(p))
    };
    if PrivateSet::pages(&local.marks).in_pages(&path) && uses_assets() {
        write_exclude(root, &private_set(root, &local, ignored))?;
    }
    Ok(())
}

fn untrack(root: &Path, files: &BTreeSet<String>) -> Result<(), String> {
    let tracked: Vec<String> = git::tracked_files(root)?
        .into_iter()
        .filter(|p| files.contains(p))
        .collect();
    if tracked.is_empty() {
        return Ok(());
    }
    git::untrack(root, &tracked)
}

fn write_file_blob(
    root: &Path,
    key: &Key,
    id: &str,
    path: &str,
    content: &[u8],
) -> Result<CachedFile, String> {
    let blob = seal(
        key,
        &blob_name(FILES, id),
        &[path.as_bytes(), &[0], content].concat(),
    );
    let file = blob_file(root, FILES, id);
    fs::create_dir_all(file.parent().expect("blob has a parent")).map_err(io)?;
    fs::write(file, &blob).map_err(io)?;
    Ok(CachedFile {
        blob: id.to_string(),
        hash: sha(content),
        blob_hash: sha(&blob),
    })
}

pub fn write_private(
    root: &Path,
    key: &Key,
    id: &str,
    path: &str,
    content: &[u8],
) -> Result<(), String> {
    let target = abs_path(root, path);
    fs::create_dir_all(target.parent().expect("file has a parent")).map_err(io)?;
    fs::write(target, content).map_err(io)?;
    let mut local = load(root)?;
    local.files.insert(
        path.to_string(),
        write_file_blob(root, key, id, path, content)?,
    );
    save(root, &local)
}

pub fn remove_private(root: &Path, path: &str) -> Result<(), String> {
    let target = abs_path(root, path);
    if target.is_file() {
        fs::remove_file(&target).map_err(io)?;
    }
    let mut local = load(root)?;
    local.files.remove(path);
    save(root, &local)
}

fn before_commit(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
) -> Result<(PrivateSet, BTreeSet<String>), String> {
    let mut local = load(root)?;
    let set = private_set(root, &local, ignored);
    let Some(key) = key_for(root, store)? else {
        return Ok((set, BTreeSet::new()));
    };
    if !set.linked_from_public.is_empty() {
        let pages: Vec<&str> = set
            .linked_from_public
            .iter()
            .map(|p| id_or_path(p))
            .collect();
        return Err(format!(
            "These public pages link to private pages: {}. Remove those links or make those pages private, then commit again.",
            pages.join(", ")
        ));
    }
    let files = set.files(root);
    for path in update_blobs(root, &mut local, &files, &key)? {
        local.files.remove(&path);
    }
    write_exclude(root, &set)?;
    save(root, &local)?;
    Ok((set, files))
}

pub const PRIVATE_STAGED: &str =
    "Private pages are staged to be committed without encryption. Enter this workspace's key, then commit again.";

fn refuse_staged(root: &Path, set: &PrivateSet) -> Result<(), String> {
    if git::tracked_files(root)?
        .iter()
        .any(|path| set.contains(path))
    {
        Err(PRIVATE_STAGED.to_string())
    } else {
        Ok(())
    }
}

pub fn commit(root: &Path, ignored: &[String], store: &dyn KeyStore, message: &str) -> GitResult {
    match before_commit(root, ignored, store) {
        Ok((set, private)) => git::commit_all(root, message, || {
            untrack(root, &private)?;
            refuse_staged(root, &set)
        }),
        Err(error) => GitResult::err(error),
    }
}

pub fn private_names(root: &Path, ignored: &[String]) -> Result<BTreeSet<String>, String> {
    let local = load(root)?;
    let mut names = private_set(root, &local, ignored).files(root);
    names.extend(local.files.into_keys());
    names.extend(local.marks);
    Ok(names)
}

fn update_blobs(
    root: &Path,
    local: &mut Local,
    files: &BTreeSet<String>,
    key: &Key,
) -> Result<Vec<String>, String> {
    for path in files {
        let content = fs::read(abs_path(root, path)).map_err(io)?;
        let id = match local.files.get(path) {
            Some(c) if c.hash == sha(&content) && blob_file(root, FILES, &c.blob).is_file() => {
                continue
            }
            Some(c) => c.blob.clone(),
            None => new_id(),
        };
        let cached = write_file_blob(root, key, &id, path, &content)?;
        local.files.insert(path.clone(), cached);
    }
    local.held_assets.clear();
    let gone: Vec<String> = local
        .files
        .keys()
        .filter(|p| !files.contains(*p))
        .cloned()
        .collect();
    for path in &gone {
        if let Some(c) = local.files.get(path) {
            remove_blob(&blob_file(root, FILES, &c.blob))?;
        }
    }
    let unmarked: Vec<String> = local
        .roots
        .iter()
        .filter(|(_, r)| !local.marks.contains(&r.path))
        .map(|(id, _)| id.clone())
        .collect();
    for id in unmarked {
        remove_blob(&blob_file(root, ROOTS, &id))?;
        local.roots.remove(&id);
    }
    let rooted: BTreeSet<String> = local.roots.values().map(|r| r.path.clone()).collect();
    for mark in local.marks.difference(&rooted) {
        let id = new_id();
        let blob = seal(key, &blob_name(ROOTS, &id), mark.as_bytes());
        let file = blob_file(root, ROOTS, &id);
        fs::create_dir_all(file.parent().expect("blob has a parent")).map_err(io)?;
        fs::write(file, &blob).map_err(io)?;
        local.roots.insert(
            id,
            CachedRoot {
                path: mark.clone(),
                blob_hash: sha(&blob),
            },
        );
    }
    Ok(gone)
}

fn remove_blob(file: &Path) -> Result<(), String> {
    match fs::remove_file(file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(io(e)),
        _ => Ok(()),
    }
}

pub fn pending_count(root: &Path, ignored: &[String]) -> Result<usize, String> {
    let local = load(root)?;
    if local.marks.is_empty()
        && local.files.is_empty()
        && local.roots.is_empty()
        && local.held_assets.is_empty()
    {
        return Ok(0);
    }
    let files = private_set(root, &local, ignored).files(root);
    let edited = files
        .iter()
        .filter(|p| {
            local
                .files
                .get(*p)
                .is_none_or(|c| !fs::read(abs_path(root, p)).is_ok_and(|b| sha(&b) == c.hash))
        })
        .count();
    let removed = local.files.keys().filter(|p| !files.contains(*p)).count();
    let rooted: BTreeSet<&String> = local.roots.values().map(|r| &r.path).collect();
    let marks: BTreeSet<&String> = local.marks.iter().collect();
    Ok(edited + removed + rooted.symmetric_difference(&marks).count())
}

fn remove_empty_parents(root: &Path, file: &Path) {
    let assets = root.join(ASSETS_DIR);
    for dir in file.ancestors().skip(1) {
        if dir == root || dir == assets || fs::remove_dir(dir).is_err() {
            break;
        }
    }
}

pub(crate) fn stash(root: &Path) -> Result<(), String> {
    let stash = stash_dir(root);
    for path in load(root)?.files.keys() {
        let target = abs_path(root, path);
        if !target.is_file() {
            continue;
        }
        let stashed = stash.join(path);
        fs::create_dir_all(stashed.parent().expect("file has a parent")).map_err(io)?;
        fs::rename(&target, &stashed).map_err(io)?;
        remove_empty_parents(root, &target);
    }
    Ok(())
}

fn unstash(root: &Path, path: &str) -> Result<(), String> {
    let stashed = stash_dir(root).join(path);
    let target = abs_path(root, path);
    if stashed.is_file() && !target.exists() {
        fs::create_dir_all(target.parent().expect("file has a parent")).map_err(io)?;
        return fs::rename(stashed, target).map_err(io);
    }
    let _ = fs::remove_file(stashed);
    Ok(())
}

pub(crate) fn unstash_all(root: &Path) -> Result<(), String> {
    for path in load(root)?.files.keys() {
        unstash(root, path)?;
    }
    let stash = stash_dir(root);
    if stash.exists() {
        fs::remove_dir_all(&stash).map_err(io)?;
    }
    Ok(())
}

pub(crate) fn sync_plaintext(root: &Path, ignored: &[String], key: &Key) -> Result<(), String> {
    let mut local = load(root)?;
    let stash = stash_dir(root);

    let roots = blobs(root, ROOTS)?;
    for (id, blob) in &roots {
        let blob_hash = sha(blob);
        if local
            .roots
            .get(id)
            .is_some_and(|r| r.blob_hash == blob_hash)
        {
            continue;
        }
        let path =
            String::from_utf8(open(key, &blob_name(ROOTS, id), blob)?).map_err(|_| DAMAGED)?;
        if let Some(old) = local.roots.get(id) {
            local.marks.remove(&old.path);
        }
        local.marks.insert(path.clone());
        local
            .roots
            .insert(id.clone(), CachedRoot { path, blob_hash });
    }
    local.roots.retain(|id, r| {
        let keep = roots.contains_key(id);
        if !keep {
            local.marks.remove(&r.path);
        }
        keep
    });

    let files = file_blobs(root)?;
    let known: BTreeMap<String, String> = local
        .files
        .iter()
        .map(|(path, c)| (c.blob.clone(), path.clone()))
        .collect();
    let (old, new): (Vec<_>, Vec<_>) = files.iter().partition(|(id, _)| known.contains_key(*id));
    let unchanged = |id: &String, blob_hash: &String| {
        known
            .get(id)
            .and_then(|path| local.files.get(path))
            .is_some_and(|c| &c.blob_hash == blob_hash)
    };
    let mut opened = BTreeMap::new();
    for (id, blob) in &files {
        if !unchanged(id, &sha(blob)) {
            opened.insert(id.clone(), open_file_blob(key, id, blob)?);
        }
    }
    let mut excluded = private_set(root, &local, ignored);
    excluded.assets.extend(local.files.keys().cloned());
    excluded
        .assets
        .extend(opened.values().map(|(path, _)| path.clone()));
    write_exclude(root, &excluded)?;
    let mut claimed = BTreeSet::new();
    for (id, blob) in old.into_iter().chain(new) {
        let blob_hash = sha(blob);
        if let Some(path) = known.get(id) {
            if local
                .files
                .get(path)
                .is_some_and(|c| c.blob_hash == blob_hash)
            {
                unstash(root, path)?;
                claimed.insert(path.clone());
                continue;
            }
        }
        let (path, content) = opened.remove(id).expect("changed blobs were opened above");
        if !claimed.insert(path.clone()) {
            continue;
        }
        unstash(root, &path)?;
        let target = abs_path(root, &path);
        let hash = sha(&content);
        let current = fs::read(&target).ok();
        let current_hash = current.as_deref().map(sha);
        let cached = local.files.get(&path).map(|c| &c.hash);
        let edited = current_hash.is_some() && current_hash.as_ref() != cached;
        let incoming = cached != Some(&hash) && current_hash.as_ref() != Some(&hash);
        let write = match (edited, incoming, current) {
            (true, true, Some(here)) if path.ends_with(".md") => Some(conflict_markers::both(
                "This device",
                &here,
                "Other device",
                &content,
            )),
            (false, true, _) | (_, _, None) => Some(content),
            _ => None,
        };
        if let Some(bytes) = write {
            fs::create_dir_all(target.parent().expect("file has a parent")).map_err(io)?;
            fs::write(&target, bytes).map_err(io)?;
        }
        local.files.insert(
            path,
            CachedFile {
                blob: id.clone(),
                hash,
                blob_hash,
            },
        );
    }

    let tracked = git::tracked_files(root)?;
    let removed: Vec<String> = local
        .files
        .iter()
        .filter(|(_, c)| !files.contains_key(&c.blob))
        .map(|(path, _)| path.clone())
        .collect();
    for path in removed {
        let Some(c) = local.files.remove(&path) else {
            continue;
        };
        let stashed = stash.join(&path);
        let target = abs_path(root, &path);
        if stashed.is_file() {
            fs::remove_file(stashed).map_err(io)?;
        } else if !tracked.contains(&path) && fs::read(&target).is_ok_and(|b| sha(&b) == c.hash) {
            fs::remove_file(&target).map_err(io)?;
            remove_empty_parents(root, &target);
        }
    }
    if stash.exists() {
        fs::remove_dir_all(&stash).map_err(io)?;
    }
    for path in local.files.keys() {
        if let Some(id) = page_id(path) {
            if !PrivateSet::pages(&local.marks).in_pages(path) {
                local.marks.insert(id.to_string());
            }
        }
    }
    save_and_exclude(root, &local, ignored)
}

pub(crate) fn commit_merge(
    root: &Path,
    ignored: &[String],
    key: Option<&Key>,
) -> Result<(), String> {
    let mut local = load(root)?;
    let set = private_set(root, &local, ignored);
    write_exclude(root, &set)?;
    let files = set.files(root);
    if let Some(key) = key {
        let gone = update_blobs(root, &mut local, &files, key)?;
        save(root, &local)?;
        let public: Vec<String> = gone
            .iter()
            .filter(|p| abs_path(root, p).is_file())
            .cloned()
            .collect();
        let paths = [vec![VAULT_DIR.to_string()], public].concat();
        git::add(root, &paths)?;
        for path in &gone {
            local.files.remove(path);
        }
        save(root, &local)?;
    }
    untrack(root, &files)?;
    refuse_staged(root, &set)?;
    git::finish_merge(root)
}

pub fn decrypt(root: &Path, ignored: &[String], store: &dyn KeyStore) -> Result<(), String> {
    match key_for(root, store)? {
        Some(key) => sync_plaintext(root, ignored, &key),
        None => Ok(()),
    }
}

pub fn status(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
) -> Result<VaultStatus, String> {
    let Some(vault) = read_vault(root)? else {
        return Ok(VaultStatus::default());
    };
    if store.get(&vault.vault_id)?.is_none() {
        return Ok(VaultStatus {
            has_vault: true,
            locked_count: file_blobs(root)?.len(),
            ..VaultStatus::default()
        });
    }
    let marks = load(root)?.marks;
    let pages = PrivateSet::pages(&marks);
    let scan = paths::scan(root, ignored);
    let mut private_page_ids: Vec<String> = scan
        .files
        .into_iter()
        .chain(scan.bare_pages)
        .map(|(id, _)| id)
        .filter(|id| pages.has_page(id))
        .collect();
    private_page_ids.sort();
    Ok(VaultStatus {
        has_vault: true,
        unlocked: true,
        locked_count: 0,
        private_roots: marks.into_iter().collect(),
        private_page_ids,
    })
}

pub fn generate_key(root: &Path, store: &dyn KeyStore) -> Result<String, String> {
    if read_vault(root)?.is_some() {
        return Err("This workspace already has a key. Enter that key instead.".to_string());
    }
    if !git::is_git_repo(root) {
        git::git_init(root)?;
    }
    let key = Key::generate();
    let vault = VaultFile {
        version: 1,
        vault_id: new_id(),
        key_check: STANDARD.encode(seal(&key, KEY_CHECK_AAD, KEY_CHECK)),
    };
    store.set(&vault.vault_id, &key.text())?;
    let dir = vault_dir(root);
    fs::create_dir_all(&dir).map_err(io)?;
    let json = serde_json::to_string_pretty(&vault).map_err(|e| e.to_string())?;
    fs::write(root.join(VAULT_FILE), json).map_err(io)?;
    fs::write(dir.join(".gitattributes"), "*.enc binary\n").map_err(io)?;
    Ok(key.text())
}

pub fn enter_key(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
    text: &str,
) -> Result<(), String> {
    require_repo(root)?;
    let vault = read_vault(root)?
        .ok_or("This workspace has no private pages yet. Sync first, or generate a key.")?;
    let key = Key::parse(text)
        .ok_or("That is not a valid key. Paste the whole key, starting with aether-key-.")?;
    let check = STANDARD
        .decode(&vault.key_check)
        .map_err(|_| vault_file_damaged())?;
    if open(&key, KEY_CHECK_AAD, &check).ok().as_deref() != Some(KEY_CHECK) {
        return Err(
            "That key does not match this workspace's private pages. Copy the key from a device that has them, then paste it again."
                .to_string(),
        );
    }
    store.set(&vault.vault_id, &key.text())?;
    sync_plaintext(root, ignored, &key)
}

pub fn show_key(root: &Path, store: &dyn KeyStore) -> Result<String, String> {
    let vault = read_vault(root)?.ok_or("This workspace has no key yet. Generate one first.")?;
    store
        .get(&vault.vault_id)?
        .ok_or_else(|| "This device does not have the key. Enter it first.".to_string())
}

fn add_mark(marks: &mut BTreeSet<String>, id: &str) {
    if !marks.iter().any(|m| m == id || inside(id, m)) {
        marks.retain(|m| !inside(m, id));
        marks.insert(id.to_string());
    }
}

pub fn mark_private(root: &Path, ignored: &[String], ids: &[String]) -> Result<(), String> {
    if ids.is_empty() {
        return Ok(());
    }
    let mut local = load(root)?;
    for id in ids {
        add_mark(&mut local.marks, id);
    }
    save_and_exclude(root, &local, ignored)
}

pub fn set_private(
    root: &Path,
    ignored: &[String],
    store: &dyn KeyStore,
    ids: &[String],
    private: bool,
) -> Result<(), String> {
    require_repo(root)?;
    if key_for(root, store)?.is_none() {
        return Err("Generate or enter a key first.".to_string());
    }
    for id in ids {
        paths::abs_path_from_id(root, id)?;
    }
    let mut local = load(root)?;
    for id in ids.iter().filter(|id| !id.is_empty()) {
        if private {
            add_mark(&mut local.marks, id);
        } else if local.marks.iter().any(|m| inside(id, m)) {
            return Err(
                "This page is inside a private page. Make that page public first.".to_string(),
            );
        } else {
            local.marks.remove(id);
        }
    }
    save_and_exclude(root, &local, ignored)
}

pub fn follow_moves(root: &Path, ignored: &[String], moves: &[Move]) -> Result<(), String> {
    let mut local = load(root)?;
    if local.marks.is_empty() {
        return Ok(());
    }
    local.marks = local
        .marks
        .iter()
        .map(|m| paths::moved_id(m, moves))
        .collect();
    save_and_exclude(root, &local, ignored)
}

pub fn hold_assets(root: &Path, ignored: &[String]) -> Result<(), String> {
    let mut local = load(root)?;
    let unsealed: Vec<String> = private_set(root, &local, ignored)
        .assets
        .into_iter()
        .filter(|asset| !local.files.contains_key(asset) && !local.held_assets.contains(asset))
        .collect();
    if unsealed.is_empty() {
        return Ok(());
    }
    local.held_assets.extend(unsealed);
    save(root, &local)
}

pub fn prune_marks(root: &Path, ignored: &[String]) -> Result<(), String> {
    let mut local = load(root)?;
    let before = local.marks.len();
    local
        .marks
        .retain(|m| abs_path(root, &page_file(m)).is_file() || abs_path(root, m).is_dir());
    if local.marks.len() == before {
        return Ok(());
    }
    save_and_exclude(root, &local, ignored)
}
