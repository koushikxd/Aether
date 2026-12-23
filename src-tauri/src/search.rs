use crate::pages::text::{extract_title, generate_preview, line_around, plain_line, plain_spaces};
use crate::paths;
use crate::relink::Moved;
use anyhow::Result;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Mutex, RwLock};
use tantivy::collector::TopDocs;
use tantivy::query::PhrasePrefixQuery;
use tantivy::schema::*;
use tantivy::snippet::SnippetGenerator;
use tantivy::store::Compressor;
use tantivy::tokenizer::TokenStream;
use tantivy::{doc, Index, IndexReader, IndexSettings, IndexWriter, ReloadPolicy, Score};

const SNIPPET_CHARS: usize = 150;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SearchResult {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub modified: i64,
    pub score: f32,
}

pub struct SearchIndex {
    index: Index,
    reader: IndexReader,
    writer: Mutex<IndexWriter>,
    id_field: Field,
    title_field: Field,
    content_field: Field,
    modified_field: Field,
}

impl SearchIndex {
    pub fn new() -> Result<Self> {
        let mut schema_builder = Schema::builder();
        let id_field = schema_builder.add_text_field("id", STRING | STORED);
        let title_field = schema_builder.add_text_field("title", TEXT | STORED);
        let content_field = schema_builder.add_text_field("content", TEXT | STORED);
        let modified_field = schema_builder.add_i64_field("modified", INDEXED | STORED);
        let schema = schema_builder.build();

        let index = Index::builder()
            .schema(schema)
            .settings(IndexSettings {
                docstore_compression: Compressor::None,
                ..Default::default()
            })
            .create_in_ram()?;

        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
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

    fn commit(&self, writer: &mut IndexWriter) -> Result<()> {
        writer.commit()?;
        self.reader.reload()?;
        Ok(())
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

        self.commit(&mut writer)
    }

    pub fn delete_pages(&self, ids: &[String]) -> Result<()> {
        let mut writer = self.writer.lock().expect("search writer mutex");
        for id in ids {
            writer.delete_term(tantivy::Term::from_field_text(self.id_field, id));
        }
        self.commit(&mut writer)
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
        self.commit(&mut writer)
    }

    fn tokens(&self, text: &str) -> Result<Vec<String>> {
        let mut tokenizer = self.index.tokenizer_for_field(self.content_field)?;
        let mut stream = tokenizer.token_stream(text);
        let mut tokens = Vec::new();
        while let Some(token) = stream.next() {
            tokens.push(token.text.clone());
        }
        Ok(tokens)
    }

    fn stored<'a>(&self, doc: &'a TantivyDocument, field: Field) -> &'a str {
        doc.get_first(field).and_then(|v| v.as_str()).unwrap_or("")
    }

    fn modified(&self, doc: &TantivyDocument) -> i64 {
        doc.get_first(self.modified_field)
            .and_then(|v| v.as_i64())
            .unwrap_or(0)
    }

    pub fn find(&self, query: &str, limit: usize) -> Result<Vec<SearchResult>> {
        let found = self.search(query, limit)?;
        if found.is_empty() {
            self.containing(query, limit)
        } else {
            Ok(found)
        }
    }

    fn containing(&self, query: &str, limit: usize) -> Result<Vec<SearchResult>> {
        let finder = RegexBuilder::new(&regex::escape(query))
            .case_insensitive(true)
            .build()?;
        let mut hits = Vec::new();
        for segment in self.reader.searcher().segment_readers() {
            let store = segment.get_store_reader(1)?;
            for doc in store.iter::<TantivyDocument>(segment.alive_bitset()) {
                let doc = doc?;
                if let Some(hit) = finder.find(self.stored(&doc, self.content_field)) {
                    let at = hit.start();
                    let in_title = finder.is_match(self.stored(&doc, self.title_field));
                    hits.push((in_title, self.modified(&doc), at, doc));
                }
            }
        }
        hits.sort_by_key(|(in_title, modified, ..)| Reverse((*in_title, *modified)));
        hits.truncate(limit);
        Ok(hits
            .into_iter()
            .map(|(in_title, modified, at, doc)| {
                let content = self.stored(&doc, self.content_field);
                let start = content[..at].rfind('\n').map_or(0, |end| end + 1);
                let line = content[start..].lines().next().unwrap_or("");
                let plain = plain_line(line);
                let shown = if finder.is_match(&plain) {
                    &plain
                } else {
                    line.trim()
                };
                SearchResult {
                    id: self.stored(&doc, self.id_field).to_string(),
                    title: self.stored(&doc, self.title_field).to_string(),
                    preview: line_around(shown, query, SNIPPET_CHARS),
                    modified,
                    score: if in_title { 2.0 } else { 1.0 },
                }
            })
            .collect())
    }

    pub fn search(&self, query_str: &str, limit: usize) -> Result<Vec<SearchResult>> {
        let searcher = self.reader.searcher();
        let words = self.tokens(query_str)?;
        let Some(partial) = words.last() else {
            return Ok(Vec::new());
        };
        let phrase_prefix = |field| {
            let mut query = PhrasePrefixQuery::new(
                words
                    .iter()
                    .map(|w| Term::from_field_text(field, w))
                    .collect(),
            );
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

            let content = self.stored(&doc, self.content_field);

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
            let matching = |text: &str| -> Result<BTreeMap<String, Score>> {
                Ok(self
                    .tokens(text)?
                    .into_iter()
                    .filter(|token| words.contains(token) || token.starts_with(partial.as_str()))
                    .map(|token| (token, 1.0))
                    .collect())
            };
            let plain = plain_line(line);
            let mut terms = matching(&plain)?;
            let mut shown = plain.as_str();
            if terms.is_empty() {
                terms = matching(line)?;
                shown = line;
            }
            let tokenizer = self.index.tokenizer_for_field(self.content_field)?;
            let snippet =
                SnippetGenerator::new(terms, tokenizer, self.content_field, SNIPPET_CHARS)
                    .snippet(shown);
            let preview = if snippet.is_empty() {
                generate_preview(content)
            } else {
                plain_spaces(snippet.fragment())
            };

            results.push(SearchResult {
                id: self.stored(&doc, self.id_field).to_string(),
                title: self.stored(&doc, self.title_field).to_string(),
                preview,
                modified: self.modified(&doc),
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
        self.commit(&mut writer)
    }
}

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
