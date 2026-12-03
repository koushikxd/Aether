# Git conventions

PRs are squash-merged, so the PR title becomes the one commit on `main`. Release-please reads those titles to pick the next version and write `CHANGELOG.md`, so a PR title is a line in the release notes.

## Format

`type(scope): what changed`

- `what changed` names the change as a user sees it, in lowercase, starting with a verb, no trailing period: `fix(cli): refuse a new name that a private page holds under another case`.
- `scope` is the area touched: `editor`, `sidebar`, `cli`, `git`, `settings`, `export`, `import`, `ai`, `site`, `release`. Reuse a scope from `git log` before inventing one.
- Write commits on a branch in the same format. Only the PR title reaches `main`.

## Type

Pick the type by what a user of the app or CLI notices.

| Type       | Use for                                     | Release                       |
| ---------- | ------------------------------------------- | ----------------------------- |
| `feat`     | something users can now do                  | minor version, changelog line |
| `fix`      | a bug users hit                             | patch version, changelog line |
| `perf`     | the same behavior, faster                   | patch version, changelog line |
| `refactor` | code moved or reshaped, no change users see | none                          |
| `docs`     | docs, README, `skills/aether/SKILL.md`      | none                          |
| `test`     | tests only                                  | none                          |
| `ci`       | `.github/workflows`, release config         | none                          |
| `chore`    | dependencies, cleanup, anything else        | none                          |

A breaking change adds `!` before the colon (`feat(cli)!: ...`) and releases a new major version. Reserve it for a change that stops something users already have from working: a workspace that no longer opens, a CLI command or flag that is removed, a setting that is dropped.

## Versions

Desktop and Android have separate versions. A commit lands in each app's release by the files it changes, not by its scope: a PR that touches only `src/components/mobile/` or `src-tauri/gen/android/` releases Android alone, one that touches only `skills/` or the CLI releases desktop alone, one that touches only the landing page in `site/` releases neither, and anything else releases both. See [releasing.md](releasing.md#which-release-a-commit-lands-in).

Release-please owns the versions in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.android.conf.json`, and the two changelogs. Leave them to the `chore(release): vX.Y.Z` and `chore(release): android vX.Y.Z` PRs.
