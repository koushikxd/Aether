# Tests

| Layer    | Command             | Artifacts                                                                                      |
| -------- | ------------------- | ---------------------------------------------------------------------------------------------- |
| Frontend | `bun run test:e2e`  | `test-results/e2e/<test>/` (trace.zip, screenshots), HTML report in `test-results/e2e-report/` |
| Backend  | `bun run test:rust` | `src-tauri/target/test-artifacts/<test>.txt` (file tree and contents)                          |

`bun run test` runs both. Run one E2E file with `bun run test:e2e saving`, and open a trace with `bunx playwright show-trace <trace.zip>`. First run: `bunx playwright install chromium`.

## Frontend: Playwright with a fake backend

- Two projects: `chromium` (desktop, every spec outside `tests/e2e/mobile/`) and `mobile` (Pixel 7: touch, an Android user agent, so the app shows its phone layout), which runs only `tests/e2e/mobile/*.spec.ts`. Run it with `bun run test:e2e --project mobile`. In mobile specs, `app.pressBack()` presses Android's system Back through the handler the app registered (false when none is, as at home), and `app.gitAccount()` / `app.setGitAccount()` read and set the fake device's token and commit author.
- Playwright starts `bun run dev` on port 1420, or reuses a server already listening there.
- `tests/e2e/app.ts` intercepts `index.html` and inserts `<script type="module" src="/tests/e2e/fake-backend.ts">` before `src/main.tsx`. Module scripts run in order, so the fake is in place before the app's first `invoke()`. Nothing in `src/` imports the fake, so it never reaches a production build.
- `tests/e2e/fake-backend.ts` calls `mockIPC`, `mockWindows`, and `mockConvertFileSrc("macos")` from `@tauri-apps/api/mocks`. It keeps an in-memory workspace rooted at `/fake/workspace`: a map from relative path (`a/b/Note.md`, `assets/x.png`, `.aether/settings.json`) to content. Events (`listen`, `emit`) use the mock's built-in event bus.
- Every call is recorded with its args. An unknown command throws `[fake-backend] unhandled command: <name>`, and the `app` fixture (`import { test, expect } from "./app"`) fails the test if any occurred.
- `app.seed` and `app.reload` wait up to 20 s for the sidebar, since parallel workers can slow the first paint, and the `index.html` fetch retries once on ECONNRESET.
- `app.bootWithoutWorkspace(files?)` boots on the welcome screen. Until `set_workspace` opens a folder, every command outside `WORKSPACE_FREE` in `fake-backend.ts` rejects with "Open a workspace first.", as `require_workspace` does. Any folder opened holds `files`.
- `app.bootPreview(files, path)` boots the preview window on `path`, a file inside the fake workspace, which `read_file_direct` and `save_file_direct` read and write.

```ts
await app.seedVault({ key: VAULT_KEY, unlocked: true, privateRoots: ["Bank"] }); // before seed
await app.seed({ "a/b/Note.md": "# Note\n\nBody" }); // boots the app on these files
await app.open("a/b/Note"); // emits the backend's select-page event
await app.row("Note").click(); // sidebar row by its exact label
await app.openRow("Note"); // clicks the row and waits for its title
await app.rowMenu("Note", "Delete"); // picks an item from the row's right-click menu
await app.drag("Note", "Folder"); // pointer drag between sidebar rows
await app.openMenu(); // command menu, input focused (app.menu is its root)
await app.openSettings();
await app.typeAtEnd("Body", " more"); // caret at the end of a block, then type
await app.editorSelection(); // { text, block, offset, node }: poll it after arrow keys
await app.slash("Body", "toggle"); // slash menu entry in a new block below
await app.writeExternally("a/b/Note.md", "# Note\n\nNew"); // another program's write
await expect.poll(() => app.savedMarkdown("a/b/Note")).toContain("Body");
await app.file("assets/x.png"); // current fake file content
await app.fileList(); // sorted paths, without .aether/
await app.settings(); // parsed .aether/settings.json
await app.clipboard(); // the text last copied
await app.reload(); // page reload that keeps the fake files
await app.screenshot("name"); // saved to the test's output dir and the report
await app.screenshotThemes("name"); // name-light.png and name-dark.png
```

Assert what the user sees or what lands on disk (`file`, `fileList`, `settings`), not which commands ran. Check `app.calls(cmd)` only where the args are the whole outcome, such as an export's destination or the zips handed to the importer. For timing, `await page.clock.install()` before `seed`, then `page.clock.runFor(1000)` passes the 500 ms autosave delay; to catch work in flight, `app.hold(cmd)` and `app.release(cmd)`. No fixed sleeps.

**Adding a command:** add an entry to `handlers` in `fake-backend.ts`, and to `WORKSPACE_FREE` when it runs with no workspace open. Key it by the command name (plugin calls look like `plugin:dialog|open`). Return the same JSON shape as the Rust command in `src-tauri/src/commands/`: type the handler's return with the reply type from `src/types/generated/`, so `bun check` catches a missing or renamed field. To mirror a Rust `Err(String)`, return `Promise.reject("message")`.

To make a command fail mid-test, `await app.fail("delete_page", "message")`: every later call rejects with that message. Where the app has the rule in TypeScript, the fake imports it instead of copying it: page ids from `src/lib/pageIds.ts`, link paths and their encoding from `src/lib/assetPaths.ts`, and the default ignored folders from `src-tauri/src/default_ignored_dirs.json`, which Rust reads too. `fake-text.ts` holds the fake's copy of the page title and preview rules, and `fake-text.spec.ts` checks its titles against `src-tauri/src/pages/display_titles.json`, the cases Rust's `display_title` test runs. `fake-contract.spec.ts` seeds the workspace in `src-tauri/src/pages/listed_pages.json` and checks that `list_pages` gives each page the id, title, and preview listed there. Rust's `the_page_list_matches_the_shared_contract_the_fake_backend_checks` checks the same file against `pages::list`, so a change to titles, previews, hidden folders, or bare pages on either side fails a test. To cover another mirrored rule, add a shared file the same way. The fake mirrors these other Rust rules, so keep them in step: reserved folder names (`.git`, `.aether`, `.obsidian`, `.trash`, `assets`) match in any case and ignored ones exactly; a new page's name is taken by a page file, a folder, or a hidden folder name; `copy_file_to_assets` refuses folders (a path ending in a separator); `open_asset` refuses executable extensions; `get_settings` with no workspace returns the defaults. Settings parse like serde: a missing field takes its default, and a mistyped one makes `get_settings` return the defaults and `patch_settings`, `set_page_pinned`, or `set_page_order` reject with Rust's sentence; settings are written only when they change. In `fake-vault.ts`, a key is `aether-key-` plus 43 URL-safe base64 characters (32 bytes); `vault_enter_key` checks for a vault, then the format, then the match, in that order; a locked `vault_status` reports no private ids; `vault_set_private` skips a page already under a private one and refuses to unmark a sub-page.

## Backend: cargo test

Tests live in `#[cfg(test)]` modules inside the crate (`src-tauri/src/tests.rs`), so they can call private `#[tauri::command]` functions directly. `test_support::TestWorkspace` creates a temporary workspace and a mock Tauri app (`tauri::test::mock_app`, enabled by the `test` feature in `[dev-dependencies]`) whose `AppState` points at that folder. Pass `workspace.state()` wherever a command takes `State<AppState>`. Commands that take `AppHandle` need the Wry runtime, so pull their logic into a function that takes `&Path` or `&AppState`.

```rust
let workspace = TestWorkspace::new();
workspace.write("a/Note.md", "# Note\n");
let saved = tauri::async_runtime::block_on(crate::commands::pages::save_page("a/Note".into(), "# Hi\n".into(), workspace.state())).unwrap();
assert_eq!(workspace.tree(), ["a/Hi.md"]);
workspace.save_artifact("my_test"); // writes target/test-artifacts/my_test.txt
```
