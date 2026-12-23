# Performance

Typing must feel instant. These decisions trade work, memory, or freshness for speed.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/state.rs`

- `AppState::search_index` is an `RwLock<Option<SearchIndex>>` whose write lock is taken only to swap workspaces; searches and index updates both take the read lock (the Tantivy writer has its own mutex), so they run side by side.
- `state::rebuild_index` takes only the search index lock rather than `AppState`, so the `rebuild_search_index` command can move it into a blocking task off the async runtime.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, editorProps is memoized because TipTap's useEditor compares editorProps by identity and updates the ProseMirror view whenever it receives a new object, which would happen on every render.

## `src/components/editor/FileCard.tsx`

- In src/components/editor/FileCard.tsx, the module-level sizes map caches each asset's size by absolute path for the session and never invalidates it. This relies on copy_file_to_assets giving new assets a suffixed name when the name is taken, so a given path keeps referring to the same file.

## `src/components/editor/lowlight.ts`

- src/components/editor/lowlight.ts registers only a selected set of highlight.js languages rather than the full set, to keep the bundle small. Other fence languages still round-trip but get no syntax colors.

## `src/components/editor/pageSource.ts`

- In src/components/editor/pageSource.ts, usePageSource memoizes the preview page on its individual fields, because the preview prop is a new object on every render and memoizing on it would rebuild the page and reload the editor each time.

## `src/components/layout/Sidebar.tsx`

- In src/components/layout/Sidebar.tsx, the pointer sensor options `POINTER` live outside the component because dnd-kit memoizes on that object; a new object each render would re-render every page row in the tree.

## `src/components/pages/PageTree.tsx`

- PageTree flattens the expanded tree into rows (`visibleRows`) and mounts only those near the viewport with `@tanstack/react-virtual`. Before, every row of every expanded level was mounted: booting a 10,000-page workspace with its projects expanded took 14.8 s to the first row, and typing hit a 299 ms long task when a save relisted. Virtualized, boot takes 0.6 s and typing has no long task. Offscreen rows are not in the DOM, so specs scroll the sidebar before they look for one.
- Rows have a fixed height (`ROW_HEIGHT`, titles truncate), so the virtualizer positions them by index and never measures one.
- The overscan is 6 rows. At 12, jumping the scroll by a twentieth of a 2,000-page tree mounted enough new rows (each with its drag, drop, and context menu hooks) for a 61 to 68 ms long task; at 6 no task passes 50 ms.
- PageTree keeps its previous tree object when `sameRows` says the visible rows did not change, because every save relists pages with a new preview and modified time that no row shows; keeping the tree lets memoized rows skip re-rendering, which took over 200 ms in a 1,320-page workspace.

## `src/components/pages/usePageRowClick.ts`

- `usePageRowClick` reads ordered ids, selection mode, and the selected page through a latest ref at click time, so the handler identity stays stable and a large tree's memoized rows skip re-rendering.

## `src-tauri/src/page_cache.rs`

- `list_pages` reads a page's file only when its modification time (in nanoseconds) or size differs from the cached stamp, and keeps titles and previews in `page-cache.json` in the app data folder, so a new launch lists 10,000 pages in about 46 ms instead of 238 ms. A stamp is not a hash: an edit that keeps the size within the same nanosecond would show a stale title until the next change, which no editor does.
- `AppState::last_listed` keeps the last list, and a plain save patches its entry, so `rank_pages` and `find_pages` rank the list in memory (0.5 ms at 10,000 pages for the titles) instead of walking the workspace per keystroke.

## `src-tauri/src/pages/backlinks.rs`

- `LinkIndex` lives in memory and is brought up to date when backlinks are asked for, by comparing each file's modification time and size, instead of being patched by every save, rename, move, delete, and watcher event. One missed event would leave a wrong list; a walk cannot miss one. At 10,000 pages the first call takes about 300 ms and later ones about 40 ms, off the UI thread.
- Backlinks return at most 200 rows with the full count, so a page that thousands of others link to does not mount thousands of menu rows.

## `src-tauri/src/pages/versions.rs`

- The list has no limit and no index. 10,000 commits with 2,010 versions of one page took 1.2 s in a debug build, and a commit that left the page's file alone costs one tree lookup.

## `src/context/PagesContext.tsx`

- In src/context/PagesContext.tsx, `savePage` patches the saved page's title, preview, and modified time into the list from the save's reply (`patchSaved`) instead of listing the workspace again; only a rename, which moves ids, schedules the debounced refresh.

- In src/context/PagesContext.tsx, `keepUnchanged` keeps the previous object for every page whose title, preview, and modified time are unchanged, because the page list is refreshed after every save and re-rendering every sidebar row in a large workspace stalls typing.
- In src/context/PagesContext.tsx, page data and page actions live in two contexts, `PagesDataContext` and `PagesActionsContext`, so components that only call actions do not re-render on every page data change.
- In src/context/PagesContext.tsx, `PagesProvider` sorts pinned pages first in a `useMemo` over the listed pages and `pinnedIds`, so pinning or unpinning reorders the sidebar without listing pages from the backend again.
- In src/context/PagesContext.tsx, `savePage` schedules a 300 ms debounced `refreshPages` instead of refreshing after each save, so rapid saves while typing do not each list the whole workspace.
- In src/context/PagesContext.tsx, `usePages` merges data and actions and so re-renders on every page data change; components that only call actions use `usePagesActions` instead.

## `src/context/SettingsContext.tsx`

- In src/context/SettingsContext.tsx, `show` keeps each unchanged field's previous value and the previous object when nothing changed, so memoized children and hooks that depend on one setting skip the work caused by another setting's change. Every `useSettings` consumer still re-renders, because the context value is one object.

## `src/context/ThemeContext.tsx`

- In src/context/ThemeContext.tsx, `previewSidebarWidth` sets the CSS variable directly without saving, so dragging the sidebar edge does not write the workspace settings file on every move; the width is saved once with `setSidebarWidthPx`.

## `src/context/VaultContext.tsx`

- In src/context/VaultContext.tsx, `VaultProvider` keeps the previous status object when a refetch returns an identical status, so `privateIds` and `privateRoots` stay the same sets and a large sidebar's memoized rows skip re-rendering after every save.

## `src/lib/settings.ts`

- In src/lib/settings.ts, `resolveSettings` returns shared module-level empty objects (`NO_COLORS`, `NO_PINS`, `NO_ORDER`) for unset fields, so an unset field keeps the same identity across reads and consumers memoized on it do not re-render.

## `vite.config.ts`

- vite.config.ts raises chunkSizeWarningLimit to 1000 KB because the TipTap editor chunk is large by nature and already split into its own group.
