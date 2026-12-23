# Testing

The E2E suite drives the real frontend against a fake backend, with a fake clock. These decisions explain fixtures, timings, and what each kind of test relies on.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `playwright.config.ts`

- playwright.config.ts sets fullyParallel so Playwright shards split by test rather than by file, which keeps one long spec file from holding up a whole CI shard.

## `scripts/e2e-coverage.ts`

- scripts/e2e-coverage.ts fails CI unless the sharded Playwright JSON reports together ran every test that `playwright test --list` reports, each exactly once, so a shard misconfiguration cannot silently skip or duplicate tests. It is run as `bun scripts/e2e-coverage.ts <shards-dir>`.
- scripts/e2e-coverage.ts suitesOf checks only that a report has a `suites` array and trusts the rest, because Playwright itself writes the JSON report and its shape is stable.

## `spikes/git2-sync/tests/device.rs`

- spikes/git2-sync/tests/device.rs pat_clone_commit_push_roundtrip needs a throwaway repo and a fine-grained token in /data/local/tmp/aether-spike/creds (line 1 the HTTPS URL, line 2 the token) and skips itself when that file is absent.

## `src-tauri/src/agent_git.rs`

- agent_git reply_wait honours AETHER_REPLY_TIMEOUT_MS so CLI tests (src-tauri/tests/cli.rs) need not wait the ten minute REPLY_WAIT.

## `src-tauri/src/lib.rs`

- `lib.rs` includes `vault_tests.rs` twice, the second time as `vault_tests_libgit`, so the vault tests run again through libgit2 as on Android. `vault_tests::libgit` selects the backend by checking that `module_path!()` ends with `_libgit`, so the module name must keep that suffix.

## `src-tauri/src/notion_import.rs`

- The `escape_leaves_text_that_the_editor_saves_unchanged` test in notion_import.rs reads the same strings from tests/fixtures/plain-text-round-trip.json that tests/e2e/round-trip.spec.ts proves the editor saves unchanged, so the importer's escaping is checked against what the editor actually round-trips.

## `src-tauri/src/test_support.rs`

- In src-tauri/src/test_support.rs, LIBGIT_ROOTS records which test workspaces route git through libgit2, keyed by workspace root rather than by thread. Tauri commands run off the test's thread, so a thread-local flag would not reach them.

## `src-tauri/src/tests.rs`

- The search tests in src-tauri/src/tests.rs use the `search` helper, which queries the Tantivy index directly, rather than the search_pages command, because the command's search inside words would hide a miss by the phrase query.
- The Notion import goldens in tests/fixtures/notion/expected/ are shared: the Rust test assert_imported_fixture checks the importer writes them byte for byte, and the E2E spec notion-import.spec.ts checks the editor saves them back unchanged. Together they prove imported pages round-trip through the editor.
- The macOS-only Immutable guard in src-tauri/src/tests.rs runs `chflags nouchg` on drop, because a path left with the user-immutable flag cannot be removed and the temporary workspace would fail to clean up.

## `src-tauri/src/vault_tests.rs`

- src-tauri/src/vault_tests.rs is compiled twice from lib.rs: as `vault_tests`, using the git program, and as `vault_tests_libgit` via #[path], using libgit2 as on Android. The libgit() helper picks the backend from module_path!(), so every vault test covers both git backends.

## `src-tauri/tests/cli.rs`

- In src-tauri/tests/cli.rs, each Cli session runs the CLI with HOME set to a temporary folder, so a test never reads or writes the user's real app config and workspace.
- The CLI test harness writes each test's transcript to test-results/cli/`<test>`.txt in Drop for Cli, so a test that panics still leaves its transcript as an artifact.
- The CLI test a_failure_whose_git_error_names_a_private_page_is_withheld stages content that differs from both HEAD and the working file, because `git rm --cached` refuses that state with an error naming the file, which is the leak the test checks is withheld.
- The CLI merge-conflict test runs `git merge` directly with an explicit user.name and user.email, not through the git() helper that asserts success, because the merge is expected to fail with conflicts and a CI runner with no identity of its own refuses to merge before it starts.

## `src/lib/platform.ts`

- `isAndroid` in src/lib/platform.ts detects Android from the user agent; Playwright's phone device profiles send an Android user agent too, so mobile E2E tests run the Android UI against the fake backend.

## `tests/e2e/app.ts`

- VAULT_KEY in tests/e2e/app.ts is aether-key- followed by base64url of exactly 32 bytes, because the real Key::parse in src-tauri/src/vault.rs rejects any other length. The fake vault accepts only keys in the same shape.
- APP_ENTRY in tests/e2e/app.ts matches the main.tsx script tag with an optional ?t=`<time>` query, because a Vite dev server that reloaded after an edit adds that query. Without it the fake backend injection fails against a long-running dev server.
- The E2E suite runs against the Vite dev server (`bun run dev`, reused when one is already listening), not a static build. A build before every run would be slow, would write `dist/`, which the Tauri build and a running dev server also use, and would end the edit-and-rerun loop of a spec against a dev server already up. The dev server pays for this under a full parallel run, and two allowances in tests/e2e/app.ts cover that cost instead of a build: BOOT_TIMEOUT gives the first paint 20 s, because parallel workers on a busy machine or a dev server re-transforming edited modules can keep it past Playwright's 5 s default, and fetchIndex fetches index.html once more after an ECONNRESET, because the dev server can reset a kept-alive connection under that load and a second request opens a new one. Neither covers a spec's own waits. If boots get slower than 20 s or resets come twice in a row, serve a static build (`vite build` plus `vite preview` as Playwright's webServer) instead of raising either allowance.
- injectFakeBackend in tests/e2e/app.ts inserts the fake backend's module script before the app's main.tsx script in index.html. Module scripts run in document order, so the fake is installed before the app's first invoke(), and nothing in src/ needs to know about the fake.
- AetherApp.seedVault in tests/e2e/app.ts installs the vault through addInitScript, so it must be called before seed, which navigates and boots the app. Calling it after seed has no effect until the next reload.
- AetherApp.showPageActions in tests/e2e/app.ts checks aria-expanded before clicking the toggle, because the page actions fold state is saved and an earlier step may have left them open.
- AetherApp.row in tests/e2e/app.ts looks up rows inside [data-page-tree], because a pinned page also appears in the Pinned section with the same label. A locator over the whole sidebar would match two buttons.
- AetherApp.drag in tests/e2e/app.ts presses the mouse on a sidebar row and moves it in several small steps before heading to the target, because the Sidebar dnd-kit PointerSensor activates a drag only after 5 px of pointer movement.
- AetherApp.answer in tests/e2e/app.ts must be called before seed, because it wraps invoke through an init script. It exists for commands the fake backend answers only with demo data, letting a spec fix their replies.
- AetherApp.answer in tests/e2e/app.ts defines an invoke accessor on `window.__TAURI_INTERNALS__` before mockIPC runs, because mockIPC assigns invoke onto an existing `__TAURI_INTERNALS__` object. The setter captures the fake's invoke and the getter answers fixed commands first.
- AetherApp.screenshotThemes in tests/e2e/app.ts waits for the html dark class and then for document.getAnimations() to be empty before each screenshot, because the app applies the theme one render later and then transitions colors.
- The app fixture in tests/e2e/app.ts aborts every request to api.github.com so the phone's update check never reaches the network. A spec that needs a release routes the URL itself, and Playwright gives the later route precedence.

## `tests/e2e/asset-paths.spec.ts`

- tests/e2e/asset-paths.spec.ts checks src/lib/assetPaths.ts directly in Node with no browser, because the E2E fake workspace cannot produce Windows paths such as C:\Users\... These are isolated tests for logic the E2E suite cannot reach.
- tests/e2e/asset-paths.spec.ts assigns globalThis.window = globalThis before using mockConvertFileSrc, because @tauri-apps/api keeps its internals on window and Node has none.

## `tests/e2e/attachments.spec.ts`

- The fake backend's attachment copy in tests/e2e/fake-backend.ts writes the text "copied from `<source path>`", so the file card test in tests/e2e/attachments.spec.ts expects the size of that string (45 B for its path), not the real file's size.

## `tests/e2e/bare-pages.spec.ts`

- Specs such as tests/e2e/bare-pages.spec.ts advance the fake clock by 1000 ms to get past the editor's 500 ms autosave delay in Editor.tsx, so an assertion that nothing was written is meaningful.

## `tests/e2e/command-menu.spec.ts`

- The pin ordering test in tests/e2e/command-menu.spec.ts first edits Plan A externally so it is the most recent match. Only pinning can then move Plan B ahead, which isolates pin ranking from recency ranking.

## `tests/e2e/export.spec.ts`

- The fake backend in tests/e2e/fake-backend.ts keeps binary files as strings with one char per byte, so specs such as tests/e2e/export.spec.ts build binary fixtures with atob.
- The print test in tests/e2e/export.spec.ts sets aetherFakeWindowsUrls so mockConvertFileSrc yields http://asset.localhost URLs, which the test serves with page.route from the fake workspace files.
- The print test in tests/e2e/export.spec.ts serves images from the fake's string files as text bodies, so both images are SVG; a PNG would be corrupted in that path.

## `tests/e2e/external-changes.spec.ts`

- Specs such as tests/e2e/external-changes.spec.ts advance the fake clock by 1000 ms to get past the editor's 500 ms autosave delay in Editor.tsx, so an assertion that the reload wrote nothing is meaningful.
- The source-mode test in tests/e2e/external-changes.spec.ts pauses the fake clock before typing, so the editor's 500 ms autosave in Editor.tsx is still pending when the external change arrives.
- The stale reload test in tests/e2e/external-changes.spec.ts advances the fake clock 1000 ms, past the 500 ms autosave, because that is when a stale reload would save the old page's content over the newly opened page.

## `tests/e2e/failures.spec.ts`

- The vault status failure test in tests/e2e/failures.spec.ts creates a page with Cmd+N because creating a page relists pages, which reads the vault status again and surfaces the injected error.

## `tests/e2e/fake-backend.ts`

- FakeFiles in tests/e2e/fake-backend.ts maps a path relative to the workspace root, with its extension and / separators (for example a/b/Note.md), to the file's content. Specs seed and read files with keys in exactly this form.
- window.aetherFakeWindowsUrls in tests/e2e/fake-backend.ts makes mockConvertFileSrc produce Windows display URLs (http://asset.localhost/...), which a spec can serve with page.route. The default macOS asset:// URLs are used otherwise.
- window.aetherFakeVersions in tests/e2e/fake-backend.ts is the list of older versions each page has, with their texts. Without it a page has none.
- DEFAULT_SETTINGS in tests/e2e/fake-backend.ts is Rust's Settings::default() serialized, with every Option null. It is typed as the app's Settings so TypeScript fails when a field is added to Settings and not to the fake.
- The fake backend in tests/e2e/fake-backend.ts has one in-memory set of files. Any folder the app opens holds those files, and file paths stay under /fake/workspace.
- seededAt in tests/e2e/fake-backend.ts is the fake clock value when seeded files were written. Every later write increments the clock, so seeded files are always older than anything a test saves and recency ordering is predictable.
- metadata() in tests/e2e/fake-backend.ts gives a bare page the modified time of the newest file under its folder, because the fake stores only files. Rust uses the folder's own mtime.
- struct() in tests/e2e/fake-backend.ts checks an object the way serde parses a struct: a missing field takes its default and an unknown field is ignored. The fake's settings validation uses it so it accepts and rejects the same files Rust does.
- hasFolder in tests/e2e/fake-backend.ts treats a folder as existing only while some file is under it, so an emptied sub-page folder disappears by itself. Rust removes such folders explicitly.
- searchPages in tests/e2e/fake-backend.ts is a case-insensitive substring match per line, with the first matching line as preview, its markdown stripped. findPages there joins it with the fake's title ranking in the order of `pages::find`. It does not copy Tantivy phrase matching, which the Rust tests cover; E2E specs test only how the app shows results.
- pageCreated in tests/e2e/fake-backend.ts is 2026-03-15 12:00 UTC, so a formatted creation date is March 15 in nearly every time zone and screenshots match across machines. (UTC+12 and beyond would roll to March 16.)
- GitContext in src/context/GitContext.tsx fetches every 60 s while the workspace has a remote. Only the merge and vault fakes give the fake workspace a remote, and the fake git_fetch in tests/e2e/fake-backend.ts returns git::fetch's success GitResult.
- remove_workspace in tests/e2e/fake-backend.ts always succeeds. Rust refuses while changes are unpushed, and a spec that needs that refusal injects it with app.fail.
- The fake backend copies the Rust core's behavior by hand (title extraction, hidden and reserved folders, sub-page layout, private-page filtering, and more), so the E2E suite exercises the real frontend without a Tauri process. Every Tauri command has a handler here returning the same JSON shape. Nothing checks the copies against the Rust yet; see the issue on checking the fake backend against Rust.

## `tests/e2e/fake-vault.ts`

- FAKE_KEY in tests/e2e/fake-vault.ts is aether-key- followed by base64url of exactly 32 bytes, because Key::parse in src-tauri/src/vault.rs rejects any other length.

## `tests/e2e/fonts.spec.ts`

- tests/e2e/fonts.spec.ts checks through document.fonts that the bundled text and code fonts loaded, because a font file that fails to load falls back to the next family without any error.

## `tests/e2e/home.spec.ts`

- Theme changes transition colors, so specs such as tests/e2e/home.spec.ts wait until document.getAnimations() is empty before taking a screenshot.

## `tests/e2e/illustrations.spec.ts`

- The illustrations are CSS masks, and a wrong path draws nothing and logs no error. tests/e2e/illustrations.spec.ts reads each mask-image URL and requests it to prove it is a real SVG.
- tests/e2e/illustrations.spec.ts waits for every running animation to finish before screenshotting the welcome screen, because it fades in and then transitions colors to the theme.

## `tests/e2e/images.spec.ts`

- A spec in tests/e2e/images.spec.ts waits for every image's complete property before clicking, because an image that is still loading can shift the text and the click would miss.

## `tests/e2e/inline-math.spec.ts`

- In tests/e2e/inline-math.spec.ts, the test clicking inline math clicks the center of the KaTeX element's bounding box with page.mouse instead of locator.click. Playwright's own click point for KaTeX's inline wrapper lands above the glyphs, on the paragraph, so it would not open the formula editor.

## `tests/e2e/integrations.spec.ts`

- In tests/e2e/integrations.spec.ts, the Integrations layout test holds ai_check because each real CLI check runs `which` (or `where` on Windows), which can be slow, and the test asserts the layout does not shift when the slow result arrives.

## `tests/e2e/large-workspace.spec.ts`

- In tests/e2e/large-workspace.spec.ts, beforeEach seeds the expandedPages localStorage key so the 1,320-row tree renders once already expanded. Expanding 33 pages by clicking re-rendered all rows on each click and outran the test timeout on busy CI machines.

## `tests/e2e/merge-editor.spec.ts`

- In tests/e2e/merge-editor.spec.ts, syncBadge queries the Sync button with includeHidden because the open merge editor is a modal Radix dialog that hides the footer from the accessibility tree.

## `tests/e2e/mobile/editor-toolbar.spec.ts`

- In tests/e2e/mobile/editor-toolbar.spec.ts and home.spec.ts, the stand-in visualViewport is a plain object so tests can assign height and offsetTop directly; the real VisualViewport's fields are read-only.

## `tests/e2e/mobile/navigation.spec.ts`

- In tests/e2e/mobile/navigation.spec.ts, the slide test proxies Element.prototype.animate to record each slide's starting keyframe, because the shell's slides (screenSlide.ts) finish too fast to observe in flight.

## `tests/e2e/mobile/page-actions.spec.ts`

- In the mobile E2E tests, setting window.aetherFakeConflicts before boot makes the fake backend report a git clone with a remote, so home shows the sync status.

## `tests/e2e/mobile/page-order.spec.ts`

- touchDrag in tests/e2e/mobile/page-order.spec.ts sends real touch events through the DevTools protocol (Input.dispatchTouchEvent) because Playwright's touchscreen API only taps. It presses, holds for holdMs, slides onto the bottom half of the target, and returns a function that lifts the finger.
- touchDrag in tests/e2e/mobile/page-order.spec.ts waits holdMs between touchStart and the moves on purpose: the hold duration is the long-press being tested, not a wait for the app.

## `tests/e2e/mobile/updates.spec.ts`

- APP_VERSION in tests/e2e/mobile/updates.spec.ts must match what tests/e2e/fake-backend.ts returns for plugin:app|version (1.0.1).

## `tests/e2e/move.spec.ts`

- In tests/e2e/move.spec.ts, the no-op drop test ends with a real move and waits for its file, because once that move lands the drops queued before it have been handled, so the file list can be checked without a sleep.

## `tests/e2e/navigation.spec.ts`

- In tests/e2e/navigation.spec.ts, the test dispatches Enter and Cmd+Shift+O in one page.evaluate so both keys land in the same task and the second menu opens before the next frame, which is the race being tested.
- The E2E fake backend gives every seeded file the same modified time (seededAt in tests/e2e/fake-backend.ts), so the sidebar keeps seed order for them. Tests that depend on tree order, such as the Cmd+Alt+Up test in navigation.spec.ts, rely on that.

## `tests/e2e/page-order.spec.ts`

- In tests/e2e/page-order.spec.ts, the drag-while-saving test pauses the page clock so the editor's 500 ms autosave (scheduleSave in Editor.tsx) is still pending when the drop happens, which is the race under test.

## `tests/e2e/page-tree-build.spec.ts`

- tests/e2e/page-tree-build.spec.ts runs buildPageTree and placedOrder from src/lib/pageTree.ts in Node without a browser, for cases the E2E fake cannot reach: a page whose parent is missing from the page list (the backend lists a bare page for every folder) and exact modified times.

## `tests/e2e/page-tree.spec.ts`

- In tests/e2e/page-tree.spec.ts, the order test edits every page because the fake backend gives unedited files one shared modified time, so only edits make the newest-first order unambiguous.

## `tests/e2e/private-pages.spec.ts`

- OTHER_KEY in tests/e2e/private-pages.spec.ts is a valid vault key (aether-key- prefix plus 32 bytes base64url, as Key::parse in src-tauri/src/vault.rs requires) that is not the workspace's key, to test the wrong-key path rather than the malformed-key path.

## `tests/e2e/saving.spec.ts`

- In tests/e2e/saving.spec.ts, the rename-while-save-held test advances the clock past the autosave delay so the next save is due while the first one is still held, which is the race under test.
- In tests/e2e/saving.spec.ts, the move test advances the clock past the autosave delay after the move, when a stale save to the old path would recreate the old file, and then checks the file list.

## `tests/e2e/settings-dialog.spec.ts`

- In tests/e2e/settings-dialog.spec.ts, checks for the page behind Settings use getByText rather than roles, because the modal Settings dialog hides the rest of the page from the accessibility tree.
- In tests/e2e/settings-dialog.spec.ts, the command-menu-over-Settings test locates Settings by data-settings-content, because the command menu dialog over it hides Settings from the accessibility tree.
- In tests/e2e/settings-dialog.spec.ts, the held-Esc test calls keyboard.down several times before keyboard.up, because Playwright marks each keydown after the first as a repeat until the key comes up, which simulates holding Esc.

## `tests/e2e/sidebar-toggle.spec.ts`

- tests/e2e/sidebar-toggle.spec.ts sets a macOS user agent because Playwright's default Desktop Chrome device is Windows, which has no window dots on the left, and the test checks the toggle sits beside them.

## `tests/e2e/tabs.spec.ts`

- In tests/e2e/tabs.spec.ts, after closing the command menu the test waits for the editor to take focus before pressing Cmd+T again, because the menu hands focus back on close a moment later and would steal focus from a reopened menu.
- In tests/e2e/tabs.spec.ts, the test holds the fake backend's move reply (holdMoveReplies) while it presses Cmd+1, so the page-list refresh the watcher starts after a move always runs before the move resolves, and checks it does not drop the inactive tab.
- In tests/e2e/tabs.spec.ts, the test switches tabs with Cmd+1 rather than a click right after a drag, because dnd-kit swallows clicks for 50ms after a drag ends.

## `tests/e2e/title.spec.ts`

- In tests/e2e/title.spec.ts, the test waits for the save and rename to land before pressing arrows, because ProseMirror reverts a caret that lands at the document start within 200 ms of focus as a focus artifact.
- In tests/e2e/title.spec.ts, the test polls the editor's caret offset before pressing Backspace, because a Backspace sent before the editor sees the caret move acts on the old caret.

## `tests/e2e/worst-case-editor.spec.ts`

- The worst-case E2E specs use 641px as the narrowest desktop layout because useMobileShell in src/components/mobile/useMobileShell.ts switches to the phone layout at max-width 640px.

## `tests/e2e/worst-case-navigation.spec.ts`

- fileName in tests/e2e/worst-case-navigation.spec.ts mirrors sanitize_filename in src-tauri/src/pages/names.rs, replacing / \ : * ? " < > | with a hyphen, so tests can seed files under the names the app gives titles.
- settled in tests/e2e/worst-case-navigation.spec.ts ignores finished animations that fill forwards, because document.getAnimations keeps listing those after they end.
- The welcome-screen scroll test in tests/e2e/worst-case-navigation.spec.ts scrolls with the mouse wheel, because a script can scroll a clipped box the user cannot, so only wheel scrolling proves the user can reach the last line.
- In tests/e2e/worst-case-navigation.spec.ts, the drag test takes the last matching text as the drag overlay, because the tree row comes first in the DOM and the dnd-kit overlay last.

## `tests/e2e/worst-case-settings.spec.ts`

- tests/e2e/worst-case-settings.spec.ts tests Settings, vault dialogs, Notion import, the merge editor, and shortcuts at 641px, the narrowest desktop layout, because useMobileShell switches to the phone layout at max-width 640px.

## `vite.config.ts`

- vite.config.ts pre-bundles @tauri-apps/api/mocks, which only the E2E fake backend imports, so Vite does not discover it mid-test and reload the page.
