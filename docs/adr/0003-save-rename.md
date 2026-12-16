# Saving, renaming, and page ids

A page's id is its path, its first heading names its file, and a title edit is a rename that rewrites links. These decisions keep saves, renames, and moves from losing text or breaking links.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/bin/aether-cli/cli.rs`

- A bare page is a sub-page folder with no .md file of its own, so the CLI check command skips pages whose file cannot be read instead of reporting them.

## `src-tauri/src/notion_import.rs`

- `notion_import::place` gives each imported node the id `<parent>/<title>` and adds `-N` while the name is taken either earlier in the same import or on disk, using `pages::free_page_id`, the rule every new page follows.

## `src-tauri/src/pages.rs`

- `pages.rs` is the page core, free of Tauri types, so the app's commands and the `aether` CLI share one implementation; every function takes the workspace root and the ignored folder names and does every follow-up itself: links, private-page marks, and pins follow a rename or move, and a delete drops marks and pins. Follow-ups run after the files changed, so they cannot undo the change; a failed private-page follow-up is still returned as an error because plaintext could reach git, while a failed pin update is only logged.
- `pages::free_id` picks the first candidate name that no page or folder holds, ignoring the renamed page's own file and folder, and skips names of skipped folders where sub-pages would not show. A page's current id stays free for it, and hitting a forbidden name fails with `Unavailable` unless the page keeps its id.
- `pages::name_taken` treats an id as taken when a page or folder already holds it, or when its leaf is named like a folder the walk skips (hidden or ignored), because sub-pages placed in that folder would not show in the sidebar.
- `pages::create_at` opens the new page file with `create_new`, so a page that another program wrote between the free-name check and the write is never overwritten; the create fails instead.
- `pages::create_from_template` names a new page from the "Default page name" template ("Untitled" when unset) and writes that name as its heading, because the file name follows the first heading and the first save would otherwise rename the page.
- `pages::save` writes a page and, when its first heading changed, renames the page file and its sub-page folder to follow the new title. Saving with no id creates a new top-level page.
- `pages::save` writes the new content to the old path before renaming, so if the rename fails the user's edits are already on disk.
- After a rename, `pages::save` re-reads the page from its new path rather than returning the content it was given, because the relink step can rewrite links inside the renamed page itself (links to itself or its sub-pages).
- `pages::sub_page_counts` walks every file in the sub-page folder, including ignored folders, because deleting the page removes the whole folder and the confirmation must count everything it takes.

## `src-tauri/src/pages/archive.rs`

- A deleted page moves into the workspace's own archive, not the system trash: the trash cannot put back pins, order, created times, or private marks, and it would keep private plaintext outside the workspace. Moving by rename keeps empty folders, other files, and modification times, and costs the same for any size.
- The archive lives in `.git/aether-archive/`, or in `.aether/archive/` with a `.gitignore` that ignores itself when there is no `.git` folder. `list` reads both, so turning git on later loses nothing.
- The archive does not sync. Syncing it would put deleted pages into git history, where cleaning could not remove them.
- `archive::follow_moves` changes only the parent in `restoreAs`. Following moves of the page's own id would drag it along with a new page that took its name. `id` keeps the old place, because the record's pins, order, and created times are stored under it.
- `archive::restore` rewrites links only in the pages it brings back. When another page took the old name, links to that name elsewhere belong to the new page. Links to the parent follow it when it was renamed in the meantime. It does so after the private marks are in place, so a failed mark returns the files to the archive unchanged.
- `clean_archive` refuses when `.aether/settings.json` cannot be read, because the app would then fall back to 7 days and delete pages the user chose to keep longer.
- `archive::clean` dates an entry without a readable record by its folder's modification time, so a damaged entry does not stay forever.

## `src-tauri/src/pages/layout.rs`

- `pages::layout::rename_page` renames the sub-page folder first and then the page file; if the file rename fails it moves the folder back, so a failure leaves page and folder where they were.
- `pages::layout::remove_empty_sub_page_dir` removes a folder only when it is an empty sub-page folder of an existing page, so the page becomes a leaf again; plain folders the user made stay even when empty.
- `pages::layout::remove_empty_sub_page_dir` ignores the error from `std::fs::remove_dir` on purpose: it fails and keeps the folder while anything is left in it, which is the desired emptiness check.

## `src-tauri/src/pages/text.rs`

- `pages::text::display_title` strips markdown syntax from a title for display and returns "Untitled" when nothing is left, while the file name follows the title as written by `extract_title`. Changing either side alters when a save renames a page.

## `src-tauri/src/paths.rs`

- `paths::is_markdown_extension` accepts both `.md` and `.markdown`, matching what the OS opens as markdown, while workspace pages are only `.md` files. It is used for opening files, not for deciding what counts as a page.
- `paths::abs_path_from_id` appends `.md` to the id as a string instead of using `Path::with_extension`, because `with_extension` would replace the end of a page name containing dots (such as `v1.2`).
- `paths::id_from_abs_path` checks only the parent folders against the hidden and ignored set, not the file name itself, so a dot file like `.foo.md` is still a page.
- `paths::may_be_bare_page` refuses dot folders as bare pages, because a dot folder without a matching page file (`.github/`, `.vscode/`) belongs to a tool, not to the user's notes.
- `paths::bare_page_dir` treats a folder with no matching `.md` file as a bare page, because Finder, a git clone, or another app can leave such folders. A bare page reads as a page holding only its title and gets its file on its first save.
- `paths::Move` is a `(from, to)` pair of workspace-relative paths with `/` separators, covering both page files (`Page.md`) and sub-page folders (`Projects`). Relinking, vault mark updates, and pin updates all consume this format.

## `src-tauri/src/relink.rs`

- `relink::rewrite_links` rewrites relative destinations in a page so they point at the same files after a move: links into a moved file or folder follow it, and a moved page's links to other existing files under the workspace keep pointing at them. URLs without a scheme, missing files, absolute paths, anchors, wikilinks, and code are left alone, and `?query#fragment` suffixes are kept as written.
- `relink::map_destinations` finds code (fenced and indented blocks, code spans) with pulldown-cmark's source ranges, then scans the rest line by line for destinations. A hand-rolled guess at indented code misread nested lists, block quotes, and code spans that cross a line, and rewrote links inside that code.
- `relink::retitle_links` changes a link's text only when it reads exactly as the old title or the old file name, because any other text is the user's own words. Links inside the retitled page itself are left alone, because the editor that just saved that page still has its text open.
- `relink::relink_pages` skips `.md` files that are not valid UTF-8, because Aether cannot edit them as pages, so their links are left untouched.
- `relink::relink_pages` returns the ids of pages it could not write, and the move still succeeds, because the files have already moved and failing would hide where the page went. The app emits them as `links-not-updated`; the CLI names only the public ones and counts the private ones, and nothing is printed to stderr, which an agent reads.

## `src-tauri/src/tests.rs`

- Page saving in src-tauri/src/pages.rs suffixes a page whose name matches a default-ignored folder such as `build` (paths::DEFAULT_IGNORED_DIRS), because its sub-page folder would be ignored and the sub-pages would vanish from the app.

## `src-tauri/src/workspace.rs`

- workspace::choose (opening a workspace) writes and removes `.aether/.write-test` so an unwritable folder fails when it is opened rather than on the user's first save.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, showMarkdown sets content with addToHistory false. Loading a page is not an edit, so Undo must not bring back the previous page or an empty page and then save that over the current file.
- In src/components/editor/Editor.tsx, opening a page recreates the editor state, so each page has its own undo history. With one history for all pages, Undo after a restore put the restored page's text into the page opened next, which then saved it.
- In src/components/editor/Editor.tsx, restore is an ordinary edit: the text goes through setContent and the usual save, as its own undo step. The backend has no restore command, so a title in the older version renames the page the way typing it would, and Undo is the way back. It carries the `restore` uiEvent so the prompt to delete sub-pages whose links were removed (removedSubPages.ts) stays quiet.
- In src/components/editor/Editor.tsx, showMarkdown and relinkEditor tag their transactions with the `notAnEdit` meta, and onUpdate skips those instead of skipping everything until the next frame. Edits typed before that frame used to be dropped, and a load's follow-up transaction landing after it would have saved as an edit.
- In src/components/editor/Editor.tsx, relinkEditor rewrites link hrefs and file path attributes in the current document with a non-history transaction instead of reloading the page. This keeps the user's selection and surrounding nodes intact when a rename rewrites link targets.
- In src/components/editor/Editor.tsx, followRename handles a save that renamed the page because its title changed. The editing session moves to the new id, and the links the backend rewrote (such as links to the page's own sub-pages) are applied in place, without reloading the editor.
- In src/components/editor/Editor.tsx, queueSave chains saves so they run one at a time. A save queued while an earlier save renamed the page is sent to the new id, and its content is built with the link changes that rename made.
- In src/components/editor/Editor.tsx, queueSave stores save.catch(() => undefined) as the chain tail so a failed save does not block the saves queued after it. The caller still receives the original promise and sees the failure.
- In src/components/editor/Editor.tsx, flushPendingSave saves pending edits to the page loaded in the editor (loadedPageIdRef), not to currentPageIdRef, which may already point at the next page during a switch. It resolves only when every save queued so far has finished.
- Editor.tsx keeps one pending save for rich text and source mode alike, and provides it through the `editorSave` handle (src/context/editorSave.ts). PagesContext's mutate awaits `editorSave.current.flush()` before any move or other page mutation, so no pending save later writes to a path that has moved. `flush` and `settle` reject while the last save failed, so a move, an AI edit, or an update restart never runs on edits that are only in the editor; the next successful save clears it.
- GitContext's commit and sync, and the phone's sync, also await `editorSave.current.flush()` first. Otherwise a commit stages the page without the edit being typed, and an image pasted into a private page sits in `assets/` unexcluded until the page saves with its link.
- `editorSave.current.settle(onHeld)` waits for the user to resolve held edits in ChangedElsewhereDialog and then flushes, because an update restart (UpdateToast) would drop held edits and Edit with AI (AiEdit) would edit the file without them. AiEdit follows `moved` events while it settles, so a title edit that saves then edits the renamed page.
- In src/components/editor/Editor.tsx, insertPageLink inserts a link mark with a relative href from pageHref(fromId, id), not wiki-style text. Relative links are what the backend's relink rewrites when pages move or are renamed, and what other markdown apps read.
- In src/components/editor/Editor.tsx, createSubPage inserts the link to the new sub-page in a callback that runs before the new page opens in a new tab. Inserting it afterwards would put the link in the newly opened page instead of the parent.
- In src/components/editor/Editor.tsx, createSubPage checks that the new page's parent id still equals loadedPageIdRef before inserting the link. A title edit saved first may have renamed the parent, and then the link must not be inserted into the wrong page.
- In src/components/editor/Editor.tsx, linkNewPage (the new page row of `[[` and the phone's Link to page) puts the typed name in the line as plain text at once and turns it into a link when the page exists. It follows the name through every edit made meanwhile, so typing on is never blocked, and if the page cannot be created the name stays as text. createLinkedSubPage in src/context/PagesContext.tsx does not open the page, unlike createSubPage, because the user is in the middle of a sentence.
- A page created from `[[` is a sub-page of the open page, so one created from a private page is private too. At the top level it would be public, and a link to a page created next to it would show a private page's words in a public title.
- In src/components/editor/Editor.tsx, the page-load effect treats a currentPage whose id equals loadedPageIdRef as the same page. When this editor's own save renamed the page, followRename has already moved loadedPageIdRef to the new id, so the rename is not mistaken for opening a different page.

## `src/components/editor/TabStrip.tsx`

- In src/components/editor/TabStrip.tsx, the titles map overlays currentPage's title on the pages list, because a just-created or just-renamed page may not be in the pages list yet and its tab would otherwise show a stale or fallback title.

## `src/components/editor/markdown.ts`

- In src/components/editor/markdown.ts, changedTargets pairs link and file targets by document order between two parses of the same page, such as before and after the backend rewrote links for a rename, and returns old-to-new values. If the counts differ it returns no changes rather than guess.

## `src/components/layout/Sidebar.tsx`

- When dragging a selection in the Sidebar, only the outermost selected pages (`outermostIds`) are moved, because moving a page moves its sub-pages along; moving both would move a page twice.

## `src/components/pages/DeletePagesDialog.tsx`

- Delete requests in DeletePagesDialog hold no page inside another, because deleting a page takes its sub-pages along; a nested id would be deleted twice.

## `src/components/pages/PageTree.tsx`

- PageTree remaps its expanded ids on each `moved` page event, so a renamed or moved page stays expanded.

## `src/components/pages/useDeleteWarning.ts`

- `useDeleteWarning` keeps `ready` false until sub-pages are counted, and for good if counting fails, so the delete dialog never understates what it deletes; ids must be the outermost pages and stay stable between renders.

## `src/components/pages/usePlacePages.ts`

- `usePlacePages` follows `moved` page events while placing pages, because a move, and the title save it flushes first, can each rename pages before the order is written.

## `src/context/PagesContext.tsx`

- In src/context/PagesContext.tsx, `createSubPage` calls `onCreated` with the new id before it switches the open page, so the editor of the parent can still act on the parent, for example inserting a link to the new sub-page.
- In src/context/PagesContext.tsx, `savePage` calls `onSaved` with the saved page before it emits the moved event or updates any React state, so the editor can record the saved content and new id first.
- In src/components/editor/Editor.tsx, `settle` resolves only once every edit is saved; edits held while the user picks between their version and an external one wait for that choice, and `onHeld` runs so the caller can surface the prompt, for example before a restart.
- In src/context/PagesContext.tsx, `movePage` takes `parentId` as an empty string to mean the workspace top level, matching the backend move command.
- In src/context/PagesContext.tsx, `PagesProvider` counts in-app moves in flight and defers page list refreshes until the last one returns. The watcher reports the new paths before the move returns its ids, and a list with those paths would close the moved pages' tabs.
- In src/context/PagesContext.tsx, `refreshPages` reloads settings together with the page list because the backend (src-tauri/src/pages.rs) rewrites pins and sidebar order when pages are renamed, moved, or deleted.
- In src/context/PagesContext.tsx, `whileMoving` starts the deferred refresh when the last move settles, and relies on the caller emitting the `moved` page event right after the move resolves, before that refresh can list the new paths, so tabs are renamed before the list changes.
- In src/context/PagesContext.tsx, `mutate` awaits the editor's pending save before any page change so the two never write the same path. A title edit in that save can rename the page, so `mutate` tracks `moved` events during the flush and hands `change` a function that maps each id to its post-save id. It is exposed as `changePages`, and VaultContext's Make private and Make public run through it, because a mark on a pre-rename id would leave the renamed page public.
- In src/context/PagesContext.tsx, `followSelectedPage` runs after moves because a move changes page ids and can rewrite links inside the open page: it switches to the open page's new id, or reloads the page when its file content changed.
- In src/context/PagesContext.tsx, `savePage` only emits a `moved` page event on a rename and does not move pins itself, because the backend (src-tauri/src/pages.rs) already moved the page's pins and its sub-pages' pins.
- In src/context/PagesContext.tsx, `savePage` updates `currentPage` and the selected id only if the selection is still the page it started saving, so a user who switched pages during the save is not pulled back.
- In src/context/PagesContext.tsx, `savePage` calls `followSelectedPage` when a renamed page's sub-page is open, because a rename moves the page's `Page/` folder of sub-pages along and changes their ids.
- In src/context/PagesContext.tsx, `deletedSinceLastEdit` compares the editor's undo depth with the depth right after the delete, so `Cmd+Z` in the editor undoes typing and deletes in the order they happened. `deletePages` ends the current undo step first, because the editor joins quick typing into the step before it, and the depth would not show it. Opening a page starts a new undo history, so a delete made under another history counts as depth 0: any edit in the open page is newer.
- In src/context/PagesContext.tsx, `undoDelete` also undoes the removed line only when the document is the same object as when Delete page was pressed. After any other edit or a page switch, the top undo step may be something else.
- In src/context/PagesContext.tsx, `loadArchive` drops pages that left the archive from the `Cmd+Z` list. Otherwise `Cmd+Z` in the editor would keep failing on a page that was already restored or deleted forever, and typing could not be undone.
- Changing the number of days does not clean at once, so a wrong pick can be corrected. The next cleaning uses the new number.
- In src/context/PagesContext.tsx, `deletePage` treats every id inside the deleted page (`isInside`) as deleted, because a page's sub-pages are removed with it and the backend drops their pins too.

## `src/context/TabsContext.tsx`

- In src/context/TabsContext.tsx, when the page list changes `TabsProvider` closes tabs whose pages were deleted outside the app, but keeps the selected page's tab, because a just-renamed or just-created page may be missing from a list fetched before the change.

## `src/lib/pageEvents.ts`

- In src/lib/pageEvents.ts, `PageEvent`s (created, moved, deleted) are emitted by PagesContext before it changes the selected page, so TabsContext and recent-pages listeners update ids first and a selection change never sees stale tab ids.

## `src/lib/pageTree.ts`

- `placedOrder` in src/lib/pageTree.ts returns the target level's ids with the dropped pages inserted, using the ids they have before any move; the caller must map them through the move's new ids before saving the order.

## `src/components/editor/headingLinks.ts` and `src/lib/headings.ts`

- Links follow a renamed heading when the user leaves the heading, not on each save. Saves run half a second after a pause in typing, so following them would rewrite other pages for every half-typed name.
- The editor decides which heading was renamed, because only it knows when the user is done. `pages::save` sees every pause, and an outside edit gives no before and after. So the CLI and other editors do not update heading links.
- Headings are matched by position between two lists of texts: what is equal at the start and end is kept, and the rest is a rename only when both sides have the same length and share no text. A moved heading is therefore never taken for a rename.
- A heading left empty holds the update back, so clearing a heading and typing the new name later still carries its links over.
- Two headings with the same text are told apart by GitHub's numbering (`setup`, `setup-1`), so GitHub and VS Code follow the same links. Markdown has nowhere to keep an id. When an edit changes a heading's number, its links follow. Swapping two headings with the same text swaps what their links reach.
- When a save is pending, the update waits for it instead of saving at once. A save can rename the page, and one that ran as the editor lost focus moved the sidebar row under the pointer and swallowed the click.
- Entering a heading does not trigger the update: the browser can report a click's caret together with the first keystroke, which would count a half-typed name as final.

## `src/services/pages.ts`

- In src/services/pages.ts, movePage takes "" as parentId to move a page to the top level, while createPage takes undefined (sent as null). The Rust move_page command expects a string, so callers must pass "" rather than null.

## `tests/e2e/bare-pages.spec.ts`

- A folder without a matching .md file, which a git clone or Finder can leave behind, shows in Aether as a bare page. The page file is written only on the first edit, as tests/e2e/bare-pages.spec.ts checks.

## `tests/e2e/fake-backend.ts`

- With the default "Untitled" page name template, create_page writes an empty file named Untitled, and the editor shows the title as a placeholder. Only a custom name template writes a title into the new file. The fake createPage in tests/e2e/fake-backend.ts copies the default case.
- pages::delete in src-tauri/src/pages.rs logs a failure of settings::forget_deleted and still reports the delete as done, because the files are already gone. The fake deletePage swallows the same failure.
