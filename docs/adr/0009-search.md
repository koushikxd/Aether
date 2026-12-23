# Search

Decisions about the Tantivy index and how search results are built.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/pages.rs`

- `pages::search` reads the files (`substring_search`) only with no index, as in the CLI, or when the index fails. It used to reread every page whenever the index found nothing, which took 230 to 325 ms at 10,000 pages for each keystroke of a half-remembered word.
- `pages::substring_search` matches content line by line and uses the matching line as the preview, which is sound because a search query is a single line of input, so any content match lies on one line.

## `src-tauri/src/pages/find.rs`

- `find` puts titles holding every typed word before text matches, and titles that only fuzzy-match after them, because a fuzzy title match ("prj rd" for "Project roadmap") is a weaker sign than the typed words in a page's text.
- A page picked before for the query counts as a title match even when its title does not hold the words, so a pick from the text matches is first the next time.
- `find` asks the index for `limit` plus the number of title matches, because title matches also come back from the index and are dropped as duplicates.

## `src-tauri/src/search.rs`

- `SearchIndex::find` scans the stored text (`containing`) when the phrase query finds nothing, because Tantivy matches from the start of a word and a user may type the middle of one. The scan reads memory, not files.
- `containing` builds excerpts only for the pages it returns, because building them for all 10,000 matching pages made one search take 155 ms instead of about 14 ms.
- The document store is not compressed (`Compressor::None`), because the scan would decompress every block on each keystroke. The cost is memory: the index holds each page's text at full size.
- Snippets come from the line with its markdown stripped, unless the match is only in the markdown itself (a link's address), where the raw line is shown so the match can be seen.

- `SearchIndex::tokens` in search.rs always uses the content field's tokenizer, which is correct only because title and content are both TEXT fields with the same default tokenizer. Changing one field's tokenizer would require tokenizing per field.
- `SearchIndex::search` builds a Tantivy `PhrasePrefixQuery` so the query words must appear in order and the last word may be partial, which makes a single word a pure prefix match. Titles are searched first, then content hits fill the remaining slots.
- `SearchIndex::search` sets `set_max_expansions(1_000)` on its phrase-prefix query, because Tantivy's default tries only the first 50 completions per segment and drops real matches for a short last word. The limit stays bounded because Tantivy preallocates that many.
- `SearchIndex::search` builds the preview snippet from the first content line that holds the query phrase, because Tantivy's snippet generator scores fragments by term count and a line repeating one word can beat the real match.
- `SearchIndex::search` passes the snippet generator the chosen line's tokens that equal a query word or complete the partial last word, because Tantivy's snippets only highlight whole terms and the query reports only its full words.
- `search::open` clears the index slot and rebuilds while holding the write lock, so searches wait for the new workspace's index instead of returning results from the workspace open before, and find nothing if the rebuild fails.

## `src-tauri/src/state.rs`

- `AppState::update_index` logs search index failures instead of returning them, because the files are the truth and the index only finds them, so the page change it follows still succeeds.
- `AppState::reindex_moved` re-indexes only the pages that moved in a rename or move; other pages whose links were rewritten are re-indexed by the file watcher when it sees their files change.
