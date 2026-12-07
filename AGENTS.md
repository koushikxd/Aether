# Aether

Offline-first markdown notes app for macOS, Windows, and Linux, plus an Android app that clones the workspace from git. Pages are plain `.md` files in a workspace, a folder the user picks: no account, no cloud. Optional git sync moves the workspace between devices, and private pages are encrypted before git sees them. An `aether` CLI lets AI agents work on the same pages.

## Docs

Read the doc for an area before changing it. Update it in the same change when behavior moves.

- `docs/project-spec.md`: what the app does, from the user's side. Every feature and shortcut.
- `docs/architecture.md`: code layout, data on disk, events, the save and rename flow, tests. Its feature table points to one doc per feature: `private-pages`, `git-sync`, `cli`, `tabs`, `export-import`, `notion-import`.
- `docs/android.md`: the Android app: building, debugging on a phone, and where it differs from desktop.
- `docs/releasing.md`: cutting a release.
- `tests/README.md`: E2E fixture helpers and the fake backend.
- `docs/adr/`: the decisions behind the code, by area. Read the ADR for an area before changing it, and add to it when you make a decision a reader could not recover from the code.

## How it works

- Rust (`src-tauri/src/`) owns the file system, search (Tantivy), git, and encryption. React + TipTap (`src/`) only renders. They talk through Tauri commands (`invoke()`) and events (`listen()`).
- A page's id is its path relative to the workspace, without `.md`. A page's sub-pages live in `Page/` next to `Page.md`. The first heading names the file, so a title edit is a rename, and renames rewrite links across the workspace.
- Other programs edit pages too (another editor, the CLI, an agent). The file watcher emits `file-change`, and the editor reloads the open page, or holds unsaved edits and asks the user which version to keep.
- The vault key lives in a file in the app's data folder, outside the workspace, and only the app reads it. So the CLI edits files directly, but hands commit and sync to the running app through a file mailbox.

## Where code lives

- Page behavior (naming, saving, moving, search) belongs in `src-tauri/src/pages.rs` and `pages/`, which the app and the CLI share. Put it there, not in a Tauri command or the CLI, so both keep it. Settings and pins: `settings.rs`.
- Every Tauri command is in `src-tauri/src/commands/<area>.rs`, registered in `generate_handler!` in `lib.rs`. Each one also gets a wrapper in `src/services/` and a handler in `tests/e2e/fake-backend.ts` returning the same JSON shape. A struct a command returns derives `ts_rs::TS` behind `cfg_attr(test)`; `cargo test` regenerates its type in `src/types/generated/`.
- Feature modules: `workspace.rs` (opening a workspace), `watcher.rs`, `search.rs`, `vault.rs` (private pages), `git.rs`, `git/sync.rs`, and `merge.rs` (sync), `agent_git.rs` (CLI requests), `relink.rs` (links after moves), `export.rs`, `notion_import.rs`, `bin/aether-cli/`.
- Frontend state is in `src/context/`. Settings live in one store, `SettingsContext`; a setting's default and range go in `src/lib/settings.ts` and nowhere else. Contexts render no components. `PagesContext` splits data and actions into two contexts so action consumers skip data re-renders. Keep that split. Page id helpers are in `src/lib/pageIds.ts`; show failures with `errorMessage` from `src/lib/errors.ts`.
- Tauri permissions: `src-tauri/capabilities/default.json`. Per-workspace settings (`.aether/settings.json`) are committed to git; device-only state goes in `localStorage` or `.git/`.
- CLI commands or output changed: update `skills/aether/SKILL.md`, which the app installs for agents.

## Taste

- The workspace belongs to the user, not to Aether. Write the markdown other apps read: relative links, inline HTML (`<mark>`, `<span style>`) only where markdown has no form. Anything that writes pages emits what the editor's serializer writes, so opening and saving changes nothing.
- Private plaintext never leaves the device. Not in git, not in a CLI reply or error, not in an export the user did not opt into, not in a temp file outside the workspace. The one exception is this device's own caches in the app data folder (page list cache, search history), which may hold private ids, titles, and previews: see `docs/adr/0005-private-pages.md`. Treat every new path that lists, reads, or reports pages as a leak until a test proves it filters the private set.
- Thin edges, one core: commands parse and delegate, services wrap `invoke()`, components render. The core in Rust holds the rules.
- Typing must feel instant. Blocking work runs in `spawn_blocking`. User-triggered work is debounced.
- No `any`. Type the fields you actually read and narrow from `unknown`.
- No comments. Name things so the code explains itself. A decision goes in `docs/adr/`; a shortcut you knowingly take goes in a GitHub issue. `bun lint` and `bun lint/rust-comments.ts` enforce this with a ratchet: see `docs/adr/0001-no-code-comments.md`.
- Errors are sentences the user can act on: "No Notion pages found. In Notion, export as HTML with sub-pages included."
- If a rule here fights the task in front of you, say so loudly and get sign-off before breaking it.

## Guardrails

- In a workspace with private pages, commit and merge only through the app. Aether's `pre-commit` and `pre-merge-commit` hooks refuse terminal commits, and `--no-verify` would push plaintext. Leave the exclude block and `.git/aether-*` files to Aether.
- Format Rust with `rustfmt --edition 2021 <file>` on files you changed. `cargo fmt` would reformat unrelated code: HEAD is not rustfmt-clean.

## Verify

- `bun fmt --check`, `bun lint --max-warnings=0`, and `bun check -b`. CI fails on any lint warning. Use the Bun version pinned in `package.json`: `bun lint` ships only in that canary.
- `cargo clippy -- -D warnings` in `src-tauri/`, and `bun lint/rust-comments.ts`.
- `bun run test:e2e <spec>` for the specs your change touches, `bun run test:rust` for backend changes, then `bun run test` once at the end. `bun test` without `run` is Bun's own test runner, which this repo does not use.
- Commits and PR titles: follow `docs/git-conventions.md`. A PR title becomes the release-notes line and picks the next version.
- Fixed a failing test? Add a row to `tests/failure-log.md` until 2026-12-18.
