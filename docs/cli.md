# CLI

The `aether` command lets people and AI agents read and change pages from a terminal, with or without the app running. It cannot see private pages. Commit and sync go through the running app, which holds the vault key.

## Behavior

- Settings, Integrations, Install CLI tool puts `aether` on PATH on macOS, Windows, and Linux. `aether --help` lists every command.
- `list`, `search`, `read`, and `check` find and read pages. `create`, `append`, `edit`, and `move` change them. There is no delete. `--json` prints one JSON object, errors included.
- The workspace is `--workspace`, else the nearest folder above the current directory that holds `.aether/`, else the workspace open in the app.
- Private pages do not exist for the CLI. A command that touches one fails with `path unavailable` and names nothing.
- `read` prints a hash. `edit` needs it as `--if-match <hash>` and fails with exit code 3 if the page changed since. A new first heading renames the page and rewrites links, as in the app. Moves and renames keep pins.
- `status` shows the branch, ahead and behind, changed public pages by id, and private changes only as a count. It works with the app closed.
- `commit [-m <message>]` and `sync` hand the work to the app, starting it if needed. The app answers only for the workspace it has open. Replies never name a private page.
- A `sync` that stops on conflicts exits with code 3 and lists the public conflicting files. Fix their markers, then `sync --continue` finishes the merge and pushes, or `sync --abort` cancels it. When private pages conflict too, `--continue` exits with code 4 and the app brings its merge editor forward for them.
- `aether .` or `aether open <folder>` opens a folder as the workspace. `aether page.md` opens a page. `aether` alone starts the app.
- Install agent skill writes a skill that teaches agents the CLI, to `~/.claude/skills/aether/` (Claude Code) and `~/.agents/skills/aether/` (Codex and others). The button reads Update agent skill when an installed copy differs from this version.

## Implementation

| File                            | Role                                                          |
| ------------------------------- | ------------------------------------------------------------- |
| `src-tauri/src/bin/aether-cli/` | The CLI (`clap`), built on desktop only                       |
| `src-tauri/src/pages.rs`        | Page core shared with the app: list, read, save, create, move |
| `src-tauri/src/agent_git.rs`    | `status`, the request mailbox, and the handler the app runs   |
| `src-tauri/src/install.rs`      | Puts the CLI on PATH and installs the skill                   |
| `skills/aether/SKILL.md`        | The agent skill, embedded with `include_str!`                 |
| `src-tauri/tests/cli.rs`        | Runs the built CLI; transcripts go to `test-results/cli/`     |

When the CLI's commands or output change, update `skills/aether/SKILL.md`: the app installs that text for agents.

### Binary and workspace

- The binary is `aether-cli`, not `aether`, because `aether` and `Aether` collide on case-insensitive file systems. The install names the link or copy `aether`.
- Without `--workspace` or a `.aether/` above the current directory, it reads `workspace` from the app's `config.json` (`dirs::data_dir()/com.aether.app`) through the same code the app uses (`workspace::load_config` and `normalize_path`), so a `file://` path saved by an older build works for the CLI too.
- The Tauri bundler ships every `src/bin` binary next to the app binary: `Contents/MacOS/` on macOS, `usr/bin/` in the deb, next to `Aether.exe` on Windows. No `externalBin` is used.

### Keeping private pages out

- Every input and output is filtered through `vault::current_private_set`, which needs no key. Errors for private paths say `path unavailable`, including name collisions and the `-2` suffixes a new name would pass over.
- Pages reached through a symlink count as private, in every command: `status` counts such a page under other changed files and does not name it, and a sync conflict on one counts as private and goes to the app. The rule lives in `vault::PrivateSet::hides` and `hides_page`. A page id resolves only when spelled exactly as on disk (no other casing, `//`, or `.`).
- A folder inside another workspace that has marks is refused, since its marks live at that root.
- A page command's error that names a private page or file, as git's errors from the vault can (`git rm --cached` names the file it refuses), is replaced by "Aether could not finish this, for a reason that names a private page. Do it in the app to see why." (`withhold_private` in `bin/aether-cli/cli.rs`, using `agent_git::names_private`, the check the app's mailbox replies use).

### Reading and writing

- `read` returns a SHA-256 hash of the markdown, and `edit --if-match` compares it before writing.
- `list`, `read`, and `search` report `title` as the app shows it, without markdown syntax (`# **Bold** plan` gives `"title": "Bold plan"`, from `pages::text::display_title`). The heading in `markdown` stays as written, and the id follows it. `check`'s `title_mismatch` quotes the first heading as written (`pages::extract_title`).
- `create`, `append`, `edit`, and `move` take the file lock on `.git/aether-lock` that the app holds during git work (`vault::lock_state`, ADR 0007), so they wait out an app commit instead of racing its private-page marks.
- Renames and moves run through `pages::save` and `pages::move_page`, whose follow-ups rewrite links, private marks, and the pins in `.aether/settings.json`, as in the app.
- A page whose links could not be rewritten (its file is read-only, say) keeps its old links, and the rename or move still succeeds. `edit` and `move` then add `stale_links`, the public pages among them, and `private_stale_links`, a count, so no private page is named.
- `search` runs `pages::search` without an index, so it is the app's substring fallback over the `.md` files, and trims the query as the app does. It does not open the Tantivy index, which the running app holds.
- `open` and a bare path spawn the app binary next to the CLI, detached, with the path. The app's `handle_cli_args` and the single-instance plugin take it from there.

### Status, commit, and sync

- `status` runs in the CLI alone, and its `git status` calls pass `--no-optional-locks`. Private changes come from `vault::pending_count` and the private set.
- `commit` and `sync` go through `agent_git::ask`, the client half of the mailbox. It writes a request (workspace, action, message) to `{APP_DATA}/agent/requests/<id>.json`, through a temp file and a rename, in folders with mode 0700 on Unix. Then it spawns the app with `--agent-request <id>`, polls for `responses/<id>.json` every 100 ms for up to 10 minutes (`AETHER_REPLY_TIMEOUT_MS` overrides that), and deletes both files.
- The serve half is `agent_git::serve` plus `agent_git::answer`. The single-instance plugin forwards `--agent-request <id>` to the running app's `handle_cli_args`, and `commands::git::answer_agent_request` takes the request, deletes it, and runs it under `git_lock`. The app then emits `git-state-changed`, and on a hand-off it shows its window. At startup `agent_git::prune_mailbox` removes mailbox files older than one hour.
- `agent_git::answer` refuses a workspace other than the open one, then refuses when git is off for it. Git counts as off for a request when the workspace's `gitEnabled` setting is false, or unset in a folder that is not a git repository, as the app's settings show it.
- `commit` runs `git::sync::commit`, the app's commit, refused while a merge is in progress. `sync` runs `git::sync::sync`, the same pull-then-push the app's `git_sync` runs. A sync replies "Already up to date" or "Pulled the latest changes", either with ", and pushed"; a push that fails after a pull reads "Pulled the latest changes, but the push failed: <error>".
- `sync-continue` lists public files that still hold markers (a line starting with 7 or more `<` or `>`, code fences included), and refuses while a conflicted page is away from its path (renamed or moved, including a case-only rename). It stages the rest as they are on disk (`merge::stage_resolved`, so a removed file is deleted) and hands off when private conflicts remain. Otherwise it runs `git::sync::finish` (commit the merge, then push when ahead). `sync-abort` runs `git::sync::abort`.
- The marker rules live in `git/conflict_markers.rs`: `any_line` for `sync-continue`, and `first_outside_code` for `check`, which counts only git's 7-character markers outside fenced code. A lone `=======` is a setext heading there.
- A public conflicted path that is private on this device, or reached through a symlink, counts as private. A reply message that contains a private name, read from before and after the action, as written or as git quotes it, is replaced with a generic one.

### Install (`install.rs`)

- macOS and Linux: a symlink named `aether` to the bundled `aether-cli`, in Homebrew's bin folder on macOS and `~/.local/bin` on Linux. It replaces the shell wrapper older versions installed (marked `# AETHER_CLI_WRAPPER`) and never touches an `aether` that Aether did not install.
- Windows: copies `aether-cli.exe` to `%LOCALAPPDATA%\com.aether.app\bin\aether.exe`, writes the app's path beside it in `aether-app.txt` (how the copy finds the app for `aether open`), and adds that folder to the user `PATH` in the registry. At startup the app re-copies an installed CLI that an update left out of date.
- The Linux AppImage refuses to install: it runs from a temporary mount that a link would outlive.
- Status reads installed only when the entry is this app's CLI.
