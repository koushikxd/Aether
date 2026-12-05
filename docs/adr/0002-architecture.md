# Architecture and frontend state

How the app is put together: thin Tauri commands over a shared core, startup order, and how React state stays correct when async work outlives a render.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/commands/ai.rs`

- commands/ai.rs execute_ai_cli sets kill_on_drop so that when the 5 minute timeout drops the child, the AI CLI process is killed instead of left running.
- commands/ai.rs execute_ai_cli writes the prompt to stdin on a separate task while stdout and stderr drain, so the CLI never blocks on a full pipe; dropping stdin afterwards sends EOF.
- A pipe holds about 64 KB, so a CLI that fills stderr before closing stdout deadlocks any reader that drains only stdout first; the test a_cli_that_fills_stderr_before_stdout_still_finishes guards execute_ai_cli against this.

## `src-tauri/src/commands/mod.rs`

- Tauri commands in src-tauri/src/commands/ stay thin: each parses its arguments, calls the core, updates the search index, and emits the events the frontend listens for.

## `src-tauri/src/lib.rs`

- In `lib.rs` `handle_cli_args`, each caller says how a folder opens. At startup no page is open, so it calls `workspace::choose`. When the app is already running (the single-instance plugin forwards a later launch's args), it only emits `set-workspace`, and the frontend switches through `setWorkspace`, which saves the page being typed first. Switching in Rust first would let that save land in the new workspace. A later launch calls `workspace::open_from_launch`, which emits `set-workspace` only once the main window has called `main_window_ready`, after its listener is registered; before that it switches in Rust with `workspace::choose`, since no page can be open yet, and Tauri drops events no listener hears. `AppState::main_window_listening` is held across the check and the switch, so `main_window_ready` returns either the old workspace before a later launch emits, or the new one.
- In `lib.rs` `run`, `AppState` is registered with `.manage` before any plugin, so every handler, including the single-instance plugin's callback, can find it.
- The main window starts hidden (`visible: false` in tauri.conf.json). In `lib.rs` setup, a file opened from outside the workspace shows only its preview window, unless no workspace is set yet: then the main window shows too, so a new user can pick one in the WorkspacePicker.

## `src-tauri/src/paths.rs`

- `paths.rs` owns where pages live on disk (ids and paths, folders that hold no pages, sub-page folders, bare pages, and the one walk over a workspace) and imports nothing from the crate, so every other module, including the CLI, can build on it without cycles.
- `paths::walk` is the one walk over a workspace: every lister (sidebar, search, CLI, vault) uses it so they find the same pages, skipping reserved and ignored folders plus any folders the `keep` callback refuses.

## `src/components/editor/pageSource.ts`

- In src/components/editor/pageSource.ts, PageSource.assetWorkspace resolves to the open workspace even for a preview file outside it, so images and files inserted while previewing are copied into that workspace's assets/.

## `src/context/GitContext.tsx`

- In src/context/GitContext.tsx, `GitProvider` copies `workspace` and `gitEnabled` into refs in a layout effect, not a plain effect, so an async `refreshStatus` that resolves right after a commit sees the new values in its staleness check and drops a result for the old workspace.
- In src/context/GitContext.tsx, `GitProvider` clears git UI state during render when git is disabled, and a separate effect bumps `refreshRequestIdRef` and resets the in-flight flags so a refresh already running when git was disabled discards its result.
- In src/context/GitContext.tsx, the fetch poll reads `refreshStatusRef` and `isSyncingRef` instead of depending on `refreshStatus` and `isSyncing`, so the 60 second timer is not torn down and restarted every time those values change.

## `src/context/PagesContext.tsx`

- In src/context/PagesContext.tsx, page actions that change pages (`mutate` callers) show their own failure as a toast and resolve to false, so callers only act on a true result and never show a second error.
- In src/context/PagesContext.tsx, `PagesProvider` copies `selectedPageId` and `currentPage` into refs in a layout effect so async callbacks such as `savePage` and `followSelectedPage` see the new values as soon as React commits.
- In src/context/PagesContext.tsx, `closePage` bumps `selectRequestIdRef` so a `selectPage` read still in flight cannot reopen its page after the user closed it.
- In src/context/PagesContext.tsx, `followSelectedPage` bumps `selectRequestIdRef` when the open page's id changes so a `selectPage` read for the old id cannot replace the moved page.

## `src/context/TabsContext.tsx`

- In src/context/TabsContext.tsx, `TabsProvider` adjusts tabs during render with functional `setState` updates only, because one render can apply several of them (selection change and page list change) and a non-functional update would drop the other.

## `src/context/usePageNavigation.ts`

- `usePageNavigation` in src/context/usePageNavigation.ts is called once, in App, and its result passed down, because each call keeps its own recent-pages list and a second call would track a separate, diverging list.

## `src/context/useTauriEvent.ts`

- `useTauriEvent` in src/context/useTauriEvent.ts registers the backend listener once per event name and always calls the latest handler through a ref, so callers pass inline handlers without re-registering the Tauri listener each render.

## `src/lib/handle.ts`

- src/lib/handle.ts provides `Handle`, a function one mounted component provides so code elsewhere can call it directly instead of dispatching a window event; `current` is null while no component provides it, so callers must handle that case.

## `src/types/generated/`

- The TypeScript types of command replies are generated from the Rust structs by ts-rs, so a field renamed in Rust fails `bun check` in the frontend and the fake backend instead of drifting. ts-rs is a dev-dependency and the derives sit behind `cfg_attr(test)`, so the app binary does not carry it. `cargo test` writes the files (`src-tauri/.cargo/config.toml` points it at `src/types/generated` and maps `i64` to `number`), and CI fails when they differ from the committed ones. Command arguments the frontend builds itself (`CloneRequest`, `ResolvedFile`) stay hand-written in `src/services/`.
