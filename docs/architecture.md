# Aether: Architecture

Tauri v2 app. A Rust backend owns the file system, search, and git. A React 19 + TypeScript + Tailwind frontend renders the UI, with TipTap as the editor. The frontend reaches the backend only through Tauri commands (`invoke()`) and events (`listen()`).

## Feature docs

Each covers one feature end to end: behavior, then implementation.

| Doc                                  | Covers                                                            |
| ------------------------------------ | ----------------------------------------------------------------- |
| [private-pages.md](private-pages.md) | key, encryption, the private set, exclude block, hooks            |
| [git-sync.md](git-sync.md)           | commit, pull, sync, the merge editor                              |
| [cli.md](cli.md)                     | the `aether` CLI, the agent request mailbox, install, agent skill |
| [tabs.md](tabs.md)                   | tabs, per-tab history, saved tabs                                 |
| [export-import.md](export-import.md) | copy, PDF, HTML, zip export, zip import                           |
| [notion-import.md](notion-import.md) | Notion HTML export to pages                                       |
| [android.md](android.md)             | the Android app: toolchain, phone debugging, limits               |

## Repository layout

```
src-tauri/src/
  lib.rs            module list, command-line arguments, setup, the generate_handler! list
  state.rs          AppState (workspace, settings, search index, file watcher, locks) and the
                    search index updates every command makes after a change
  window.rs         the main window (show and focus) and preview windows; opening a markdown
                    file from the OS as its page or in a preview
  commands/         the Tauri commands, one file per area: pages, settings, workspace, git,
                    vault, assets, files, transfer, notion, ai, install, system (notion, ai,
                    and install on desktop only). They parse, call the core, update the
                    search index, and emit events
  paths.rs          the leaf every module builds on, importing nothing from the crate: ids and
                    paths (`page_file`, `page_id`, `abs_path_from_id`, `id_from_abs_path`),
                    the reserved folder names (`ASSETS_DIR`, `APP_DIR`, `GIT_DIR`), hidden
                    folders, exact spelling on disk, modification times, the one walker
                    (`walk`, `page_files`, `scan`), sub-page folders, bare pages, moves
  pages.rs          page core with no Tauri types, shared with the CLI, and the one
                    orchestrator above vault, settings, relink and search: list, read, create,
                    duplicate, import, save, move, delete, search, set_private. Each op does
                    its follow-ups (links, private marks, pins)
  pages/            layout.rs (bare page files, free names, renames with sub-pages), names.rs
                    (file names, name templates, first free name), text.rs (title, preview
                    line, new page markdown; a leaf module), archive.rs (deleted
                    pages: keep, list, restore, clean)
  settings.rs       `.aether/settings.json`: load, save, update, patch, pins and the sidebar
                    order, and their split with those of private pages
  workspace.rs      opening a workspace (startup, folder picker, command line) and the app config
  watcher.rs        the file watcher: `file-change { changedIds }` and `settings-changed`
  created.rs        page creation times in `.aether/created.tsv` (private ones in
                    `.git/aether-created.tsv`): record, follow moves, backfill, union merge
  page_cache.rs     this device's cache of each page's title and preview, keyed by file
                    modification time and size, in the app data folder
  history.rs        this device's page opens and command menu picks, and `rank`, which scores
                    pages by fuzzy title match, frecency, pins, and past picks
  search.rs         the Tantivy index and `SearchResult`
  bin/aether-cli/   the `aether` CLI (`cli.rs`; `main.rs` builds it on desktop only)
  install.rs        puts the CLI on PATH and installs the agent skill
  app_dirs.rs       the app's data folders outside the workspace on desktop (config, mailbox,
                    vault keys, the Windows CLI copy), for the app and the CLI
  process.rs        `process::command`, the one way to start a child process (git, AI CLIs,
                    PowerShell), so none flashes a console window on Windows
  git.rs            git CLI wrappers (one runner; status, commit, pull, push, push_if_ahead,
                    remotes, merge helpers), each handing off to git/libgit.rs on Android
  git/libgit.rs     the same git work through libgit2, plus clone, the access token, and
                    the commit author
  git/sync.rs       commit, pull, merge finish and abort, and the whole sync, for the app and
                    the CLI
  git/conflict_markers.rs  finds git conflict markers outside fenced code
  vault.rs          private pages: encryption, the private set, exclude block, hooks, and the
                    vault steps `git::sync` calls
  key_store.rs      the `KeyStore` trait that holds vault keys and the git token, used by both
                    git and vault, so git does not import vault; `file.rs` on desktop,
                    `android.rs` on Android, an in-memory store under `cfg(test)`
  merge.rs          conflicts of an unfinished merge, public and private, for the merge editor
  agent_git.rs      CLI git requests: both halves of the mailbox (`ask`, `serve`), `answer`, and `status`
  relink.rs         rewrites relative links and image paths after moves
  export.rs         zip export (page with its sub-pages, workspace) and zip import
  notion_import.rs  Notion HTML export import
  tests.rs, vault_tests.rs, test_support.rs   cargo tests (cfg(test) only)
src-tauri/tests/cli.rs                      cargo tests that run the built CLI
src-tauri/capabilities/default.json         Tauri permissions; desktop.json holds the desktop-only ones
src-tauri/gen/android/                      the Android project (Gradle, manifest, MainActivity.kt), tracked
spikes/                                     the Android spikes: git2-sync/ and android-device/ (android.md)
skills/aether/SKILL.md                      the agent skill, embedded in the app
src/
  App.tsx           providers, global key handlers, view switching, preview window mode
  context/          SettingsContext, PagesContext, GitContext, VaultContext, TabsContext, ThemeContext,
                    useTauriEvent.ts (one listen/cleanup for backend events),
                    usePersisted.ts (per-workspace localStorage state),
                    usePageNavigation.ts (recent pages, back and forward)
  services/         thin invoke() and dialog wrappers, one file per area (pages, settings, git,
                    vault, export, ai, ...). No toasts, DOM, or rendering.
  types/generated/  command reply types, generated from the Rust structs by `cargo test` (ts-rs)
  types/page.ts     Settings (the generated BackendSettings plus frontend fields)
  types/events.ts   the backend events and their payloads
  components/       actions/, editor/, layout/, pages/, settings/, command-palette/, git/, vault/,
                    mobile/ (the phone layout), ui/, icons/
  lib/              pageIds.ts (parentOf, leafOf, isInside), errors.ts (errorMessage),
                    settings.ts (every setting's default and range, resolveSettings,
                    DEFAULT_OLLAMA_MODEL, APPEARANCE_RESET, hasCustomAppearance),
                    pageEvents.ts, pageTree.ts (page tree), handle.ts (typed handles),
                    shortcuts, asset paths, platform helpers
tests/e2e/          Playwright specs plus the fake backend
site/               the landing page: static HTML with no build, deployed on Vercel with
                    `site` as the root directory. Its URL is in index.html, robots.txt, and
                    sitemap.xml
```

### Module graph

No module cycles. `paths` and `pages::text` import nothing from the crate; `relink` imports only `paths`. `pages` is the one module that combines `vault`, `settings`, `relink`, and `search` for a page operation, as `git::sync` combines `vault`, `settings`, and `merge` for git work. Commands import `state`, never `lib.rs`.

## Backend

- The commands live in `commands/<area>.rs`, and `lib.rs` registers each one in `tauri::generate_handler![...]` near the end of `run()`. Blocking work (git, walking the workspace, zips, encryption) runs off the async runtime through `commands::blocking`, or `commands::git::with_git` / `with_vault`, which also hold `git_lock`.
- `AppState` (`state.rs`) holds the open workspace (`workspace`), the settings as last seen on disk, the file watcher, the Tantivy `SearchIndex`, a watcher debounce map, `git_lock`, and the `key_store` (`key_store::file::FileKeyStore` on desktop, `key_store::android::AndroidKeyStore` on Android, or an in-memory store under `cfg(test)`). `require_workspace()` gives the open workspace, or the error "Open a workspace first.", which every command that needs one returns when none is open. Commands update the search index through `AppState::index_page`, `unindex_pages`, `reindex_moved` and `reindex_all`, which log a failure: the files are the truth and the change already happened. Only `rebuild_search_index`, which the app runs when the ignored folders change, reports its failure. Tauri's builder manages `AppState` before any plugin, so every handler finds it.
- `pages.rs` holds the page rules, and the app's commands and the CLI both call it. `PageError` types its failures (`NotFound` reads "Page not found. It may have been moved or deleted.").
- Titles: `pages::text::display_title` is the title the app shows, without markdown syntax (`**Bold** plan` reads `Bold plan`), `&nbsp;` or zero-width spaces, and "Untitled" when nothing is left. `pages::list`, `read`, save and `search` return it, so the frontend has no copy of the rule. A bare page's title is its folder name as is. The file name follows the heading as written (`extract_title`). The fake backend's `displayTitle` mirrors it; `src-tauri/src/pages/display_titles.json` holds the cases both the cargo test and `display-titles.spec.ts` run.
- `page_path(id)` returns a page's absolute path: its file, or a bare page's folder (`pages::on_disk`). The sidebar's Copy file path and the info panel both copy it (`components/pages/copyPagePath.ts`).
- `create_page(parentId)` and `move_page(id, parentId)` take the parent page's id (`""` or none for the top level). `import_file_to_workspace` copies a markdown file into the workspace as a top-level page, for the preview window's Add to workspace.
- Page ids are paths relative to the workspace, with `/` separators and no `.md`. `paths::id_from_abs_path` and `paths::abs_path_from_id` convert, and the latter rejects path traversal. App folders (`.git`, `.aether`, `.obsidian`, `.trash`, `assets`) and the user's ignored folders never hold pages. `paths::page_files` is the one walker over page files.
- A sub-page folder is `Page/` next to `Page.md` (`sub_page_dir`). Renames and deletes move or remove both. After a delete or move, `remove_empty_sub_page_dir` removes the old parent's `Page/` when it is empty and `Page.md` exists.
- A bare page is a folder with no matching `.md` (`bare_page_dir`). `list_pages` lists it with its folder name as title and the folder's mtime. `read_page` returns `# <name>` without writing. `save_page` writes the file on the first save, and `create_bare_page_file` writes it first in `move_page` and `pages::set_private`. `delete_page` removes the folder.
- Settings: `settings.rs` reads `.aether/settings.json` on every `get_settings` and never creates `.aether/` to read. Writes go through `settings::update`, which serializes read-modify-write. The frontend writes partial patches (`patch_settings`), pins (`set_page_pinned`), and the sidebar order of one level (`set_page_order(ids)`, which ranks `ids` 0, 1, 2... in `pageOrder`, a map of page id to rank). `move_page`, `delete_page`, and a renaming `save_page` update the pins and ranks themselves (`settings::follow_moves`, `settings::forget_deleted`); a page that changes parent loses its rank, so it shows first among its new siblings until placed. Pins of private pages are split out to `.git/aether-pins.json`, and their ranks to `.git/aether-page-order.json`, on save (`settings.rs` asks `vault::private_pages` which are private), and merged back on load. `pages::set_private` and `git::sync::commit` re-split them (`settings::resplit_private`). Rust types only the fields it reads (`gitEnabled`, `pinnedPageIds`, `pageOrder`, `defaultPageName`, `ignoredPatterns`); every other key, including all appearance fields, rides through load, patch, and save untouched in `Settings::other`, and the frontend's `resolveSettings` is their one validator. A patch value of null removes the key. A missing field takes its default and keeps every other field; only a mistyped Rust field or broken JSON makes the file unreadable, so a mistyped appearance value falls back to its default in the frontend and leaves pins, order, and ignores working. A write refuses, with a sentence naming the file, when `.aether/settings.json`, `.git/aether-pins.json`, or `.git/aether-page-order.json` exists but does not parse (a typo, or a value from a newer version): `settings::update` and `resplit_private` read through `load_for_update`, so a write never replaces a file this version cannot read. For `.aether/settings.json` the sentence is "Aether cannot read .aether/settings.json (...). Fix or delete that file, then try again." `settings::load`, for showing and using the settings, falls back to the defaults meanwhile.
- `list_pages` returns the pages in no order. The frontend sorts them (see Frontend).
- Device data: each workspace has a folder in the app data folder, `workspaces/<first 8 bytes of the SHA-256 of its path, in hex>/` (`workspace::data_dir`), holding `page-cache.json` and `search-history.json`. Both include private pages' ids and titles, and the cache their preview lines: they never enter the workspace, so git never sees them (ADR 0016). `pages::list_cached` reads only the files whose modification time or size changed since the cache saw them, and `AppState::list_pages` saves the cache when it changed. `AppState` keeps the last list (`last_listed`); a plain `save_page` patches the saved page's title, preview, and modified time in it (`AppState::saved`) and returns `preview` with the page, so the frontend patches its list too and lists nothing again.
- Created times: `list_pages` gives each page `created`, from `.aether/created.tsv` (one `<unix secs>\t<id>` line per page), else the file's birth time, else its modification time. `create_page`, import, and duplicate record the time; moves and deletes follow (`created::follow_moves`, `forget_deleted`). When a workspace opens, `created::backfill` records the pages it lacks, at the earlier of their birth time and the commit that first added them, and `ensure_union_merge` adds `/.aether/created.tsv merge=union` to `.git/info/attributes`, so two devices adding lines never conflict; when a union leaves two lines for one page, the earliest wins. Lines of private pages go to `.git/aether-created.tsv` instead, split like pins (`created::resplit_private`).
- Ranking: `rank_pages(query, limit)` ranks the last list in memory (`history::History::rank`): a nucleo fuzzy score on the title, times a boost for frecency (opens weighted by age), pins, and how often the user picked that page for this query or one it starts with. An empty query lists the most opened pages. `record_page_open(id, query?)` records an open, and the query it was picked for; `clear_search_history` forgets both. Moves and deletes carry the history along. The CLI does not use it.
- Search: an in-memory Tantivy index (`Index::create_in_ram`), since it holds private pages' text, rebuilt when a workspace opens (`search::open`) and updated on save, create, delete, and watcher events. Nothing of it is written to disk. Queries are phrase-prefix over the title, then the content. `pages::search` asks the index and falls back to a substring search over the files when the index finds nothing or fails (it also finds parts of words inside a word). The CLI calls it without an index.
- File watcher (`notify`): reports a path once it has had no event for 500 ms, so a burst reads as the file it ends with (a sync moves private pages out of the workspace and back within milliseconds). A page gone into the sync stash (`.git/aether-stash`) is not reported; the unstash reports it. Each watcher has its own pending paths, and drops them once its workspace is no longer open. It updates the index and emits `file-change` with payload `{ changedIds: string[] }` (page ids; nothing else). When another program changes `.aether/settings.json`, it reloads the settings in `AppState` and emits `settings-changed`, so the app does not write old pins back.
- `open_url_safe`, `open_in_file_manager`, and `open_asset` open through `tauri_plugin_opener`'s free functions (`open_url`, `open_path`). The plugin is not initialized and has no JS permissions; the free functions need neither.
- AI: two commands, `ai_check(provider)` and `ai_execute(provider, pageId, prompt, model)`, which returns the CLI's reply or a sentence saying why it failed. `src/components/ai/AiEdit.tsx` is the whole feature on the frontend (`openAiEdit(provider)`); it saves pending edits before the CLI reads the page and reloads the page after. Provider names, icons, and install links live in `src/components/ai/providers.ts`. `execute_ai_cli` (`commands/ai.rs`) runs the CLI with `tokio::process`, writes the prompt to stdin in its own task while `wait_with_output` drains stdout and stderr, decodes both lossily, and kills the CLI (`kill_on_drop`) after 5 minutes. The Ollama model is `settings.ollamaModel`, resolved to `DEFAULT_OLLAMA_MODEL` in `lib/settings.ts` when unset; Rust has no default. The Edit with AI dialog passes the model to run, and an emptied model field unsets the setting.
- `git_lock` serializes git work for the app and CLI agent requests (see [git-sync.md](git-sync.md)).
- Git: `git.rs` runs the `git` program on desktop. On Android, which has none, each of its functions hands off to `git/libgit.rs` (libgit2 over HTTPS with an access token). Callers (`git::sync`, `vault`, `merge`) never pick a backend. Differences and the clone, token, and author commands: [git-sync.md](git-sync.md#android-libgit2).
- Desktop only: `#[cfg(desktop)]` gates the modules Android cannot run (`agent_git`, `install`, `notion_import`, `commands::ai`, `commands::install`, `commands::notion`), their entries in `generate_handler!`, the single-instance, updater, process (restart after an update), and window-state (the main window's size, position, and maximized state) plugins, and preview windows (`window::create_preview_window` returns an error on mobile). The CLI binary's `main` is empty on mobile. Their dependencies (`tauri-plugin-updater`, `tauri-plugin-process`, `tauri-plugin-window-state`, `tauri-plugin-single-instance`, `clap`, `dirs`, `scraper`, `ego-tree`) sit in `Cargo.toml`'s non-mobile target section, and permissions for desktop-only plugins go in `capabilities/desktop.json`, so Android neither builds nor grants them. A new desktop-only command needs all three.
- Android only (`Cargo.toml`'s `target_os = "android"` section): the key store, `keyring-core` with `android-native-keyring-store` (SharedPreferences encrypted with an Android Keystore key, left out of backups by `gen/android/.../res/xml/backup_rules.xml` and `data_extraction_rules.xml`); `libgit2-sys`, `openssl`, and `foreign-types` for `libgit::load_android_cas`, which setup runs before any sync to hand the system CA certificates to libgit2's OpenSSL; and `jni`, through which `set_title_bar_theme` calls `MainActivity.setDarkBars` so the status bar icons follow the app's theme.
- Other events: `set-workspace` (from `aether open`), `select-page` (open a page the OS or the CLI handed the app), `git-state-changed` (after an agent request), `notion-import-progress`, and `links-not-updated` (the page ids whose links a rename or move could not rewrite, which PagesContext names in a warning).

## Frontend

- Provider order in `App.tsx`: `SettingsProvider` > `ThemeProvider` > `TooltipProvider` > `PagesProvider` > `GitProvider` > `VaultProvider` > `TabsProvider`. Preview windows (`?mode=preview&file=...`) render `PreviewApp` without the workspace providers.
- Contexts hold state and actions and render no components. Backend events go through `useTauriEvent` with types from `src/types/events.ts`.
- `SettingsContext` is the one settings store. It loads the workspace's settings once per workspace (PagesContext reloads it when a workspace opens and with each page list) and on `settings-changed`, and hands out `settings`, every field resolved by `resolveSettings` in `src/lib/settings.ts`, where each default and range (zoom 0.7 to 1.5 in 0.05 steps, editor width from 480 px, sidebar width, font size, line height, theme colors) is defined once. Writes (`update`, `setPinned`, `setPageOrder`) show at once and are confirmed by the command's reply. A reload that started before a write does not undo it, and a field that did not change keeps its identity, so effects keyed on one field skip unrelated writes.
- `PagesContext` splits data and actions into two contexts (`usePagesData`, `usePagesActions`, or `usePages` for both), so action consumers do not re-render on data changes. Its `pages` are sorted there, pinned first and then newest first, from the listed pages and `pinnedIds`, so a pin or unpin reorders them without listing again. Pins come from SettingsContext, which reloads with every list. When `ignoredPatterns` changes it lists the pages again, after the write lands. A `file-change` for the open page reads the file and counts as external only when it holds something the app did not load or write, so its own saves never reload the open page and an agent's edit right after one still does. Actions that change pages wait for the editor's pending save, show their failure as a toast (`errorMessage` from `src/lib/errors.ts`), and resolve to false then.
- `GitContext` owns git status, commit, sync, and the merge editor's state. A sync is `git_sync`, which returns a `SyncOutcome`; `conflicts` opens the merge editor. `git_finish_merge` finishes the merge and pushes, and returns the same shape. It reads `gitEnabled` from SettingsContext and asks `git_is_enabled` only while the setting is unset. Its actions share one runner (busy flag, error, status refresh). It exposes `conflicts`, `finishMerge`, and `abortMerge`; App renders the merge editor. Each action (`commit`, `initRepo`, `setGitEnabled`, the remote actions) resolves to its failure sentence or null, so callers toast the backend's reason. It refreshes status 1000 ms after a `file-change` event and fetches every 60 s when a remote exists.
- `VaultContext` holds the private pages status (`privateIds`, `privateRoots`), which key dialog to show (`dialog`) and its actions, and `makePrivate` / `makePublic`. `isPrivate(id)` (under a private mark) and `containsPrivate(id)` are the one place the editor and the row menu ask. A failed status read shows one toast. `VaultDialogs` in `components/vault/KeyDialogs.tsx`, mounted by App, renders the dialogs. It refetches status when the page list or git status changes.
- `TabsContext` holds the open tabs and each tab's history, and keeps the active tab and `PagesContext`'s selected page in step. PagesContext tells it about created, moved, and deleted pages through `src/lib/pageEvents.ts`. See [tabs.md](tabs.md).
- `ThemeContext` applies the appearance settings from SettingsContext to the document (theme class, fonts, widths, zoom, title bar color) and offers their setters. It is the one writer of `--sidebar-width`; the resize handle previews a drag through `previewSidebarWidth`. App.css keeps the default theme colors for first paint, and the context sets only the colors the user changed; `DEFAULT_THEME_COLORS` in `lib/settings.ts` repeats them for the color settings, which show both modes at once, and `tests/e2e/theme.spec.ts` fails when the two differ. Reset appearance writes `APPEARANCE_RESET` (every appearance field null), so a reset leaves `.aether/settings.json` without them; the Reset button shows while any of them resolves to other than its default (`hasCustomAppearance`). A failed appearance write shows its sentence as a toast.
- The editor (`components/editor/Editor.tsx`) saves 500 ms after the last edit, in rich text or source mode, through `save_page`. One pending save holds the latest edit; switching pages, closing the editor, and every page action flush it first. On a `file-change` for the open page it reloads the page, unless it has unsaved edits. Then it holds them (`heldRef`), saves nothing, and opens `ChangedElsewhereDialog` until the user picks Load the new version or Keep my edits, or opens another page.
- Phone layout: on Android, or in a window 640 px wide or less (`useMobileShell`), App renders `components/mobile/MobileApp.tsx` instead of the sidebar, tabs, and command menu, with no `TabsProvider`. It drills down one screen at a time: home (pins and the page tree, collapsed by default with the expanded pages kept in `MobileApp` by `usePersistedPageIds`, so a rename while a page is open keeps them, and a bottom bar with search and New page above the keyboard), the page with its sub-pages, settings. A drill-down slides the screen in from the right and Back from the left (`mobile/screenSlide.ts`): `slideTo` marks the change the user asked for, so a rename, which also changes the screen, does not slide, and the slide plays through `animate()` because keying the screen would remount the editor and drop its pending save. The page's app bar has Back, a three-dots button, and the sync state only when it fails or has conflicts. The page's sub-pages ride in the editor's `aboveContent` slot, so they scroll away with the text. The three-dots sheet (`mobile/PageActionsSheet.tsx`) runs the desktop row menu's actions that fit a phone through the same code (`openMovePicker`, `confirmDeletePages`, `makePrivate`); on a sub-page its View breadcrumbs opens a second sheet listing the path. On the phone every `AlertDialogContent` is a bottom sheet (`ui/BottomSheet.tsx`); Back closes an open sheet before it navigates. Back, on screen or Android's system Back (`useSystemBack`, through `onBackButtonPress`), goes up one level; at home Back is left to Android, which closes the app. The editor takes `mobile` slots and then shows no block handle, selection toolbar, or page bar (breadcrumbs and the page menu). In their place, `editor/MobileToolbar.tsx` sits above the soft keyboard while the editor has focus, pinned to `window.visualViewport` (the keyboard shrinks it and leaves the layout viewport alone): insert block (a sheet of the slash menu's `SLASH_COMMANDS`), text style, turn into, image (a file input whose file takes the pasted-image path), undo, redo, link to page (`pageHref`, as a sub-page link), indent, outdent, delete block, and close keyboard. With no workspace on Android, the clone screen (`git_clone_workspace`, then `set_workspace`) replaces the folder picker.
- App renders the Home view (`components/layout/Home.tsx`) when no page is open, and the editor otherwise. The editor's markdown helpers (`editorMarkdown`, `changedTargets`, `withChangedTargets`) are in `components/editor/markdown.ts`; `lib/assetPaths.ts` holds only path logic and imports no components. `components/ui/` holds primitives that import no context or service; the toaster is `components/layout/Toaster.tsx` and the code copy button `components/editor/CodeCopyButton.tsx`.
- Cmd+click on a web link opens it through `open_url_safe` (services/system `openUrl`), so Rust's http/https/mailto allowlist is the only one.
- Every command is an `AppAction` (`src/components/actions/actions.ts`): `label`, `icon`, `shortcut` (an id in `src/lib/shortcuts.ts`), `view` (the command menu sub-view it shows in), `opens` (a sub-view it opens), `scope`, `takesKey`, `enabled`, `run`. `useAppActions` (`components/actions/useAppActions.tsx`) lists the main window's actions in command menu order; `editorActions(hasPage)` there are the editor's (find, replace, add link, source mode, the copy and export menu and each of its entries) and the preview window reuses them. `useShortcutKeys` (`components/actions/useShortcutKeys.ts`) is the one key dispatcher for both windows: on a keydown it runs the first action whose shortcut matches, whose scope allows the place, and whose `takesKey` accepts it. The command menu lists every action with a label whose `view` is the open sub-view. A label is all an action needs for a menu row; a shortcut id is all it needs for a key. `src/lib/shortcuts.ts` holds every key combo and description and drives both shortcut lists; widgets with their own keys (the command menu list, the move picker, the find bar, suggestion lists) keep them local. Settings and the command menu are Radix dialogs, so the menu stacks over Settings the way a confirm dialog does: Radix sends Esc, focus, and clicks to the top layer. The menu still handles Esc in its own key handler, because Radix learns which layer is on top a render late. `inDialog` leaves out `[data-command-menu]`, whose shortcuts switch its views.
- Components reach one another through typed handles (`createHandle` in `src/lib/handle.ts`), not window events or DOM queries:
  - `pageList` (`components/pages/pageList.ts`, provided by `PageTree`): `step`, `focus`, `blur`, `hasFocus`, `contains`, `expand`, `reveal(id, how)` (expands the parents, then scrolls to and flashes the row as asked)
  - `revealInSidebar` (`components/pages/revealInSidebar.ts`, provided by `AppContent`): shows the sidebar, then calls `pageList.reveal`. The page menu, a tab's menu, `Cmd+Shift+E`, and the command menu use it; Keep sidebar in sync calls `pageList.reveal` directly so a hidden sidebar stays hidden.
  - `editorHandle` (`components/editor/editorHandle.ts`, provided by `Editor`): `focus`, `contains`, `inFindBar`, `find(replace)`, `openLink`, `toggleSourceMode`, `openExportMenu`, `runExport(id)`
  - `settingsTabs` and `settingsSearch` (`components/settings/tabs.ts`, provided by `SettingsDialog`): show a settings tab by index, focus the Settings search. The search matches `SETTINGS_SECTIONS` (`components/settings/search.ts`) and scrolls to the `h2` whose text is the section's title, so a renamed heading needs its entry renamed too; `settings-dialog.spec.ts` opens every entry.
  - `openMovePicker(ids)` in `MovePageDialog`; `confirmDeletePages(ids)` in `DeletePagesDialog`, the one delete confirmation
- The sidebar tree is `components/pages/PageTree.tsx`. Its Pinned and Pages headers (`components/pages/SectionHeader.tsx`) collapse their lists and hold the sort button (`components/pages/sidebarSort.ts`). `buildPageTree` in `src/lib/pageTree.ts` nests each page under its parent and sorts the top level by the chosen sort. In Manual order, top-level pages without a rank in `settings.pageOrder` come first, newest created first, then ranked pages by rank; sub-pages always list ranked pages first, then unranked ones oldest created first, so a new sub-page lands at the bottom. Any other sort applies to the top level only and turns off placing top-level rows (a drop still nests). `sortPinned` orders Pinned by `pinnedAt`, then the pin list. `visibleRows` flattens the expanded tree, and `@tanstack/react-virtual` mounts only the rows near the viewport, at a fixed `ROW_HEIGHT`, so a 10,000-page tree renders like a short one; `pageList.reveal` and `step` scroll through the virtualizer. The sidebar's `DndContext` finds the droppable under the pointer (`pointerWithin`). A drop on a tree row's top or bottom quarter (`placeTarget` in `components/pages/placeTarget.ts`, which `PageTree` also reads through `useDndMonitor` to draw the drop line) calls `pageList.place` (`usePlacePages` in `components/pages/usePlacePages.ts`): it moves the pages that are not yet on the row's level, then `orderPages` (PagesContext) ranks the whole level, as `placedOrder` computes it. A drop anywhere else on a row nests, as before. The tree expands to show the selected page. `Up` and `Down` pressed outside the tree call `pageList.step`, which selects the next visible row. `useMovePages` in `components/pages/MovePageDialog.tsx` moves pages for both a drop in the sidebar and the Move to picker: it calls `move_page` for each page `pagesToMove` (in `lib/pageIds.ts`) keeps, then `pageList.expand` on the target, so the moved pages stay visible. The phone's home (`mobile/MobileHome.tsx`) has its own `DndContext` around the Pages tree: a `TouchSensor` lifts a row after a 250 ms hold, `placeTarget` with an edge of 0.5 sends every drop next to a row, and the same `usePlacePages` places it.
- The command menu and the phone's search ask `rank_pages` for titles (`components/pages/useRankedPages.ts`) and `search_pages` for body text, shown below under "In page text". Opening a result calls `notePick` (PagesContext), so the next `selectPage` records the open with the query that found it.
- Recent pages, open tabs, collapsed pages, the sidebar sorts (`pageSort`, `pinnedSort`), and collapsed headers (`collapsedSections`) are in `localStorage`, per workspace, under `aether:<name>:<workspace>` (`src/context/usePersisted.ts`). Tab state never goes in `.aether/settings.json`, which is committed.

## Data on disk

| Location                                                | What                                                              | Committed to git          |
| ------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------- |
| `{APP_DATA}/config.json`                                | workspace path                                                    | n/a                       |
| `{APP_DATA}/agent/requests/`, `responses/`              | CLI git requests and the app's replies, `<id>.json`               | n/a                       |
| `{APP_DATA}/workspace/`                                 | the workspace on Android, cloned by `git_clone_workspace`         | n/a                       |
| `{APP_DATA}/workspaces/<hash>/page-cache.json`          | titles and previews by file stamp, private pages included         | n/a                       |
| `{APP_DATA}/workspaces/<hash>/search-history.json`      | page opens and command menu picks, private pages included         | n/a                       |
| `{WORKSPACE}/**/*.md`, `{WORKSPACE}/assets/`            | pages and their assets                                            | yes, except private files |
| `{WORKSPACE}/.aether/settings.json`                     | per-workspace settings (pins of private pages removed)            | yes                       |
| `{WORKSPACE}/.aether/created.tsv`                       | when each page was created (private pages removed)                | yes, merged by union      |
| `{WORKSPACE}/.aether/vault/vault.json`                  | vault id and key check                                            | yes                       |
| `{WORKSPACE}/.aether/vault/files/<id>.enc`              | one encrypted private file each                                   | yes                       |
| `{WORKSPACE}/.aether/vault/roots/<id>.enc`              | one encrypted private mark each                                   | yes                       |
| `{WORKSPACE}/.aether/vault/.gitattributes`              | `*.enc binary`                                                    | yes                       |
| `{WORKSPACE}/.git/aether-vault.json`                    | marks and per-file cache for this device                          | no                        |
| `{WORKSPACE}/.git/aether-pins.json`                     | pins of private pages                                             | no                        |
| `{WORKSPACE}/.git/aether-page-order.json`               | sidebar ranks of private pages                                    | no                        |
| `{WORKSPACE}/.git/aether-created.tsv`                   | created times of private pages                                    | no                        |
| `{WORKSPACE}/.git/aether-pinned-at.json`                | when each private page was pinned                                 | no                        |
| `{WORKSPACE}/.git/aether-archive/<key>/`                | one deleted page each: `entry.json`, `page.md`, `pages/`          | no                        |
| `{WORKSPACE}/.aether/archive/<key>/`                    | the same, when the workspace has no `.git` folder                 | no, ignores itself        |
| `{WORKSPACE}/.git/info/attributes`                      | `/.aether/created.tsv merge=union`                                | no                        |
| `{WORKSPACE}/.git/info/exclude`                         | block between `# aether-private-begin` and `# aether-private-end` | no                        |
| `{WORKSPACE}/.git/aether-stash/`                        | private plaintext held aside during a pull                        | no                        |
| `{WORKSPACE}/.git/hooks/pre-commit`, `pre-merge-commit` | Aether's leak guard                                               | no                        |

## Main flows

### Open a workspace

`workspace::open` runs for `set_workspace`, for a folder on the command line, and at startup (`workspace::restore`). It loads `.aether/settings.json`, runs `vault::decrypt` (which calls `sync_plaintext` when this device has the key), allows the workspace in the asset protocol scope, builds the search index in memory, and starts the file watcher. The workspace opens even when decrypting, the index, or the watcher fails: each failure is kept as a sentence in `AppState::workspace_problems`. The frontend then lists pages, reads the settings, and takes those problems (`take_workspace_problems`, which empties them) to show as toasts. Vault errors name no page, so the toasts carry no private name.

### Save and rename

`pages::save` derives the file name from the first heading. When the name changes, it writes in place first, then renames the file and its sub-page folder, then `relink::relink_pages` rewrites links across the workspace, `vault::follow_moves` updates private marks, and `settings::follow_moves` updates pins and sidebar ranks. `vault::page_saved` refreshes the exclude block when a private page starts using a new asset. Moves (`pages::move_page`) use the same path. Deletes (`pages::delete`) call `vault::prune_marks` and `settings::forget_deleted`. The watcher then reports the settings file change as `settings-changed`, and SettingsContext reloads.

A follow-up runs after the files changed. When a private-page follow-up fails (`vault::page_saved`, `follow_moves`, `prune_marks`), save, move and delete return an error such as "The page moved, but its private-page marks could not follow it: (cause). If this page or its sub-pages were private, mark them private again before you commit.", since plaintext could otherwise reach git. A pin that fails to follow is only logged.

## Tests

- `bun run test:e2e`: Playwright against `bun run dev` on port 1420. `tests/e2e/app.ts` injects `fake-backend.ts`, which mocks IPC with an in-memory workspace. `fake-vault.ts` (seeded via `window.aetherFakeVault`) and `fake-merge.ts` (`window.aetherFakeConflicts`) add the vault and conflict commands. An unhandled command fails the test. With no workspace (`app.bootWithoutWorkspace()`), the commands that need one reject with "Open a workspace first.", as the backend does. `app.fail(cmd, message)` makes later calls to a command reject with `message`. The `mobile` project (Pixel 7, `tests/e2e/mobile/`) runs the phone layout; `bun run test:e2e --project mobile` runs only it.
- `bun run test:rust`: `cargo test`. `tests.rs` covers commands through `test_support::TestWorkspace`. `src-tauri/tests/cli.rs` runs the built CLI against temp workspaces and writes each transcript to `test-results/cli/`. `vault_tests.rs` runs real git repos and clones in temp dirs with the in-memory key store.
- `bun run test` runs both. See `tests/README.md` for helpers and artifacts.
- `bun run test:perf` (`playwright.perf.config.ts`, one worker) times boot, page opens, the command menu, sidebar scrolling, and typing at 2,000 and 10,000 pages; `bun tests/perf/collect.ts <label>` writes its numbers to `tests/perf/perf-e2e-<label>.json`. `PERF_LABEL=<label> cargo test --release --lib perf_page_list -- --ignored --nocapture` in `src-tauri` times the backend the same way.
