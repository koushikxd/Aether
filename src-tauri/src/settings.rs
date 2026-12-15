use crate::paths::{self, Move, APP_DIR, GIT_DIR};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "BackendSettings"))]
pub struct Settings {
    #[serde(rename = "gitEnabled")]
    pub git_enabled: Option<bool>,
    #[serde(rename = "pinnedPageIds")]
    pub pinned_page_ids: Option<Vec<String>>,
    #[serde(rename = "pinnedAt")]
    pub pinned_at: Option<BTreeMap<String, i64>>,
    #[serde(rename = "pageOrder")]
    pub page_order: Option<BTreeMap<String, u32>>,
    #[serde(rename = "defaultPageName")]
    pub default_page_name: Option<String>,
    #[serde(rename = "ignoredPatterns")]
    pub ignored_patterns: Option<Vec<String>>,
    #[serde(flatten)]
    #[cfg_attr(test, ts(skip))]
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

fn private_pinned_at_path(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-pinned-at.json")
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

fn private_pinned_at(root: &Path) -> Result<BTreeMap<String, i64>, String> {
    read_device_file(
        &private_pinned_at_path(root),
        "dates private pages were pinned",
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

fn keep_private_map<V: Copy + PartialEq + Serialize>(
    root: &Path,
    map: &BTreeMap<String, V>,
    file: &Path,
    kept: BTreeMap<String, V>,
) -> Result<BTreeMap<String, V>, String> {
    let private_pages = crate::vault::private_pages(root)?;
    let (private, public): (BTreeMap<_, _>, BTreeMap<_, _>) = map
        .iter()
        .map(|(id, value)| (id.clone(), *value))
        .partition(|(id, _)| private_pages.has_page(id));
    if kept != private {
        let text = serde_json::to_string(&private).map_err(|e| e.to_string())?;
        std::fs::write(file, text).map_err(could_not_save)?;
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

fn merge_map<V>(map: &mut Option<BTreeMap<String, V>>, added: BTreeMap<String, V>) {
    if !added.is_empty() {
        map.get_or_insert_with(BTreeMap::new).extend(added);
    }
}

fn load_for_update(root: &Path) -> Result<Settings, String> {
    let mut settings = read_file(root)?.unwrap_or_default();
    merge_private_pins(&mut settings, private_pins(root)?);
    merge_map(&mut settings.page_order, private_order(root)?);
    merge_map(&mut settings.pinned_at, private_pinned_at(root)?);
    Ok(settings)
}

pub fn load(root: &Path) -> Settings {
    let mut settings = read_file(root).ok().flatten().unwrap_or_default();
    merge_private_pins(&mut settings, private_pins(root).unwrap_or_default());
    merge_map(
        &mut settings.page_order,
        private_order(root).unwrap_or_default(),
    );
    merge_map(
        &mut settings.pinned_at,
        private_pinned_at(root).unwrap_or_default(),
    );
    settings
}

pub fn check_readable(root: &Path) -> Result<(), String> {
    read_file(root).map(drop)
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
        let kept = private_order(root)?;
        settings.page_order = Some(keep_private_map(
            root,
            order,
            &private_order_path(root),
            kept,
        )?);
    }
    if let Some(pinned_at) = &settings.pinned_at {
        let kept = private_pinned_at(root)?;
        settings.pinned_at = Some(keep_private_map(
            root,
            pinned_at,
            &private_pinned_at_path(root),
            kept,
        )?);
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
        fields.retain(|_, value| !value.is_null());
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
        let pinned_at = settings.pinned_at.get_or_insert_with(BTreeMap::new);
        if !pinned {
            pins.retain(|pin| pin != id);
            pinned_at.remove(id);
        } else if !pins.iter().any(|pin| pin == id) {
            pins.push(id.to_string());
            pinned_at.insert(id.to_string(), crate::created::now());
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
        if let Some(pinned_at) = settings.pinned_at.take() {
            settings.pinned_at = Some(
                pinned_at
                    .into_iter()
                    .map(|(id, at)| (paths::moved_id(&id, moves), at))
                    .collect(),
            );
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

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Forgotten {
    pins: Vec<(usize, String)>,
    pinned_at: BTreeMap<String, i64>,
    page_order: BTreeMap<String, u32>,
}

fn take_gone<V>(
    map: &mut Option<BTreeMap<String, V>>,
    gone: impl Fn(&str) -> bool,
) -> BTreeMap<String, V> {
    let Some(map) = map else {
        return BTreeMap::new();
    };
    let (taken, kept) = std::mem::take(map)
        .into_iter()
        .partition(|(page, _)| gone(page));
    *map = kept;
    taken
}

pub fn forget_deleted(root: &Path, id: &str) -> Result<Forgotten, String> {
    let under = format!("{id}/");
    let gone = |page: &str| page == id || page.starts_with(&under);
    let mut forgotten = Forgotten::default();
    update(root, |settings| {
        if let Some(pins) = settings.pinned_page_ids.as_mut() {
            forgotten.pins = pins
                .iter()
                .cloned()
                .enumerate()
                .filter(|(_, pin)| gone(pin))
                .collect();
            pins.retain(|pin| !gone(pin));
        }
        forgotten.pinned_at = take_gone(&mut settings.pinned_at, gone);
        forgotten.page_order = take_gone(&mut settings.page_order, gone);
    })?;
    Ok(forgotten)
}

pub fn remember(root: &Path, forgotten: &Forgotten, moves: &[Move]) -> Result<(), String> {
    let moved = |id: &String| paths::moved_id(id, moves);
    update(root, |settings| {
        for (at, pin) in &forgotten.pins {
            let pins = settings.pinned_page_ids.get_or_insert_with(Vec::new);
            pins.insert((*at).min(pins.len()), moved(pin));
        }
        merge_map(
            &mut settings.pinned_at,
            forgotten
                .pinned_at
                .iter()
                .map(|(id, at)| (moved(id), *at))
                .collect(),
        );
        merge_map(
            &mut settings.page_order,
            forgotten
                .page_order
                .iter()
                .map(|(id, rank)| (moved(id), *rank))
                .collect(),
        );
    })
    .map(drop)
}

pub fn resplit_private(root: &Path) -> Result<(), String> {
    crate::created::resplit_private(root)?;
    let _write = WRITE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if crate::vault::private_pages(root)?.is_empty()
        && !private_pins_path(root).exists()
        && !private_order_path(root).exists()
        && !private_pinned_at_path(root).exists()
    {
        return Ok(());
    }
    let settings = load_for_update(root)?;
    if settings.pinned_page_ids.is_none()
        && settings.page_order.is_none()
        && settings.pinned_at.is_none()
    {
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
    fn a_settings_file_that_is_not_json_is_named_and_left_alone() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let root = dir.path();
        std::fs::create_dir_all(root.join(".aether")).expect("settings folder");
        std::fs::write(super::path(root), "{ not json").expect("write settings");

        let pinned = super::set_pinned(root, "Home", true);

        let error = pinned.expect_err("refused");
        assert!(
            error.starts_with("Aether cannot read .aether/settings.json (")
                && error.ends_with("Fix or delete that file, then try again."),
            "{error}"
        );
        assert_eq!(
            std::fs::read_to_string(super::path(root)).expect("read"),
            "{ not json"
        );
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

            assert_eq!(loaded.pinned_page_ids, Some(vec!["Home".to_string()]));
            assert_eq!(loaded.other["interfaceZoom"], 1.25);
            let pinned = pinned.expect("pinned");
            assert_eq!(
                pinned.pinned_page_ids,
                Some(vec!["Home".into(), "Other".into()])
            );
            assert_eq!(pinned.other["interfaceZoom"], 1.25);
        }
    }
}
