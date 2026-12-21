# Installing and releasing

Decisions about the CLI installer, the updater, and release builds.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/bin/aether-cli/cli.rs`

- The CLI's app_executable canonicalizes its own path to find the app executable beside the real binary (inside the bundle on macOS) whatever symlink on PATH started it, or reads the app path from a file beside a copied CLI.
- On Windows the CLI is copied rather than symlinked, so it finds the app through install::APP_PATH_FILE (aether-app.txt) written beside the copy.

## `src-tauri/src/install.rs`

- `install::skill_files` installs the agent skill into both `~/.claude/skills/aether/SKILL.md` and `~/.agents/skills/aether/SKILL.md`, because Claude Code reads the first folder and Codex reads the second. The skill counts as installed only when both copies match the bundled `SKILL`.
- `install::unix::WRAPPER_MARKER` (`# AETHER_CLI_WRAPPER`) identifies the shell wrapper that older Aether versions installed on macOS. `ours` treats a file containing it as Aether's, so install and uninstall replace or remove the old wrapper but leave a foreign `aether` alone.
- On macOS `install::unix::cli_target` links the CLI into Homebrew's bin folder because it is already on PATH: `/opt/homebrew/bin` when that is on PATH or on Apple Silicon, else `/usr/local/bin`.
- On Windows the installed CLI is a copy, so an app update leaves it on the old binary. `lib.rs` setup runs `install::refresh_cli` at startup on a background thread, which re-copies the CLI only if a copy is already installed and out of date.

## `src-tauri/tests/cli.rs`

- On Windows the install copies the CLI away from the app bundle and writes the app's path beside it in `aether-app.txt` (install::APP_PATH_FILE), which is how the copied CLI finds the app for `aether open`. FakeInstall::copied_cli in the CLI tests reproduces that layout.

## `src/components/mobile/apkUpdate.ts`

- src/components/mobile/apkUpdate.ts looks up Android releases by the `android-v` tag prefix, because Android and desktop are tagged separately and desktop's release holds GitHub's Latest marker for its updater.
- `fetchNewestTag` in src/components/mobile/apkUpdate.ts picks the newest Android tag by comparing versions numerically, not by name order, since lexical order puts 1.10.0 before 1.9.0.
- `fetchLatestRelease` in src/components/mobile/apkUpdate.ts treats a 404 for the newest tag's release as no update, because release-please creates draft releases with tags and GitHub hides drafts from anonymous requests. It returns the APK asset, or the release page when there is none.
- On Android there is no Tauri updater plugin, so `showApkUpdateToast` compares GitHub's newest Android release with the app version and offers the APK for the browser to download and Android to install.

## `tests/e2e/mobile/updates.spec.ts`

- fetchLatestRelease in src/components/mobile/apkUpdate.ts treats an Android tag whose release returns 404 as no update, because release-please tags drafts and GitHub hides draft releases from anonymous requests. The updates test fakes this with a tag that has no published release.
- fetchNewestTag in src/components/mobile/apkUpdate.ts picks the newest android-v tag by version, because GitHub lists matching refs in name order, where 1.9.0 sorts after 1.10.0.

## `.github/workflows/release.yml`

- Running the release workflow by hand is a dry run of both apps' release builds, started before merging a release PR, instead of a build on every PR. Release builds take macOS, Windows, Linux, and Android runners, too slow and costly per PR. PR CI keeps the cheaper Windows clippy job. A dry run runs in its own concurrency group, so it never queues against a real release and can never cancel one waiting behind it.
- The `desktop` and `android` jobs check out the release's tag, not the commit that started the run. release-please releases every release PR merged by the time it runs, so when both PRs merge seconds apart, the first run releases both, and building its own commit put 1.5.0 builds into the desktop v1.6.0 release. A dry run has no tag, and an empty `ref` checks out the run's own commit.

## `src/components/settings/UpdateToast.tsx`

- `checkForUpdatesInBackground` checks at launch, every hour, and on every window focus, so a release shows up without a relaunch even when Aether stays open for days. Focus covers waking from sleep and coming back from another app, which a timer alone would miss, and a check is one small download of `latest.json`. A background check offers each version once per session: a closed toast stays closed, and the toast on screen is never replaced while it installs. Check for updates in Settings always shows it.

## `src-tauri/dmg/background.html`

- The DMG window's background is dark to match the app icon and the landing page, but Finder draws the icon names below the app and the Applications folder itself, in black or white depending on the macOS version and appearance, and a DMG cannot choose. So each name sits on a mid-grey plate (`#737373`) that keeps both black and white text readable. The plates line up with `appPosition` and `applicationFolderPosition` in `tauri.conf.json`; move them together.
- The release workflow sets `TAURI_BUNDLER_DMG_IGNORE_CI`, because with `CI` set the bundler skips the Finder script that applies the background and icon positions, and the DMG opens as a plain window.
