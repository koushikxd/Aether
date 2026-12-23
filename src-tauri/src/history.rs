use crate::paths::{self, Move};
use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

const VISITS_KEPT: usize = 10;
const QUERIES_KEPT: usize = 500;
const DAY: i64 = 24 * 60 * 60;
const FRECENCY_CEILING: f64 = 1000.0;

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
pub struct Visits {
    pub count: u32,
    pub recent: Vec<i64>,
}

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
pub struct History {
    pub pages: BTreeMap<String, Visits>,
    pub queries: BTreeMap<String, BTreeMap<String, u32>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct RankedPage {
    pub id: String,
    pub title: String,
    pub preview: String,
}

pub struct Titled<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub preview: &'a str,
    pub modified: i64,
    pub pinned: bool,
}

fn age_weight(age: i64) -> f64 {
    match age / DAY {
        0..=3 => 100.0,
        4..=14 => 70.0,
        15..=31 => 50.0,
        32..=90 => 30.0,
        _ => 10.0,
    }
}

fn normalized(query: &str) -> String {
    query.trim().to_lowercase()
}

impl History {
    pub fn record(&mut self, id: &str, query: Option<&str>, now: i64) {
        let visits = self.pages.entry(id.to_string()).or_default();
        visits.count += 1;
        visits.recent.push(now);
        let extra = visits.recent.len().saturating_sub(VISITS_KEPT);
        visits.recent.drain(..extra);
        let Some(query) = query.map(normalized).filter(|q| !q.is_empty()) else {
            return;
        };
        if !self.queries.contains_key(&query) && self.queries.len() >= QUERIES_KEPT {
            return;
        }
        *self
            .queries
            .entry(query)
            .or_default()
            .entry(id.to_string())
            .or_default() += 1;
    }

    pub fn frecency(&self, id: &str, now: i64) -> f64 {
        let Some(visits) = self.pages.get(id).filter(|v| !v.recent.is_empty()) else {
            return 0.0;
        };
        let sampled: f64 = visits.recent.iter().map(|at| age_weight(now - at)).sum();
        visits.count as f64 * sampled / visits.recent.len() as f64
    }

    pub fn picked(&self, query: &str, id: &str) -> bool {
        self.picks(&normalized(query), id) > 0
    }

    fn picks(&self, query: &str, id: &str) -> u32 {
        self.queries
            .range(query.to_string()..)
            .take_while(|(typed, _)| typed.starts_with(query))
            .filter_map(|(_, picked)| picked.get(id))
            .sum()
    }

    pub fn follow_moves(&mut self, moves: &[Move]) {
        self.pages = std::mem::take(&mut self.pages)
            .into_iter()
            .map(|(id, visits)| (paths::moved_id(&id, moves), visits))
            .collect();
        for picked in self.queries.values_mut() {
            *picked = std::mem::take(picked)
                .into_iter()
                .map(|(id, n)| (paths::moved_id(&id, moves), n))
                .collect();
        }
    }

    pub fn forget(&mut self, deleted: &[String]) {
        let gone = |id: &String| deleted.contains(id);
        self.pages.retain(|id, _| !gone(id));
        for picked in self.queries.values_mut() {
            picked.retain(|id, _| !gone(id));
        }
        self.queries.retain(|_, picked| !picked.is_empty());
    }

    pub fn rank(&self, pages: &[Titled], query: &str, now: i64, limit: usize) -> Vec<RankedPage> {
        self.best(pages, query, now, limit)
            .into_iter()
            .map(|page| RankedPage {
                id: page.id.to_string(),
                title: page.title.to_string(),
                preview: page.preview.to_string(),
            })
            .collect()
    }

    pub fn best<'p, 'a>(
        &self,
        pages: &'p [Titled<'a>],
        query: &str,
        now: i64,
        limit: usize,
    ) -> Vec<&'p Titled<'a>> {
        let query = normalized(query);
        let frecency = |id: &str| {
            let f = self.frecency(id, now);
            ((1.0 + f).ln() / (1.0 + FRECENCY_CEILING).ln()).min(1.0)
        };
        let mut scored: Vec<(f64, &Titled)> = if query.is_empty() {
            pages
                .iter()
                .map(|page| (self.frecency(page.id, now), page))
                .filter(|(score, _)| *score > 0.0)
                .collect()
        } else {
            let pattern = Pattern::parse(&query, CaseMatching::Ignore, Normalization::Smart);
            let mut matcher = Matcher::new(Config::DEFAULT);
            let mut buf = Vec::new();
            pages
                .iter()
                .filter_map(|page| {
                    let fuzzy = pattern.score(Utf32Str::new(page.title, &mut buf), &mut matcher)?;
                    let picked = (self.picks(&query, page.id).min(3) as f64) / 3.0;
                    let pinned = if page.pinned { 0.5 } else { 0.0 };
                    let boost = 1.0 + 0.5 * frecency(page.id) + pinned + picked;
                    Some((fuzzy as f64 * boost, page))
                })
                .collect()
        };
        scored.sort_by(|(a, x), (b, y)| {
            b.total_cmp(a)
                .then(x.title.len().cmp(&y.title.len()))
                .then(x.id.cmp(y.id))
        });
        scored
            .into_iter()
            .take(limit)
            .map(|(_, page)| page)
            .collect()
    }
}

pub fn file(workspace_data: &Path) -> PathBuf {
    workspace_data.join("search-history.json")
}

pub fn load(workspace_data: &Path) -> History {
    std::fs::read_to_string(file(workspace_data))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(workspace_data: &Path, history: &History) -> Result<(), String> {
    let could_not = |e: std::io::Error| {
        format!("Could not save the search history: {e}. Check that you can write to Aether's app data folder.")
    };
    std::fs::create_dir_all(workspace_data).map_err(could_not)?;
    let text = serde_json::to_string(history).map_err(|e| e.to_string())?;
    let temp = workspace_data.join(format!(".search-history.{}.tmp", std::process::id()));
    std::fs::write(&temp, text).map_err(could_not)?;
    std::fs::rename(&temp, file(workspace_data)).map_err(could_not)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000;

    fn titled(titles: &[&'static str]) -> Vec<Titled<'static>> {
        titles
            .iter()
            .map(|title| Titled {
                id: title,
                title,
                preview: "",
                modified: 0,
                pinned: false,
            })
            .collect()
    }

    fn ids(ranked: &[RankedPage]) -> Vec<&str> {
        ranked.iter().map(|page| page.id.as_str()).collect()
    }

    #[test]
    fn fuzzy_matches_rank_by_how_well_the_title_matches() {
        let pages = titled(&[
            "Grocery list",
            "Project roadmap",
            "Prototype review",
            "Notes",
        ]);

        let ranked = History::default().rank(&pages, "proj", NOW, 10);

        assert_eq!(ids(&ranked)[0], "Project roadmap");
        assert!(!ids(&ranked).contains(&"Notes"));
        assert!(!ids(&ranked).contains(&"Grocery list"));
    }

    #[test]
    fn a_page_opened_often_ranks_above_a_similar_match() {
        let pages = titled(&["Plan A", "Plan B", "Plan C"]);
        let mut history = History::default();
        for day in 0..5 {
            history.record("Plan C", None, NOW - day * DAY);
        }

        assert_eq!(ids(&history.rank(&pages, "plan", NOW, 10))[0], "Plan C");
    }

    #[test]
    fn a_pinned_page_ranks_above_an_equal_match() {
        let mut pages = titled(&["Plan A", "Plan B"]);
        pages[1].pinned = true;

        assert_eq!(
            ids(&History::default().rank(&pages, "plan", NOW, 10)),
            ["Plan B", "Plan A"]
        );
    }

    #[test]
    fn the_page_picked_for_a_query_ranks_first_when_that_query_is_typed_again() {
        let pages = titled(&["Daily notes", "Design notes", "Dinner notes"]);
        let mut history = History::default();
        let before = ids(&history.rank(&pages, "dn", NOW, 10))[0].to_string();
        history.record("Dinner notes", Some("DN "), NOW);

        let ranked = history.rank(&pages, "dn", NOW, 10);
        let by_prefix = history.rank(&pages, "d", NOW, 10);

        assert_ne!(before, "Dinner notes");
        assert_eq!(ids(&ranked)[0], "Dinner notes");
        assert_eq!(ids(&by_prefix)[0], "Dinner notes");
    }

    #[test]
    fn an_empty_query_lists_pages_by_frecency_and_skips_unvisited_ones() {
        let pages = titled(&["Old", "Recent", "Never"]);
        let mut history = History::default();
        for _ in 0..3 {
            history.record("Old", None, NOW - 200 * DAY);
        }
        history.record("Recent", None, NOW);

        assert_eq!(ids(&history.rank(&pages, "  ", NOW, 10)), ["Recent", "Old"]);
    }

    #[test]
    fn history_follows_renamed_pages_and_drops_deleted_ones() {
        let mut history = History::default();
        history.record("Plan", Some("pl"), NOW);
        history.record("Plan/Step", None, NOW);
        history.record("Gone", Some("go"), NOW);

        history.follow_moves(&crate::paths::page_moves("Plan", "Roadmap", true));
        history.forget(&["Gone".to_string()]);

        assert_eq!(
            history.pages.keys().collect::<Vec<_>>(),
            ["Roadmap", "Roadmap/Step"]
        );
        assert_eq!(history.queries.keys().collect::<Vec<_>>(), ["pl"]);
        assert_eq!(
            history.queries["pl"].keys().collect::<Vec<_>>(),
            ["Roadmap"]
        );
    }

    #[test]
    fn only_the_last_ten_visits_are_kept_but_every_visit_counts() {
        let mut history = History::default();
        for n in 0..15 {
            history.record("Home", None, NOW + n);
        }

        assert_eq!(history.pages["Home"].count, 15);
        assert_eq!(history.pages["Home"].recent.len(), 10);
        assert_eq!(history.pages["Home"].recent[0], NOW + 5);
    }

    #[test]
    fn the_history_file_round_trips_and_a_damaged_one_reads_as_empty() {
        let dir = tempfile::TempDir::new().expect("temp dir");
        let mut history = History::default();
        history.record("Home", Some("ho"), NOW);

        save(dir.path(), &history).expect("save");
        let loaded = load(dir.path());
        std::fs::write(file(dir.path()), "{ not json").expect("damage");

        assert_eq!(loaded, history);
        assert_eq!(load(dir.path()), History::default());
    }
}
