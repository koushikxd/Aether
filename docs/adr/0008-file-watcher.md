# The file watcher

Other programs edit pages too. These decisions cover which file changes the watcher reports and how the app tells its own saves apart.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/settings.rs`

- `settings::reload` takes in the settings file after the watcher sees it change and reports whether it differs from the in-memory copy; a file that does not parse, such as one written by hand with a typo, is skipped so the app keeps its current settings.

## `src-tauri/src/state.rs`

- `state::FileWatcher` holds the `notify` watcher in a field that is never read, because dropping the watcher stops watching: replacing or clearing `AppState::file_watcher` is how a workspace's watching ends.
- `AppState::settings` holds the settings as last seen on disk so the file watcher can tell when they changed; every command that writes settings updates it via `saw_settings`, so the app's own writes are not reported as external changes.

## `src-tauri/src/watcher.rs`

- src-tauri/src/watcher.rs watches the open workspace for changes made by other programs (another editor, the CLI, an agent, a sync), keeps the search index current, and tells the frontend through the `file-change` and `settings-changed` events.
- watcher::DEBOUNCE (500 ms) coalesces events for one path into a single change reported after the last event, so a save that writes twice, or a sync moving a private page out to the stash and back, reads as the file it ends with.
- watcher::flush decides whether it is done while holding the pending-map lock, so an event arriving afterwards sees an empty map and starts a new flusher instead of being stranded.
- watcher::report ignores a change whose root is no longer the open workspace, because a change reported after its workspace closed would be indexed into the next workspace's search index.
- watcher::report skips a vanished file that sits in the vault's sync stash, because the pull puts it back and the watcher reports it then; reporting it would make the editor treat the page as deleted.
- watcher::report unindexes a page whenever its file no longer exists after the read, which also covers a file deleted between the event and the read.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, heldRef marks that the page's file changed on disk while the editor had unsaved edits. While held, saves are skipped until the user picks a version in ChangedElsewhereDialog or opens another page, so neither version is silently overwritten.
- In src/components/editor/Editor.tsx, for the same page the load effect only replaces the editor content when reloadVersion changed (Load the new version, or Cmd+R). Any other update of currentPage is the editor's own save coming back and is already in the editor, so it is ignored.
- In src/components/editor/Editor.tsx, an explicit reload clears sourceTimeoutRef because a pending source-mode save holds the draft the reload just discarded, and would otherwise write it back over the reloaded file.
- In src/components/editor/Editor.tsx, when the open page's file changes on disk the editor reloads it, unless there are unsaved edits (a pending save or a pending source-mode save). Then it holds those edits and waits for the user to pick a version.

## `src/context/PagesContext.tsx`

- In src/context/PagesContext.tsx, `OWN_WRITE_MS` is 1500 ms: a watcher `file-change` for a page the app wrote within that window counts as the app's own write. The watcher debounces 500 ms and polls every 125 ms, so it reports 500 to 625 ms after the last write, and the window leaves margin for slow phones.
- In src/context/PagesContext.tsx, `reloadVersion` is bumped whenever the open page is read from disk again, and the editor uses it as the signal to replace its content instead of keeping its own state.
- In src/context/PagesContext.tsx, `ownWritesRef` maps each page id the app just wrote to an expiry timestamp; until then, `file-change` events for that id are treated as the app's own write and ignored.
- In src/context/PagesContext.tsx, `savePage` marks the page as an own write both before and after `pagesService.savePage`, so the 1500 ms window counts from the end of the write and a slow write cannot make its own watcher event look external.
- In src/context/PagesContext.tsx, an external `file-change` for the open page only sets `hasExternalChanges`; the editor then reloads the page, or holds its unsaved edits and asks the user which version to keep.
- In src/context/PagesContext.tsx, the `select-page` handler refreshes the page list before selecting, because the page may have just been written (an import) and the watcher has not reported it yet.

## `tests/e2e/fake-backend.ts`

- movePage in tests/e2e/fake-backend.ts, when moveLag is set, emits file-change for the old and new ids before resolving. The real watcher reports a rename at once while relinking still runs, so the app must handle a file-change for a move it started.
