//! The vault key store on desktop: one file per vault id in the app's data
//! folder, readable only by the user. Private pages are plaintext on this
//! disk already, so the OS keychain guarded little more, and macOS asked for
//! the login password on every read after each update.

use super::KeyStore;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::PathBuf;

pub struct FileKeyStore {
    /// None when the OS reports no data folder.
    dir: Option<PathBuf>,
}

impl FileKeyStore {
    pub fn new(dir: Option<PathBuf>) -> Self {
        Self { dir }
    }

    /// The file of `id`. Ids are hex vault ids or "git-token"; anything else
    /// could name a path outside the folder, since `vault.json` is committed.
    fn path(&self, id: &str) -> Result<PathBuf, String> {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(format!("The private pages id \"{id}\" in .aether/vault.json is not valid. Restore that file from git history."));
        }
        let dir = self.dir.as_ref().ok_or(
            "Could not find this device's app data folder to keep the private pages key in. Check that your home folder is set.",
        )?;
        Ok(dir.join(id))
    }
}

fn key_file_error(e: std::io::Error) -> String {
    format!("Could not use the private pages key file: {e}. Check that you can write to Aether's app data folder, then try again.")
}

impl KeyStore for FileKeyStore {
    fn get(&self, vault_id: &str) -> Result<Option<String>, String> {
        match fs::read_to_string(self.path(vault_id)?) {
            Ok(key) => Ok(Some(key)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(key_file_error(e)),
        }
    }

    fn set(&self, vault_id: &str, key: &str) -> Result<(), String> {
        let path = self.path(vault_id)?;
        let dir = path.parent().expect("a key file has a folder");
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true);
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
        builder.create(dir).map_err(key_file_error)?;

        // Written beside it, then renamed over it, so a crash never leaves half a key
        let tmp = path.with_extension("tmp");
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&tmp).map_err(key_file_error)?;
        file.write_all(key.as_bytes())
            .and_then(|()| file.sync_all())
            .and_then(|()| fs::rename(&tmp, &path))
            .map_err(key_file_error)
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        match fs::remove_file(self.path(id)?) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(key_file_error(e)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    const KEY: &str = "aether-key-abc";

    fn store() -> (TempDir, FileKeyStore) {
        let tmp = TempDir::new().expect("temp dir");
        let store = FileKeyStore::new(Some(tmp.path().join("vault-keys")));
        (tmp, store)
    }

    #[test]
    fn a_vault_without_a_key_file_has_no_key() {
        let (_tmp, store) = store();
        assert_eq!(store.get("0a1b").unwrap(), None);
    }

    #[test]
    fn a_set_key_reads_back_and_a_second_set_replaces_it() {
        let (_tmp, store) = store();
        store.set("0a1b", KEY).unwrap();
        assert_eq!(store.get("0a1b").unwrap().as_deref(), Some(KEY));
        store.set("0a1b", "aether-key-new").unwrap();
        assert_eq!(
            store.get("0a1b").unwrap().as_deref(),
            Some("aether-key-new")
        );
        assert_eq!(store.get("ffff").unwrap(), None);
    }

    #[test]
    fn delete_removes_the_key_and_is_ok_when_there_is_none() {
        let (_tmp, store) = store();
        store.set("0a1b", KEY).unwrap();
        store.delete("0a1b").unwrap();
        assert_eq!(store.get("0a1b").unwrap(), None);
        store.delete("0a1b").unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn only_the_user_can_read_the_key_file_or_list_its_folder() {
        use std::os::unix::fs::PermissionsExt;
        let (tmp, store) = store();
        store.set("0a1b", KEY).unwrap();
        let mode = |p: PathBuf| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(tmp.path().join("vault-keys")), 0o700);
        assert_eq!(mode(tmp.path().join("vault-keys/0a1b")), 0o600);
    }

    #[test]
    fn an_id_that_is_not_a_plain_name_is_refused_and_writes_nothing() {
        // vault.json is committed, so its id may come from anyone with push access
        let (tmp, store) = store();
        for id in ["../escape", "a/b", "..", "", "a\\b"] {
            assert!(store.set(id, KEY).is_err(), "{id:?} was accepted");
            assert!(store.get(id).is_err(), "{id:?} was read");
            assert!(store.delete(id).is_err(), "{id:?} was deleted");
        }
        assert!(!tmp.path().join("escape").exists());
        assert!(!tmp.path().join("vault-keys").exists());
    }

    #[test]
    fn without_a_data_folder_every_call_explains_itself() {
        let store = FileKeyStore::new(None);
        let err = store.set("0a1b", KEY).unwrap_err();
        assert!(err.contains("app data folder"), "{err}");
        assert!(store.get("0a1b").is_err());
    }
}
