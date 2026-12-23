use super::PageMetadata;
use crate::history::{History, Titled};
use crate::search::SearchResult;
use serde::Serialize;
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct FoundPage {
    pub id: String,
    pub title: String,
    pub snippet: Option<String>,
    pub modified: i64,
}

fn holds_every_word(title: &str, query: &str) -> bool {
    let title = title.to_lowercase();
    query
        .to_lowercase()
        .split_whitespace()
        .all(|word| title.contains(word))
}

pub fn find(
    listed: &[PageMetadata],
    pins: &[String],
    history: &History,
    in_text: impl FnOnce(usize) -> Vec<SearchResult>,
    query: &str,
    now: i64,
    limit: usize,
) -> Vec<FoundPage> {
    let titled: Vec<Titled> = listed
        .iter()
        .map(|page| Titled {
            id: &page.id,
            title: &page.title,
            preview: &page.preview,
            modified: page.modified,
            pinned: pins.contains(&page.id),
        })
        .collect();
    let (named, similar): (Vec<&Titled>, Vec<&Titled>) = history
        .best(&titled, query, now, limit)
        .into_iter()
        .partition(|page| holds_every_word(page.title, query) || history.picked(query, page.id));
    let by_title = |page: &Titled| FoundPage {
        id: page.id.to_string(),
        title: page.title.to_string(),
        snippet: None,
        modified: page.modified,
    };
    let by_text = in_text(limit + named.len())
        .into_iter()
        .map(|page| FoundPage {
            id: page.id,
            title: page.title,
            snippet: Some(page.preview),
            modified: page.modified,
        });
    let mut seen = HashSet::new();
    named
        .into_iter()
        .map(by_title)
        .chain(by_text)
        .chain(similar.into_iter().map(by_title))
        .filter(|page| seen.insert(page.id.clone()))
        .take(limit)
        .collect()
}
