use crate::paths::{self, Move, APP_DIR, GIT_DIR};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ThemeSettings {
    pub mode: String,
}

impl Default for ThemeSettings {
    fn default() -> Self {
        Self {
            mode: "system".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EditorFontSettings {
    pub base_font_family: Option<String>,
    pub base_font_size: Option<f32>,
    pub bold_weight: Option<i32>,
    pub line_height: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TextDirection {
    Auto,
    Ltr,
    Rtl,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Settings {
    pub theme: ThemeSettings,
    #[serde(rename = "editorFont")]
    pub editor_font: Option<EditorFontSettings>,
    #[serde(rename = "gitEnabled")]
    pub git_enabled: Option<bool>,
    #[serde(rename = "pinnedPageIds")]
    pub pinned_page_ids: Option<Vec<String>>,
    #[serde(rename = "pageOrder")]
    pub page_order: Option<BTreeMap<String, u32>>,
    #[serde(rename = "textDirection")]
    pub text_direction: Option<TextDirection>,
    #[serde(rename = "editorWidth")]
    pub editor_width: Option<String>,
    #[serde(rename = "defaultPageName")]
    pub default_page_name: Option<String>,
    #[serde(rename = "interfaceZoom")]
    pub interface_zoom: Option<f32>,
    #[serde(rename = "customEditorWidthPx")]
    pub custom_editor_width_px: Option<u32>,
    #[serde(rename = "sidebarWidthPx")]
    pub sidebar_width_px: Option<u32>,
    #[serde(rename = "ollamaModel")]
    pub ollama_model: Option<String>,
    #[serde(rename = "ignoredPatterns")]
    pub ignored_patterns: Option<Vec<String>>,
    #[serde(rename = "customColorsLight")]
    pub custom_colors_light: Option<HashMap<String, String>>,
    #[serde(rename = "customColorsDark")]
    pub custom_colors_dark: Option<HashMap<String, String>>,
    #[serde(flatten)]
    pub other: serde_json::Map<String, serde_json::Value>,
}

impl Settings {
    pub fn ignored_dirs(&self) -> Vec<String> {
        self.ignored_patterns
            .clone()
            .unwrap_or_else(paths::default_ignored_dirs)
    }

    pub fn git_is_enabled(&self, root: &Path) -> bool {
        self.git_enabled
            .unwrap_or_else(|| crate::git::is_git_repo(root))
    }
}

static WRITE: Mutex<()> = Mutex::new(());

pub fn path(root: &Path) -> PathBuf {
    root.join(APP_DIR).join("settings.json")
}

fn private_pins_path(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-pins.json")
}

fn private_order_path(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-page-order.json")
}

fn read_device_file<T: serde::de::DeserializeOwned + Default>(
    path: &Path,
    what: &str,
) -> Result<T, String> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(T::default()),
        Err(e) => {
            return Err(format!(
                "Could not read this device's {what}, in .git/{name}: {e}. Check that you can read the workspace folder, then try again."
            ))
        }
    };
    serde_json::from_str(&text).map_err(|e| {
        format!(
            "This device's {what}, in .git/{name}, are damaged ({e}). \
             Fix or delete that file, then try again."
        )
    })
}

fn private_pins(root: &Path) -> Result<Vec<String>, String> {
    read_device_file(&private_pins_path(root), "pinned private pages")
}

fn private_order(root: &Path) -> Result<BTreeMap<String, u32>, String> {
    read_device_file(
        &private_order_path(root),
        "sidebar positions of private pages",
    )
}

fn keep_private_pins(root: &Path, pinned: &[String]) -> Result<Vec<String>, String> {
    let private_pages = crate::vault::private_pages(root)?;
    let kept = private_pins(root)?;
    let (private, public): (Vec<String>, Vec<String>) = pinned
        .iter()
        .cloned()
        .partition(|id| private_pages.has_page(id));
    if kept != private {
        let text = serde_json::to_string(&private).map_err(|e| e.to_string())?;
        std::fs::write(private_pins_path(root), text).map_err(could_not_save)?;
    }
    Ok(public)
}

fn keep_private_order(
    root: &Path,
    order: &BTreeMap<String, u32>,
) -> Result<BTreeMap<String, u32>, String> {
    let private_pages = crate::vault::private_pages(root)?;
    let kept = private_order(root)?;
    let (private, public): (BTreeMap<_, _>, BTreeMap<_, _>) = order
        .iter()
        .map(|(id, rank)| (id.clone(), *rank))
        .partition(|(id, _)| private_pages.has_page(id));
    if kept != private {
        let text = serde_json::to_string(&private).map_err(|e| e.to_string())?;
        std::fs::write(private_order_path(root), text).map_err(could_not_save)?;
    }
    Ok(public)
}

fn read_file(root: &Path) -> Result<Option<Settings>, String> {
    let text = match std::fs::read_to_string(path(root)) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => {
            return Err(format!(
                "Could not read .aether/settings.json: {e}. Check that you can read the workspace folder, then try again."
            ))
        }
    };
    serde_json::from_str(&text).map(Some).map_err(|e| {
        format!(
            "Aether cannot read .aether/settings.json ({e}). \
             Fix or delete that file, then try again."
        )
    })
}

fn merge_private_pins(settings: &mut Settings, private: Vec<String>) {
    if private.is_empty() {
        return;
    }
    let pins = settings.pinned_page_ids.get_or_insert_with(Vec::new);
    for id in private {
        if !pins.contains(&id) {
            pins.push(id);
        }
    }
}

fn merge_private_order(settings: &mut Settings, private: BTreeMap<String, u32>) {
    if !private.is_empty() {
        settings
            .page_order
            .get_or_insert_with(BTreeMap::new)
            .extend(private);
    }
}

fn load_for_update(root: &Path) -> Result<Settings, String> {
    let mut settings = read_file(root)?.unwrap_or_default();
    merge_private_pins(&mut settings, private_pins(root)?);
    merge_private_order(&mut settings, private_order(root)?);
    Ok(settings)
}

pub fn load(root: &Path) -> Settings {
    let mut settings = read_file(root).ok().flatten().unwrap_or_default();
    merge_private_pins(&mut settings, private_pins(root).unwrap_or_default());
    merge_private_order(&mut settings, private_order(root).unwrap_or_default());
    settings
}

pub fn ignored_dirs(root: &Path) -> Vec<String> {
    read_file(root)
        .ok()
        .flatten()
        .unwrap_or_default()
        .ignored_dirs()
}

pub fn save(root: &Path, settings: &Settings) -> Result<(), String> {
    let mut settings = settings.clone();
    if let Some(pins) = &settings.pinned_page_ids {
        settings.pinned_page_ids = Some(keep_private_pins(root, pins)?);
    }
    if let Some(order) = &settings.page_order {
        settings.page_order = Some(keep_private_order(root, order)?);
    }
    let file = path(root);
    let dir = file.parent().expect("settings file has a folder");
    std::fs::create_dir_all(dir).map_err(could_not_save)?;
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    let temp = dir.join(format!(".settings.json.{}.tmp", std::process::id()));
    std::fs::write(&temp, text).map_err(could_not_save)?;
    std::fs::rename(&temp, &file).map_err(could_not_save)
}

fn could_not_save(e: std::io::Error) -> String {
    format!("Could not save the settings: {e}. Check that you can write to the workspace folder, then try again.")
}

pub fn update(root: &Path, change: impl FnOnce(&mut Settings)) -> Result<Settings, String> {
    let _write = WRITE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let before = load_for_update(root)?;
    let mut after = before.clone();
    change(&mut after);
    if !same(&before, &after) {
        save(root, &after)?;
    }
    Ok(after)
}

fn same(a: &Settings, b: &Settings) -> bool {
    serde_json::to_value(a).ok() == serde_json::to_value(b).ok()
}

pub fn patch(
    root: &Path,
    patch: serde_json::Map<String, serde_json::Value>,
) -> Result<Settings, String> {
    let mut failed = None;
    let settings = update(root, |settings| {
        let mut fields = match serde_json::to_value(&*settings) {
            Ok(serde_json::Value::Object(fields)) => fields,
            _ => unreachable!("settings serialize to an object"),
        };
        fields.extend(patch);
        match serde_json::from_value(serde_json::Value::Object(fields)) {
            Ok(patched) => *settings = patched,
            Err(e) => failed = Some(format!("Those settings are not valid: {e}")),
        }
    })?;
    failed.map_or(Ok(settings), Err)
}

pub fn set_pinned(root: &Path, id: &str, pinned: bool) -> Result<Settings, String> {
    update(root, |settings| {
        let pins = settings.pinned_page_ids.get_or_insert_with(Vec::new);
        if !pinned {
            pins.retain(|pin| pin != id);
        } else if !pins.iter().any(|pin| pin == id) {
            pins.push(id.to_string());
        }
    })
}

pub fn set_page_order(root: &Path, ids: &[String]) -> Result<Settings, String> {
    update(root, |settings| {
        let order = settings.page_order.get_or_insert_with(BTreeMap::new);
        for (rank, id) in (0..).zip(ids) {
            order.insert(id.clone(), rank);
        }
    })
}

pub fn follow_moves(root: &Path, moves: &[Move]) -> Result<(), String> {
    update(root, |settings| {
        if let Some(pins) = settings.pinned_page_ids.as_mut() {
            for pin in pins.iter_mut() {
                *pin = paths::moved_id(pin, moves);
            }
        }
        if let Some(order) = settings.page_order.take() {
            let followed = order.into_iter().filter_map(|(id, rank)| {
                let moved = paths::moved_id(&id, moves);
                let parent = paths::parent_of(&id);
                let same_parent = if parent.is_empty() {
                    paths::parent_of(&moved).is_empty()
                } else {
                    paths::moved_id(parent, moves) == paths::parent_of(&moved)
                };
                same_parent.then_some((moved, rank))
            });
            settings.page_order = Some(followed.collect());
        }
    })
    .map(drop)
}

pub fn forget_deleted(root: &Path, id: &str) -> Result<(), String> {
    let under = format!("{id}/");
    let gone = |page: &str| page == id || page.starts_with(&under);
    update(root, |settings| {
        if let Some(pins) = settings.pinned_page_ids.as_mut() {
            pins.retain(|pin| !gone(pin));
        }
        if let Some(order) = settings.page_order.as_mut() {
            order.retain(|page, _| !gone(page));
        }
    })
    .map(drop)
}

pub fn resplit_private(root: &Path) -> Result<(), String> {
    let _write = WRITE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if crate::vault::private_pages(root)?.is_empty()
        && !private_pins_path(root).exists()
        && !private_order_path(root).exists()
    {
        return Ok(());
    }
    let settings = load_for_update(root)?;
    if settings.pinned_page_ids.is_none() && settings.page_order.is_none() {
        return Ok(());
    }
    save(root, &settings)
}

pub fn reload(seen: &RwLock<Settings>, root: &Path) -> bool {
    if !matches!(read_file(root), Ok(Some(_))) {
        return false;
    }
    let fresh = load(root);
    let mut seen = seen.write().expect("settings write lock");
    if same(&seen, &fresh) {
        return false;
    }
    *seen = fresh;
    true
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn keys_this_version_does_not_know_survive_a_patch() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let root = dir.path();
        std::fs::create_dir_all(root.join(".aether")).expect("settings folder");
        let written = json!({"theme": {"mode": "dark"}, "futureKey": {"a": 1}});
        std::fs::write(super::path(root), written.to_string()).expect("write settings");

        let patch = json!({"interfaceZoom": 1.25});
        let patched = super::patch(root, patch.as_object().expect("object").clone());
        let saved: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(super::path(root)).expect("read"))
                .expect("json");

        assert!(patched.is_ok(), "{patched:?}");
        assert_eq!(saved["futureKey"], json!({"a": 1}));
        assert_eq!(saved["theme"]["mode"], "dark");
        assert_eq!(saved["interfaceZoom"], 1.25);
    }

    #[test]
    fn a_file_missing_fields_keeps_the_ones_it_has() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let root = dir.path();
        std::fs::create_dir_all(root.join(".aether")).expect("settings folder");
        for written in [
            json!({"pinnedPageIds": ["Home"], "interfaceZoom": 1.25}),
            json!({"theme": {}, "pinnedPageIds": ["Home"], "interfaceZoom": 1.25}),
        ] {
            std::fs::write(super::path(root), written.to_string()).expect("write settings");

            let loaded = super::load(root);
            let pinned = super::set_pinned(root, "Other", true);

            assert_eq!(loaded.theme.mode, "system");
            assert_eq!(loaded.pinned_page_ids, Some(vec!["Home".to_string()]));
            assert_eq!(loaded.interface_zoom, Some(1.25));
            let pinned = pinned.expect("pinned");
            assert_eq!(
                pinned.pinned_page_ids,
                Some(vec!["Home".into(), "Other".into()])
            );
            assert_eq!(pinned.interface_zoom, Some(1.25));
        }
    }
}
