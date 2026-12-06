use std::path::PathBuf;

pub const IDENTIFIER: &str = "com.aether.app";

pub fn data() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join(IDENTIFIER))
}

pub fn local_data() -> Option<PathBuf> {
    dirs::data_local_dir().map(|dir| dir.join(IDENTIFIER))
}
