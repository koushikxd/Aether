//! Full-text search over the workspace's pages, with Tantivy. The index lives
//! in memory, since it holds private pages' text, and is built anew whenever
//! a workspace opens.

use crate::pages::text::{extract_title, generate_preview};
use crate::paths;
use crate::relink::Moved;
use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Mutex, RwLock};
use tantivy::collector::TopDocs;
use tantivy::query::PhrasePrefixQuery;
use tantivy::schema::*;
use tantivy::snippet::SnippetGenerator;
use tantivy::tokenizer::TokenStream;
use tantivy::{doc, Index, IndexReader, IndexWriter, ReloadPolicy, Score};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub modified: i64,
    pub score: f32,
}

pub struct SearchIndex {
    index: Index,
    pub(crate) reader: IndexReader,
    writer: Mutex<IndexWriter>,
    id_field: Field,
    title_field: Field,
    content_field: Field,
    modified_field: Field,
}

impl SearchIndex {
    /// An empty index.
    pub fn new() -> Result<Self> {
        let mut schema_builder = Schema::builder();
        let id_field = schema_builder.add_text_field("id", STRING | STORED);
        let title_field = schema_builder.add_text_field("title", TEXT | STORED);
        let content_field = schema_builder.add_text_field("content", TEXT | STORED);
        let modified_field = schema_builder.add_i64_field("modified", INDEXED | STORED);
        let schema = schema_builder.build();

        let index = Index::create_in_ram(schema);

        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::OnCommitWithDelay)
            .try_into()?;

        let writer = index.writer(50_000_000)?;

        Ok(Self {
            index,
            reader,
            writer: Mutex::new(writer),
            id_field,
            title_field,
            content_field,
            modified_field,
        })
    }

    pub fn index_page(&self, id: &str, content: &str, modified: i64) -> Result<()> {
        let mut writer = self.writer.lock().expect("search writer mutex");

        let id_term = tantivy::Term::from_field_text(self.id_field, id);
        writer.delete_term(id_term);

        writer.add_document(doc!(
            self.id_field => id,
            self.title_field => extract_title(content),
            self.content_field => content,
            self.modified_field => modified,
        ))?;

        writer.commit()?;
        Ok(())
    }

    pub fn delete_pages(&self, ids: &[String]) -> Result<()> {
        let mut writer = self.writer.lock().expect("search writer mutex");
        for id in ids {
            writer.delete_term(tantivy::Term::from_field_text(self.id_field, id));
        }
        writer.commit()?;
        Ok(())
    }

    pub fn reindex(&self, workspace_root: &Path, pages: &[Moved]) -> Result<()> {
        let mut writer = self.writer.lock().expect("search writer mutex");
        for page in pages {
            let old_id = paths::id_or_path(&page.old_path);
            let id = paths::id_or_path(&page.new_path);
            writer.delete_term(tantivy::Term::from_field_text(self.id_field, old_id));
            let modified = std::fs::metadata(paths::abs_path(workspace_root, &page.new_path))
                .map(|m| paths::modified_secs(&m))
                .unwrap_or(0);
            writer.add_document(doc!(
                self.id_field => id,
                self.title_field => extract_title(&page.markdown),
                self.content_field => page.markdown.as_str(),
                self.modified_field => modified,
            ))?;
        }
        writer.commit()?;
        Ok(())
    }

    /// Splits text into index terms. Title and content are both TEXT fields,
    /// so they share this tokenizer.
    fn tokens(&self, text: &str) -> Result<Vec<String>> {
        let mut tokenizer = self.index.tokenizer_for_field(self.content_field)?;
        let mut stream = tokenizer.token_stream(text);
        let mut tokens = Vec::new();
        while let Some(token) = stream.next() {
            tokens.push(token.text.clone());
        }
        Ok(tokens)
    }

    pub fn search(&self, query_str: &str, limit: usize) -> Result<Vec<SearchResult>> {
        let searcher = self.reader.searcher();
        let words = self.tokens(query_str)?;
        let Some(partial) = words.last() else {
            return Ok(Vec::new());
        };
        // The words must appear in order and the last one may be partial.
        // A single word becomes a pure prefix match.
        let phrase_prefix = |field| {
            let mut query = PhrasePrefixQuery::new(
                words
                    .iter()
                    .map(|w| Term::from_field_text(field, w))
                    .collect(),
            );
            // The default tries only the first 50 completions per segment, which
            // drops real matches for a short last word. Tantivy preallocates this many.
            query.set_max_expansions(1_000);
            query
        };
        let top = TopDocs::with_limit(limit).order_by_score();

        let mut top_docs = searcher.search(&phrase_prefix(self.title_field), &top)?;
        for hit in searcher.search(&phrase_prefix(self.content_field), &top)? {
            if top_docs.len() < limit && !top_docs.iter().any(|(_, address)| *address == hit.1) {
                top_docs.push(hit);
            }
        }

        let mut results = Vec::with_capacity(top_docs.len());
        for (score, doc_address) in top_docs {
            let doc: TantivyDocument = searcher.doc(doc_address)?;

            let id = doc
                .get_first(self.id_field)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let title = doc
                .get_first(self.title_field)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let content = doc
                .get_first(self.content_field)
                .and_then(|v| v.as_str())
                .unwrap_or("");

            let modified = doc
                .get_first(self.modified_field)
                .and_then(|v| v.as_i64())
                .unwrap_or(0);

            // Snippets score fragments by term count, so a line repeating one
            // word can beat the match. Use the first line holding the phrase.
            let full_words = &words[..words.len() - 1];
            let line = content
                .lines()
                .find(|line| {
                    self.tokens(line).is_ok_and(|tokens| {
                        tokens.windows(words.len()).any(|window| {
                            window[..full_words.len()] == *full_words
                                && window[full_words.len()].starts_with(partial.as_str())
                        })
                    })
                })
                .unwrap_or(content);
            // The snippet only highlights whole terms, and the query reports
            // only its full words, so add this line's completions of the
            // partial last word.
            let terms: BTreeMap<String, Score> = self
                .tokens(line)?
                .into_iter()
                .filter(|token| words.contains(token) || token.starts_with(partial.as_str()))
                .map(|token| (token, 1.0))
                .collect();
            let tokenizer = self.index.tokenizer_for_field(self.content_field)?;
            let snippet =
                SnippetGenerator::new(terms, tokenizer, self.content_field, 150).snippet(line);
            // Empty when only the title matched and the content lacks it, e.g. "Untitled".
            let preview = if snippet.is_empty() {
                generate_preview(content)
            } else {
                snippet.fragment().to_string()
            };

            results.push(SearchResult {
                id,
                title,
                preview,
                modified,
                score,
            });
        }

        Ok(results)
    }

    pub fn rebuild_index(&self, root: &Path, ignored_dirs: &[String]) -> Result<()> {
        let mut writer = self.writer.lock().expect("search writer mutex");
        writer.delete_all_documents()?;
        for (id, entry) in paths::page_files(root, ignored_dirs) {
            let Ok(content) = std::fs::read_to_string(entry.path()) else {
                continue;
            };
            let modified = entry
                .metadata()
                .map(|m| paths::modified_secs(&m))
                .unwrap_or(0);
            writer.add_document(doc!(
                self.id_field => id.as_str(),
                self.title_field => extract_title(&content),
                self.content_field => content.as_str(),
                self.modified_field => modified,
            ))?;
        }
        writer.commit()?;
        Ok(())
    }
}

/// Indexes the workspace at `root` into `slot`. Until that is done, searches
/// find no stale results from the workspace open before.
pub fn open(
    slot: &RwLock<Option<SearchIndex>>,
    root: &Path,
    ignored_dirs: &[String],
) -> Result<(), String> {
    let mut slot = slot.write().expect("search index write lock");
    *slot = None;
    let index = SearchIndex::new().map_err(|e| e.to_string())?;
    index
        .rebuild_index(root, ignored_dirs)
        .map_err(|e| e.to_string())?;
    *slot = Some(index);
    Ok(())
}
