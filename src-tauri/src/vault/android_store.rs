//! The vault key store on Android, where keyring 4 has none: keyring-core
//! entries in the app's SharedPreferences, encrypted with a key in the
//! Android Keystore.

use super::{keychain_error, KeyStore, SERVICE};
use android_native_keyring_store::Store;
use keyring_core::api::CredentialStoreApi;
use keyring_core::{Entry, Error};

pub struct AndroidKeyStore;

fn entry(id: &str) -> Result<Entry, String> {
    Store::new()
        .and_then(|store| store.build(SERVICE, id, None))
        .map_err(keychain_error)
}

impl KeyStore for AndroidKeyStore {
    fn get(&self, vault_id: &str) -> Result<Option<String>, String> {
        match entry(vault_id)?.get_password() {
            Ok(key) => Ok(Some(key)),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(keychain_error(e)),
        }
    }

    fn set(&self, vault_id: &str, key: &str) -> Result<(), String> {
        entry(vault_id)?.set_password(key).map_err(keychain_error)
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        match entry(id)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(keychain_error(e)),
        }
    }
}
