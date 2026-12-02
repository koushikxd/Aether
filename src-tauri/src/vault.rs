//! Private pages. Their plaintext stays on disk, excluded from git through
//! `.git/info/exclude`, and only encrypted blobs in `.aether/vault/` are
//! committed. Local state (the marks and a per-file cache) lives in
//! `.git/aether-vault.json`, which is never committed.

use crate::git::{self, conflict_markers, GitResult};
use crate::paths::{
    self, abs_path, id_or_path, in_assets, page_file, page_id, Move, APP_DIR, ASSETS_DIR, GIT_DIR,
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
use std::sync::Arc;
use walkdir::WalkDir;

#[cfg(target_os = "android")]
pub mod android_store;

const SERVICE: &str = "app.aether.vault";
const KEY_PREFIX: &str = "aether-key-";
const KEY_CHECK: &[u8] = b"aether-key-check";
const KEY_CHECK_AAD: &str = "keyCheck";
const NONCE_LEN: usize = 24;
const BLOCK_BEGIN: &str = "# aether-private-begin";
const BLOCK_END: &str = "# aether-private-end";
const HOOK_MARKER: &str = "# aether-private-pages";
/// Refuses a commit made outside the app whose index holds a private file.
/// The hook runs at the top of the work tree, where `ls-files` lists all of
/// the index. Only the patterns of the Aether block are passed, so a
/// `.gitignore` negation does not hide a staged private file.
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

/// With the key already checked, a blob fails to open only when its bytes or name changed.
const DAMAGED: &str = "A private page could not be decrypted: its encrypted copy in .aether/vault is damaged or was changed outside Aether.";

const FILES: &str = "files";
const ROOTS: &str = "roots";

/// Where the key of each vault is kept, by vault id.
pub trait KeyStore: Send + Sync {
    fn get(&self, vault_id: &str) -> Result<Option<String>, String>;
    fn set(&self, vault_id: &str, key: &str) -> Result<(), String>;
    /// Removes the entry `id`. Ok when there is none.
    fn delete(&self, id: &str) -> Result<(), String>;
}

pub struct OsKeyStore;

fn keychain_error(e: keyring::Error) -> String {
    format!(
        "Could not use the system keychain: {e}. Unlock the keychain or allow Aether to use it, then try again."
    )
}

impl KeyStore for OsKeyStore {
    fn get(&self, vault_id: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(SERVICE, vault_id).map_err(keychain_error)?;
        match entry.get_password() {
            Ok(key) => Ok(Some(key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(keychain_error(e)),
        }
    }

    fn set(&self, vault_id: &str, key: &str) -> Result<(), String> {
        keyring::Entry::new(SERVICE, vault_id)
            .and_then(|entry| entry.set_password(key))
            .map_err(keychain_error)
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        match keyring::Entry::new(SERVICE, id).and_then(|entry| entry.delete_credential()) {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(keychain_error(e)),
        }
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct MemoryKeyStore(std::sync::Mutex<std::collections::HashMap<String, String>>);

#[cfg(test)]
impl KeyStore for MemoryKeyStore {
    fn get(&self, vault_id: &str) -> Result<Option<String>, String> {
        Ok(self
            .0
            .lock()
            .expect("key store lock")
            .get(vault_id)
            .cloned())
    }

    fn set(&self, vault_id: &str, key: &str) -> Result<(), String> {
        self.0
            .lock()
            .expect("key store lock")
            .insert(vault_id.to_string(), key.to_string());
        Ok(())
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        self.0.lock().expect("key store lock").remove(id);
        Ok(())
    }
}

pub fn default_store() -> Arc<dyn KeyStore> {
    #[cfg(test)]
    return Arc::new(MemoryKeyStore::default());
    #[cfg(not(test))]
    Arc::new(OsKeyStore)
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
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

/// Encrypts `plaintext` with a random nonce, bound to `aad` (the blob's name),
/// as `nonce || ciphertext`.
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

/// Lossy, unlike `paths::rel_path`: a private file whose name is not UTF-8
/// still counts, so the commit fails on it instead of leaving it tracked.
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
    root.join(APP_DIR).join("vault")
}

/// A blob's name, `files/<id>` or `roots/<id>`, which is also its associated data.
fn blob_name(kind: &str, id: &str) -> String {
    format!("{kind}/{id}")
}

/// The path of a file blob relative to the workspace, as git shows it.
pub fn file_blob_path(id: &str) -> String {
    format!(".aether/vault/{FILES}/{id}.enc")
}

pub fn file_blob_id(path: &str) -> Option<String> {
    let id = path
        .strip_prefix(".aether/vault/files/")?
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

const VAULT_FILE_DAMAGED: &str = "This workspace's private pages file, .aether/vault/vault.json, is damaged. Restore it from Git, then try again.";

fn read_vault(root: &Path) -> Result<Option<VaultFile>, String> {
    match fs::read_to_string(vault_dir(root).join("vault.json")) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|_| VAULT_FILE_DAMAGED.to_string()),
        Err(_) => Ok(None),
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Local {
    /// The page ids marked private on this device.
    marks: BTreeSet<String>,
    /// Root blobs as of the last commit or sync, by blob id.
    roots: BTreeMap<String, CachedRoot>,
    /// Private files as of the last commit or sync, by plaintext path.
    files: BTreeMap<String, CachedFile>,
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
    /// Hash of the plaintext.
    hash: String,
    /// Hash of the encrypted blob, to notice blobs that a pull changed.
    blob_hash: String,
}

/// This device's private pages state (marks and the per-file cache), which
/// is never committed. A folder that has one is a workspace with private pages.
pub fn state_file(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-vault.json")
}

fn load(root: &Path) -> Result<Local, String> {
    match fs::read_to_string(state_file(root)) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|_| {
                "This device's private pages state, in .git/aether-vault.json, is damaged. Restore it from a backup, then try again.".to_string()
            }),
        // No store: no marks yet, or `.git` is a worktree or submodule pointer file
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

/// Where private plaintext waits while `pull` runs.
fn stash_dir(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-stash")
}

/// Whether `file`, gone from the workspace, waits in the stash for a pull to end.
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

/// The files that are private: marked pages, everything in their sub-page
/// folders, and assets that only private pages use.
#[derive(Default)]
pub struct PrivateSet {
    roots: BTreeSet<String>,
    assets: BTreeSet<String>,
    /// Public pages that link to a private file, which would expose its path.
    linked_from_public: BTreeSet<String>,
}

impl PrivateSet {
    pub fn is_empty(&self) -> bool {
        self.roots.is_empty()
    }

    /// The marked pages and their sub-pages, without the assets.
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

    /// Whether page `id` is a marked page or one of their sub-pages.
    pub fn has_page(&self, id: &str) -> bool {
        self.in_pages(&page_file(id))
    }

    pub fn contains_dir(&self, dir: &str) -> bool {
        self.roots.iter().any(|r| dir == r || inside(dir, r))
    }

    /// Whether file `path` is private, or reached through a symlink, which
    /// could lead to a private page here or in another workspace.
    pub fn hides(&self, root: &Path, path: &str) -> bool {
        self.contains(path) || through_symlink(root, path)
    }

    /// Whether page `id` is private, as a page or as a folder of sub-pages,
    /// or is reached through a symlink.
    pub fn hides_page(&self, root: &Path, id: &str) -> bool {
        self.contains_dir(id) || self.hides(root, &page_file(id)) || through_symlink(root, id)
    }

    /// Whether public page `path` (`<id>.md`) links to a private page, by a
    /// relative link or a `[[Title]]` wikilink.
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
            // Every file, in hidden folders too: the whole folder is private.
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

/// The page files to read for links and titles. Unlike `paths::page_files`,
/// symlinked pages count: what a private one links to stays private.
fn page_files(root: &Path, ignored: &[String]) -> Vec<String> {
    paths::walk(root, ignored, |_| true)
        .flatten()
        .filter_map(|e| paths::id_from_abs_path(root, e.path(), ignored))
        .map(|id| page_file(&id))
        .collect()
}

fn wikilinks(markdown: &str) -> Vec<String> {
    markdown
        .split("[[")
        .skip(1)
        .filter_map(|rest| rest.split_once("]]"))
        .map(|(title, _)| title)
        .filter(|title| !title.is_empty() && !title.contains(']'))
        .map(str::to_lowercase)
        .collect()
}

fn private_set(root: &Path, local: &Local, ignored: &[String]) -> PrivateSet {
    let mut set = PrivateSet::pages(&local.marks);
    if local.marks.is_empty() && local.files.is_empty() {
        return set;
    }
    // An asset stays private once encrypted, until a public page uses it.
    let mut private: BTreeSet<String> = local
        .files
        .keys()
        .filter(|p| in_assets(p))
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
            // The editor inserts wikilinks by shown title; people may type the heading as written.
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

/// The marked pages and their sub-pages, without reading any page.
pub fn private_pages(root: &Path) -> Result<PrivateSet, String> {
    Ok(PrivateSet::pages(&load(root)?.marks))
}

/// Escapes the characters that gitignore patterns treat as wildcards.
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
    let current = fs::read_to_string(&path).unwrap_or_default();
    let mut text = String::new();
    let mut in_block = false;
    for line in current.lines() {
        match line {
            BLOCK_BEGIN => in_block = true,
            BLOCK_END => in_block = false,
            _ if !in_block => {
                text.push_str(line);
                text.push('\n');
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
        text.push_str(&format!(
            "{BLOCK_BEGIN}\n{}\n{BLOCK_END}\n",
            patterns.join("\n")
        ));
    }
    if text == current {
        return Ok(());
    }
    fs::create_dir_all(path.parent().expect("exclude has a parent")).map_err(io)?;
    fs::write(path, text).map_err(io)
}

/// Writes `hook()` as the pre-commit and pre-merge-commit hooks. Leaves alone a hook that is not
/// Aether's, and skips when `core.hooksPath` makes git ignore `.git/hooks`.
fn install_hook(root: &Path) -> Result<(), String> {
    let hook = hook();
    // A terminal `git merge` that commits runs `pre-merge-commit`, not `pre-commit`.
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
    // Excluded files that git tracks still get staged. A merge keeps its
    // conflicts for the editor; `commit_merge` untracks then.
    if git::merge_in_progress(root) {
        return Ok(());
    }
    untrack(root, &set.files(root))
}

/// Updates the exclude block when a private page that uses assets is saved,
/// so an asset it just started using stays out of a commit from the terminal.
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

/// `git rm --cached` for the private files git still tracks, such as a page
/// that was public before, or one a `.gitignore` negation let `git add` stage.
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

/// Deletes private file `path`, whose blob is gone.
pub fn remove_private(root: &Path, path: &str) -> Result<(), String> {
    let target = abs_path(root, path);
    if target.is_file() {
        fs::remove_file(&target).map_err(io)?;
    }
    let mut local = load(root)?;
    local.files.remove(path);
    save(root, &local)
}

/// Brings the blobs up to date with the private plaintext, before a commit.
/// Unchanged files keep their blobs byte for byte. Returns the private set,
/// for `refuse_staged`, and the private files, for `untrack` once the commit
/// has staged: none without the key.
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
    // The `git add -A` of the commit stages the files no longer private.
    for path in update_blobs(root, &mut local, &files, &key)? {
        local.files.remove(&path);
    }
    write_exclude(root, &set)?;
    save(root, &local)?;
    Ok((set, files))
}

pub const PRIVATE_STAGED: &str =
    "Private pages are staged to be committed without encryption. Enter this workspace's key, then commit again.";

/// The pre-commit hook's check, made in Rust because libgit2 runs no hooks:
/// no file of the private set may be in the index when the commit is made.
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

/// The private page ids and file paths this device knows, to keep them out
/// of messages for agents.
pub fn private_names(root: &Path, ignored: &[String]) -> Result<BTreeSet<String>, String> {
    let local = load(root)?;
    let mut names = private_set(root, &local, ignored).files(root);
    names.extend(local.files.into_keys());
    names.extend(local.marks);
    Ok(names)
}

/// Encrypts the private `files` that changed into their blobs, deletes the
/// blobs of files no longer private, and writes the root blobs of new marks.
/// Returns the paths no longer private, whose cache entries the caller drops.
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
    let gone: Vec<String> = local
        .files
        .keys()
        .filter(|p| !files.contains(*p))
        .cloned()
        .collect();
    for path in &gone {
        if let Some(c) = local.files.get(path) {
            let _ = fs::remove_file(blob_file(root, FILES, &c.blob));
        }
    }
    let mut rooted = BTreeSet::new();
    local.roots.retain(|id, r| {
        let keep = local.marks.contains(&r.path);
        if keep {
            rooted.insert(r.path.clone());
        } else {
            let _ = fs::remove_file(blob_file(root, ROOTS, id));
        }
        keep
    });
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

/// Private changes git cannot see: edited, new or removed private files and
/// changed marks since the last commit.
pub fn pending_count(root: &Path, ignored: &[String]) -> usize {
    let Ok(local) = load(root) else {
        return 0;
    };
    if local.marks.is_empty() && local.files.is_empty() && local.roots.is_empty() {
        return 0;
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
    edited + removed + rooted.symmetric_difference(&marks).count()
}

fn remove_empty_parents(root: &Path, file: &Path) {
    let assets = root.join(ASSETS_DIR);
    for dir in file.ancestors().skip(1) {
        if dir == root || dir == assets || fs::remove_dir(dir).is_err() {
            break;
        }
    }
}

/// Moves the private plaintext out of the way of `git pull`, which would
/// refuse to overwrite it with a file another device made public.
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

/// Moves stashed file `path` back. A file saved here while the pull ran is
/// newer than the stashed one, which is dropped.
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

/// Moves every stashed file back, after a pull that failed before
/// `sync_plaintext` could. Their paths are still in the exclude block.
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

/// Brings the private plaintext and marks up to date with the blobs: after
/// a pull, when a workspace opens, and when a key is entered. Local edits since
/// the last commit are kept.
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
    // Blobs this device knows come first, so they keep their paths when a
    // new blob claims the same one.
    let (old, new): (Vec<_>, Vec<_>) = files.iter().partition(|(id, _)| known.contains_key(*id));
    let unchanged = |id: &String, blob_hash: &String| {
        known
            .get(id)
            .and_then(|path| local.files.get(path))
            .is_some_and(|c| &c.blob_hash == blob_hash)
    };
    // Every changed blob opens before any plaintext is written, so a damaged
    // one leaves no plaintext behind without its exclusion.
    let mut opened = BTreeMap::new();
    for (id, blob) in &files {
        if !unchanged(id, &sha(blob)) {
            opened.insert(id.clone(), open_file_blob(key, id, blob)?);
        }
    }
    // Excluded before any write or unstash, so a failure leaves none unexcluded.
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
        // An edit made here since the last commit stays, and that commit
        // will encrypt it over this blob. When the blob changed too, as after
        // a pull from the terminal, a page keeps both versions.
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
    // A merge can drop a page's mark and keep its file blob. The page stays private.
    for path in local.files.keys() {
        if let Some(id) = page_id(path) {
            if !PrivateSet::pages(&local.marks).in_pages(path) {
                local.marks.insert(id.to_string());
            }
        }
    }
    save_and_exclude(root, &local, ignored)
}

/// Commits the merge in progress without the private files, which a
/// resolution or the other clone may have staged, and with their blobs.
/// `git::sync` calls it after `sync_plaintext` for a pull, before it to
/// finish a merge.
pub(crate) fn commit_merge(
    root: &Path,
    ignored: &[String],
    key: Option<&Key>,
) -> Result<(), String> {
    let mut local = load(root)?;
    // From the resolved pages, so a file they made public can be staged.
    let set = private_set(root, &local, ignored);
    write_exclude(root, &set)?;
    let files = set.files(root);
    if let Some(key) = key {
        let gone = update_blobs(root, &mut local, &files, key)?;
        // Saved before staging, so a retry reuses the new blob ids and still
        // finds the files no longer private.
        save(root, &local)?;
        let public: Vec<String> = gone
            .iter()
            .filter(|p| abs_path(root, p).is_file())
            .cloned()
            .collect();
        // A file no longer private goes in as its public copy, replacing its blob.
        let paths = [vec![".aether/vault".to_string()], public].concat();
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
    // A keychain that cannot be read counts as locked; entering the key shows its error.
    if store.get(&vault.vault_id).unwrap_or_default().is_none() {
        return Ok(VaultStatus {
            has_vault: true,
            locked_count: file_blobs(root)?.len(),
            ..VaultStatus::default()
        });
    }
    let marks = load(root)?.marks;
    let pages = PrivateSet::pages(&marks);
    // The pages the sidebar lists, bare pages too.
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
    fs::write(dir.join("vault.json"), json).map_err(io)?;
    // Blobs never merge as text.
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
        .map_err(|_| VAULT_FILE_DAMAGED)?;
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

/// Marks or unmarks page ids as private pages. Marking a page drops the
/// marks of its sub-pages; a sub-page of a private page cannot be unmarked.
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
            if !local.marks.iter().any(|m| m == id || inside(id, m)) {
                local.marks.retain(|m| !inside(m, id));
                local.marks.insert(id.clone());
            }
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

pub fn prune_marks(root: &Path, ignored: &[String]) -> Result<(), String> {
    let mut local = load(root)?;
    let before = local.marks.len();
    // A bare page is its folder: its sub-pages stay private without the page file.
    local
        .marks
        .retain(|m| abs_path(root, &page_file(m)).is_file() || abs_path(root, m).is_dir());
    if local.marks.len() == before {
        return Ok(());
    }
    save_and_exclude(root, &local, ignored)
}
