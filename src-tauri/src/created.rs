use crate::paths::{self, Move, GIT_DIR};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub type Times = BTreeMap<String, i64>;

pub const MERGE_ATTRIBUTE: &str = "/.aether/created.tsv merge=union";

pub const TRACKED: &str = ".aether/created.tsv";

static WRITE: Mutex<()> = Mutex::new(());

pub fn path(root: &Path) -> PathBuf {
    root.join(TRACKED)
}

fn private_path(root: &Path) -> PathBuf {
    root.join(GIT_DIR).join("aether-created.tsv")
}

pub fn now() -> i64 {
    paths::unix_secs(Ok(std::time::SystemTime::now())).unwrap_or(0)
}

pub fn parse(text: &str) -> Times {
    let mut times = Times::new();
    for line in text.lines() {
        let Some((secs, id)) = line.split_once('\t') else {
            continue;
        };
        let (Ok(secs), false) = (secs.parse::<i64>(), id.is_empty()) else {
            continue;
        };
        times
            .entry(id.to_string())
            .and_modify(|kept| *kept = (*kept).min(secs))
            .or_insert(secs);
    }
    times
}

fn render(times: &Times) -> String {
    times
        .iter()
        .map(|(id, secs)| format!("{secs}\t{id}\n"))
        .collect()
}

fn read(file: &Path) -> Result<Times, String> {
    match std::fs::read_to_string(file) {
        Ok(text) => Ok(parse(&text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Times::new()),
        Err(e) => Err(format!(
            "Could not read {}: {e}. Check that you can read the workspace folder, then try again.",
            file.display()
        )),
    }
}

pub fn load(root: &Path) -> Times {
    let mut times = read(&path(root)).unwrap_or_default();
    for (id, secs) in read(&private_path(root)).unwrap_or_default() {
        times
            .entry(id)
            .and_modify(|kept| *kept = (*kept).min(secs))
            .or_insert(secs);
    }
    times
}

fn write_if_changed(file: &Path, times: &Times) -> Result<(), String> {
    let text = render(times);
    let current = std::fs::read_to_string(file).ok();
    if current.as_deref() == Some(text.as_str()) || (current.is_none() && times.is_empty()) {
        return Ok(());
    }
    let could_not = |e: std::io::Error| {
        format!(
            "Could not save when pages were created, in {}: {e}. Check that you can write to the workspace folder.",
            file.display()
        )
    };
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(could_not)?;
    }
    std::fs::write(file, text).map_err(could_not)
}

fn save(root: &Path, times: Times) -> Result<(), String> {
    let private_pages = crate::vault::private_pages(root)?;
    let (private, public): (Times, Times) = times
        .into_iter()
        .partition(|(id, _)| private_pages.has_page(id));
    if root.join(GIT_DIR).is_dir() {
        write_if_changed(&private_path(root), &private)?;
    }
    write_if_changed(&path(root), &public)
}

fn update(root: &Path, change: impl FnOnce(&mut Times)) -> Result<(), String> {
    let _write = WRITE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut times = read(&path(root))?;
    times.extend(read(&private_path(root))?);
    let before = times.clone();
    change(&mut times);
    if times == before {
        return Ok(());
    }
    save(root, times)
}

pub fn record(root: &Path, id: &str, secs: i64) -> Result<(), String> {
    update(root, |times| {
        times.entry(id.to_string()).or_insert(secs);
    })
}

pub fn follow_moves(root: &Path, moves: &[Move]) -> Result<(), String> {
    update(root, |times| {
        *times = std::mem::take(times)
            .into_iter()
            .map(|(id, secs)| (paths::moved_id(&id, moves), secs))
            .collect();
    })
}

pub fn forget_deleted(root: &Path, id: &str) -> Result<Times, String> {
    let under = format!("{id}/");
    let mut forgotten = Times::new();
    update(root, |times| {
        (forgotten, *times) = std::mem::take(times)
            .into_iter()
            .partition(|(page, _)| page == id || page.starts_with(&under));
    })?;
    Ok(forgotten)
}

pub fn remember(root: &Path, forgotten: &Times, moves: &[Move]) -> Result<(), String> {
    update(root, |times| {
        for (id, secs) in forgotten {
            times.insert(paths::moved_id(id, moves), *secs);
        }
    })
}

pub fn resplit_private(root: &Path) -> Result<(), String> {
    if !path(root).exists() && !private_path(root).exists() {
        return Ok(());
    }
    let _write = WRITE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut times = read(&path(root))?;
    times.extend(read(&private_path(root))?);
    save(root, times)
}

fn git_first_adds(root: &Path) -> HashMap<String, i64> {
    let mut added = HashMap::new();
    if cfg!(target_os = "android") || !crate::git::is_git_repo(root) {
        return added;
    }
    let args = [
        "-c",
        "core.quotepath=off",
        "log",
        "--diff-filter=A",
        "--no-renames",
        "--format=@%at",
        "--name-only",
    ];
    let Ok(out) = crate::git::run(root, &args) else {
        return added;
    };
    let mut at = None;
    for line in String::from_utf8_lossy(&out).lines() {
        if let Some(secs) = line.strip_prefix('@') {
            at = secs.parse::<i64>().ok();
        } else if let (Some(id), Some(secs)) = (paths::page_id(line), at) {
            added
                .entry(id.to_string())
                .and_modify(|kept: &mut i64| *kept = (*kept).min(secs))
                .or_insert(secs);
        }
    }
    added
}

pub fn birthtime(metadata: &std::fs::Metadata) -> Option<i64> {
    paths::unix_secs(metadata.created())
}

pub fn backfill(root: &Path, ignored: &[String]) -> Result<usize, String> {
    let known = load(root);
    let scan = paths::scan(root, ignored);
    let missing: Vec<(String, Option<i64>, i64)> = scan
        .files
        .iter()
        .chain(&scan.bare_pages)
        .filter(|(id, _)| !known.contains_key(id))
        .map(|(id, entry)| {
            let metadata = entry.metadata().ok();
            let born = metadata.as_ref().and_then(birthtime);
            let modified = metadata.as_ref().map(paths::modified_secs).unwrap_or(0);
            (id.clone(), born, modified)
        })
        .collect();
    if missing.is_empty() {
        return Ok(0);
    }
    let added = git_first_adds(root);
    let count = missing.len();
    update(root, |times| {
        for (id, born, modified) in missing {
            let first = [born, added.get(&id).copied()]
                .into_iter()
                .flatten()
                .min()
                .unwrap_or(modified);
            times.entry(id).or_insert(first);
        }
    })?;
    Ok(count)
}

pub fn ensure_union_merge(root: &Path) -> Result<(), String> {
    let info = root.join(GIT_DIR).join("info");
    if !root.join(GIT_DIR).is_dir() {
        return Ok(());
    }
    let file = info.join("attributes");
    let current = std::fs::read_to_string(&file).unwrap_or_default();
    if current.lines().any(|line| line.trim() == MERGE_ATTRIBUTE) {
        return Ok(());
    }
    let could_not = |e: std::io::Error| {
        format!("Could not set up merging for .aether/created.tsv in .git/info/attributes: {e}")
    };
    std::fs::create_dir_all(&info).map_err(could_not)?;
    let separator = if current.is_empty() || current.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    std::fs::write(&file, format!("{current}{separator}{MERGE_ATTRIBUTE}\n")).map_err(could_not)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::TestWorkspace;

    #[test]
    fn the_earliest_time_wins_when_a_merge_leaves_a_page_twice() {
        let times = parse("300\tPlan\n100\tHome\n200\tPlan\nnot a line\n\tNoTime\n50\t\n");

        assert_eq!(
            times,
            Times::from([("Home".into(), 100), ("Plan".into(), 200)])
        );
        assert_eq!(render(&times), "100\tHome\n200\tPlan\n");
    }

    #[test]
    fn a_created_page_keeps_its_time_through_renames_moves_and_deletes() {
        let workspace = TestWorkspace::new();
        let root = workspace.root();
        let page = crate::pages::create(
            root,
            &[],
            None,
            "Plan",
            "",
            &crate::pages::nothing_forbidden,
        )
        .expect("create");
        let child = crate::pages::create(
            root,
            &[],
            Some("Plan"),
            "Step",
            "",
            &crate::pages::nothing_forbidden,
        )
        .expect("create child");
        record(root, "Plan", 100).expect("record");
        let recorded = load(root);

        crate::pages::save(
            root,
            &[],
            "Plan",
            "# Roadmap\n",
            &crate::pages::nothing_forbidden,
        )
        .expect("rename");
        let renamed = load(root);
        crate::pages::delete(root, &[], "Roadmap/Step").expect("delete");
        let deleted = load(root);

        workspace.save_artifact("a_created_page_keeps_its_time_through_renames_moves_and_deletes");
        assert_eq!(page.id, "Plan");
        assert_eq!(child.id, "Plan/Step");
        assert!(recorded["Plan"] > 1_700_000_000, "{recorded:?}");
        assert_eq!(renamed.get("Roadmap"), recorded.get("Plan"));
        assert_eq!(renamed.get("Roadmap/Step"), recorded.get("Plan/Step"));
        assert!(!renamed.contains_key("Plan"));
        assert_eq!(deleted.keys().collect::<Vec<_>>(), ["Roadmap"]);
    }

    #[test]
    fn listed_pages_carry_their_recorded_created_time() {
        let workspace = TestWorkspace::new();
        workspace.write("Home.md", "# Home\n");
        workspace.write("Old.md", "# Old\n");
        workspace.write(".aether/created.tsv", "42\tOld\n");

        let listed = crate::pages::list(workspace.root(), &[]);
        let created = |id: &str| listed.iter().find(|p| p.id == id).expect(id).created;

        assert_eq!(created("Old"), 42);
        assert!(created("Home") > 1_700_000_000);
    }

    #[test]
    fn backfill_fills_only_pages_without_a_time_and_keeps_known_ones() {
        let workspace = TestWorkspace::new();
        workspace.write("Home.md", "# Home\n");
        workspace.write("Old.md", "# Old\n");
        workspace.write("Folder/Child.md", "# Child\n");
        workspace.write(".aether/created.tsv", "42\tOld\n");

        let filled = backfill(workspace.root(), &[]).expect("backfill");
        let again = backfill(workspace.root(), &[]).expect("again");
        let times = load(workspace.root());

        assert_eq!(filled, 3);
        assert_eq!(again, 0);
        assert_eq!(times["Old"], 42);
        assert!(times["Home"] > 1_700_000_000);
        assert!(times.contains_key("Folder") && times.contains_key("Folder/Child"));
    }
}
