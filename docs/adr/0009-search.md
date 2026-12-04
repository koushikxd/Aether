# Search

Decisions about the Tantivy index and how search results are built.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/pages.rs`

- `pages::search` uses the Tantivy index first and falls back to a substring search over every page when the index finds nothing or fails, because the substring search also finds parts of words inside a word, which the index does not.
- `pages::substring_search` matches content line by line and uses the matching line as the preview, which is sound because a search query is a single line of input, so any content match lies on one line.

## `src-tauri/src/search.rs`

- `SearchIndex::tokens` in search.rs always uses the content field's tokenizer, which is correct only because title and content are both TEXT fields with the same default tokenizer. Changing one field's tokenizer would require tokenizing per field.
- `SearchIndex::search` builds a Tantivy `PhrasePrefixQuery` so the query words must appear in order and the last word may be partial, which makes a single word a pure prefix match. Titles are searched first, then content hits fill the remaining slots.
- `SearchIndex::search` sets `set_max_expansions(1_000)` on its phrase-prefix query, because Tantivy's default tries only the first 50 completions per segment and drops real matches for a short last word. The limit stays bounded because Tantivy preallocates that many.
- `SearchIndex::search` builds the preview snippet from the first content line that holds the query phrase, because Tantivy's snippet generator scores fragments by term count and a line repeating one word can beat the real match.
- `SearchIndex::search` passes the snippet generator the chosen line's tokens that equal a query word or complete the partial last word, because Tantivy's snippets only highlight whole terms and the query reports only its full words.
- `search::open` clears the index slot and rebuilds while holding the write lock, so searches wait for the new workspace's index instead of returning results from the workspace open before, and find nothing if the rebuild fails.

## `src-tauri/src/state.rs`

- `AppState::update_index` logs search index failures instead of returning them, because the files are the truth and the index only finds them, so the page change it follows still succeeds.
- `AppState::reindex_moved` re-indexes only the pages that moved in a rename or move; other pages whose links were rewritten are re-indexed by the file watcher when it sees their files change.
