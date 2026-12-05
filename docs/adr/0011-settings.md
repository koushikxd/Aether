# Settings

Where settings live, their defaults, and which ones stay on one device.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/commands/settings.rs`

- commands/settings.rs patch_settings replaces only the fields in the patch and keeps the rest, and a JSON null clears an optional field.

## `src-tauri/src/pages/names.rs`

- `pages::names::expand_name_template` fills date and time tags in the local time zone but leaves `{counter}` in place, because only the caller knows which numbers are free and fills it per candidate via `template_title`.
- `pages::names::expand_name_template` fills `{monthName}`, `{weekday}` and their short forms with chrono's names, which are English regardless of the system locale.
- `pages::names::template_title` fills `{counter}` counting from 1 for the nth candidate. A name template without `{counter}` keeps its title and the file name gets a `-N` suffix instead.

## `src-tauri/src/settings.rs`

- `settings::Settings` uses `#[serde(default)]` so a settings file written by hand or by an older version keeps the fields it has and the missing ones take defaults, while a field with the wrong type fails the parse instead of being silently replaced.
- `settings::Settings` types only the fields Rust reads; the frontend's fields stay untyped in `other` and `resolveSettings` validates them. Typing them in Rust too made one mistyped appearance value (say `"interfaceZoom": "big"`) fail the whole parse, so pins, page order, and ignored folders fell back to defaults and every write refused.
- `Settings::page_order` maps each page id to its rank among its sibling pages in the sidebar, lowest first. Pages without a rank show above the ranked ones, newest first (`sortLevels` in src/lib/pageTree.ts).
- `Settings::other` is a `#[serde(flatten)]` map that keeps keys this version does not know, such as a newer version's, so saving the settings from an older app does not drop them.
- `settings::WRITE` is a global mutex held around every read-modify-write of the settings files (`update`, `resplit_private`), so the app's commands and page operations on other threads never drop each other's changes.
- `settings::read_device_file` returns defaults only when the file is missing; when it exists but does not parse it fails, so a following write never replaces and drops what the damaged file holds.
- `settings::load_for_update` fails when the settings file cannot be parsed instead of starting from defaults, because writing those defaults would replace a file this version cannot read, such as one from a newer version or with a typo.
- `settings::save` writes the settings to a temporary file in `.aether/` and renames it over `settings.json`, so the file watcher, another program, or a git operation never reads half a file.
- `settings::follow_moves` drops the sidebar rank of a page whose parent changed, because it has no place among its new siblings yet, while its sub-pages keep their ranks since they moved together with their siblings.

## `src-tauri/src/workspace.rs`

- workspace::normalize_path accepts a `file://` URL as well as a plain path, because older builds saved the workspace in config.json as a URL; both the app's restore and the CLI rely on it.
- workspace::restore keeps a saved workspace path in config.json even when the folder is missing at launch, because it may be on an unmounted drive and should open again on the next launch.

## `src/components/ai/AiEditModal.tsx`

- In AiEditModal's handleExecute, an empty Ollama model field saves ollamaModel as null, unsetting it, because the field shows the default model as its placeholder; the edit then runs with DEFAULT_OLLAMA_MODEL.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, whether the page actions row is open is stored in localStorage under PAGE_ACTIONS_KEY rather than in workspace settings. It is a device-wide preference, so the header looks the same in every workspace and window and nothing is committed to git.

## `src/components/layout/SidebarResizeHandle.tsx`

- SidebarResizeHandle only persists the width when the pointer actually moved, because the two clicks of a double-click reset would otherwise write settings that race the reset itself.

## `src/components/mobile/MobileSettings.tsx`

- The phone's ThemeGroup in MobileSettings edits the same Theme setting as desktop, stored per workspace in `.aether/settings.json`, so it syncs with the rest of the workspace.

## `src/components/settings/GeneralSettingsSection.tsx`

- `handleSaveTemplate` in GeneralSettingsSection runs on every blur, and on unmount if the field was edited since its last save, so a name changed elsewhere while Settings was open is not overwritten. It returns early when the name is unchanged to avoid saving and toasting for nothing.

## `src/components/settings/SettingsDialog.tsx`

- The default name field also saves when GeneralSettingsSection unmounts, because closing Settings or switching its tab with Cmd+digit removes the field without a blur event. An earlier `blurSettingsField` blurred the field before close only, so a tab switch dropped what was typed.

## `src/context/GitContext.tsx`

- In src/context/GitContext.tsx, `GitProvider` treats an unset `settings.gitEnabled` (null) as auto: it asks the backend `isGitEnabled`, which reports whether the workspace is a git repo. An explicit true or false in the workspace settings always wins over that detection.

## `src/context/PagesContext.tsx`

- In src/context/PagesContext.tsx, when `ignoredPatterns` changes `PagesProvider` relists pages only after `settingsSettled` resolves, because the backend lists pages using the settings on disk and ignored folders change which pages exist, and then rebuilds the search index for the same reason, whether the change came from Settings or from another device through git.

## `src/context/SettingsContext.tsx`

- In src/context/SettingsContext.tsx, `current()` returns the settings including every write started so far, read from a ref, so a handler that writes twice before a re-render builds the second write on the first instead of on stale rendered `settings`.
- In src/context/SettingsContext.tsx, `update` shows the patch immediately and then writes it; a null field in the patch clears that setting. If the write fails, the promise rejects and the provider reloads the settings on disk, undoing the optimistic change.
- In src/context/SettingsContext.tsx, `SettingsProvider` counts writes started and writes in flight, and `reload` discards a read that began before or during a local write, because that read would show the settings without the write.

## `src/context/usePersisted.ts`

- `usePersisted` in src/context/usePersisted.ts keeps device-only, per-workspace UI state in localStorage under `aether:<name>:<workspace>` and reloads it when another workspace opens. Its `parse` and `toSaved` arguments must be module-level functions, because a function that changes each render would re-run the save effect.
- `usePersistedPageIds` in src/context/usePersisted.ts is the persisted list for page ids (recent pages, the desktop and phone expanded pages): it follows moves and drops deleted pages. It only hears page events while mounted, so it is called in components that stay mounted (App's `usePageNavigation`, the sidebar's `PageTree`, `MobileApp`), and `MobileApp` hands the phone's expanded list to `MobileHome`, which unmounts while a page is open.

## `src/lib/settings.ts`

- In src/lib/settings.ts, `AppSettings.ignoredPatterns` is null when the workspace sets none, meaning the backend's default ignore list (`get_default_ignored_patterns` in src-tauri/src/commands/settings.rs) applies; the frontend does not copy that list.
- In src/lib/settings.ts, `AppSettings.gitEnabled` is null when the workspace sets none, and the backend `git_is_enabled` then decides: git is on when the workspace is a git repo.

## `src/services/settings.ts`

- In src/services/settings.ts, patchSettings writes only the fields present in the patch, and a field set to null clears that setting in .aether/settings.json. It returns the full settings after the write, so callers replace their state with the reply rather than merging.

## `src/types/page.ts`

- THEME_COLOR_KEYS in src/types/page.ts lists the theme colors a user can override, and ThemeContext sets each as the CSS variable --color-`<key>`. Renaming a key requires renaming the matching variable in App.css.
- `DEFAULT_THEME_COLORS` in src/lib/settings.ts copies App.css's default `--color-*` values instead of reading them, because the color settings show both modes at once while the page only computes the active one, and inline custom colors would mask the defaults. The theme spec compares the copy with what each mode paints.
