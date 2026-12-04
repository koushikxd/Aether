# Test failure log

Every test failure fixed from 2026-12-04 to 2026-12-18 gets one row, whoever fixes it. On 2026-12-18 the files whose failures were all change detectors are deleted, and their patterns are banned in `AGENTS.md`. Tests for authorization, privacy (private pages), migrations, and concurrency stay whatever their rows say.

- **Caught regression:** the test failed because behavior a user relies on broke, and the fix was in the app.
- **Change detector:** the behavior was fine or changed on purpose, and the fix was in the test (a selector, copy, a pinned value, a snapshot).
- **Flaky:** the test failed without a code change. Find the cause and fix it; never retry, widen a timeout, or skip.

| Date       | Test (`file:line`)                     | Kind              | Why, in one sentence                                                                                                                                                                                                                                |
| ---------- | -------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-04 | `src-tauri/tests/cli.rs:1356`          | Flaky             | Its raw `git merge` had no identity, so on a runner without one the merge aborted before conflicting; the test now passes the same identity as its `git()` helper.                                                                                  |
| 2026-12-04 | `tests/e2e/large-workspace.spec.ts:36` | Flaky             | Setup clicked 33 pages open, re-rendering 1,320 rows each time, and outran the 30 s timeout once both tests shared a 4-core CI machine; the tree is now saved as expanded before boot.                                                              |
| 2026-12-04 | `tests/e2e/large-workspace.spec.ts:61` | Caught regression | Every autosave re-rendered all 1,320 sidebar rows (225 ms on a busy CI runner, 311 ms at 4x CPU throttling), because the page tree and the private page set were rebuilt with the same contents; #36 keeps both when nothing a row shows changed.   |
| 2026-12-04 | `tests/e2e/page-info.spec.ts:44`       | Flaky             | Its helper opened Page info while the page actions were still sliding 8 px into place, so the panel was placed for a moving trigger and snapped 1 to 4 px when the created date arrived; `showPageActions` now waits for the slide to finish (#37). |
| 2026-12-04 | `tests/e2e/large-workspace.spec.ts:44` | Caught regression | Collapsing a page re-rendered all 1,320 rows (429 ms on CI, 610 ms at 4x CPU throttling) because the tree's recursion bypassed its own memo; #36 routes every level through it.                                                                     |
