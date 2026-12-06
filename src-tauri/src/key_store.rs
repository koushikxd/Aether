#[cfg(target_os = "android")]
pub mod android;
#[cfg(not(target_os = "android"))]
pub mod file;

pub trait KeyStore: Send + Sync {
    fn get(&self, vault_id: &str) -> Result<Option<String>, String>;
    fn set(&self, vault_id: &str, key: &str) -> Result<(), String>;
    fn delete(&self, id: &str) -> Result<(), String>;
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

#[cfg(test)]
pub fn default_store() -> std::sync::Arc<dyn KeyStore> {
    std::sync::Arc::new(MemoryKeyStore::default())
}
