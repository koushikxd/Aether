# Releasing

Releases are cut by [release-please](https://github.com/googleapis/release-please) from the commit messages on `main`, so write them as `type(scope): what changed`.

1. Every push to `main` opens or updates a PR titled `chore(release): vX.Y.Z`. It bumps the version and adds the new commits to `CHANGELOG.md`. `fix:` bumps the patch version, `feat:` the minor, and `feat!:` or a `BREAKING CHANGE:` footer the major. `docs:`, `chore:`, `refactor:`, `test:`, and `ci:` commits release nothing on their own and stay out of the changelog.
2. Edit that PR's `CHANGELOG.md` if a line needs rewording, then merge it.
3. The release workflow (`.github/workflows/release.yml`) creates a draft release and its tag, builds macOS (Apple Silicon and Intel, as separate jobs), Windows, and Linux into it, and signs the updater artifacts with the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repo secrets. The changelog section becomes the release body and the `notes` in `latest.json`, which the in-app update toast shows.
4. When every build passes, the workflow publishes the release. The updater reads `releases/latest/download/latest.json`, so installed apps see the update only then. If a build fails, the release stays a draft: fix the cause on `main` in a new PR, or rerun the failed jobs from the Actions tab if the failure was flaky.

The version lives in `package.json`. `tauri.conf.json` reads it from there, and release-please also writes it to `src-tauri/Cargo.toml` and `Cargo.lock`, which the CLI's `aether --version` reports. Do not bump any of them by hand. To force a version, add a `Release-As: 2.0.0` footer to a commit.

The landing page (`site/index.html`) links each download to the latest published release's asset whose name ends in `aarch64.dmg`, `x64.dmg`, `x64-setup.exe`, `.AppImage`, `.deb`, or `.rpm`. If the bundle names change, update the `data-suffix` attributes there. Until a release is published, its buttons open the Releases page.

## macOS signing

The app is ad-hoc signed (`"signingIdentity": "-"` in `tauri.conf.json`) and not notarized, so on first launch macOS asks the user to allow it in System Settings, Privacy & Security, Open Anyway. To notarize, get an Apple Developer ID certificate, add the `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` secrets, pass them to the `tauri-action` step, and remove `signingIdentity`. Pass them only once they are set: an empty `APPLE_CERTIFICATE` makes the bundler try to import it and fail.
