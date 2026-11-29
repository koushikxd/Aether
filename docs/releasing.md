# Releasing

1. Bump the version in `package.json` and `src-tauri/tauri.conf.json`.
2. Commit to `main`, then tag and push: `git tag v0.5.0 && git push origin v0.5.0`.
3. The release workflow (`.github/workflows/release.yml`) builds macOS (Apple Silicon and Intel, as separate jobs), Windows, and Linux, signs the updater artifacts with the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repo secrets, and creates a draft GitHub release with `latest.json`.
4. When it finishes, update the description in `latest.json` from GitHub: the updater shows its `notes`, and editing the release notes does not change it.
5. Review, edit the notes, and publish. The updater reads `releases/latest/download/latest.json`, so installed apps see the update only once the release is published.

The landing page (`site/index.html`) links each download to the latest published release's asset whose name ends in `aarch64.dmg`, `x64.dmg`, `x64-setup.exe`, `.AppImage`, `.deb`, or `.rpm`. If the bundle names change, update the `data-suffix` attributes there. Until a release is published, its buttons open the Releases page.

## macOS signing

The app is ad-hoc signed (`"signingIdentity": "-"` in `tauri.conf.json`) and not notarized, so on first launch macOS asks the user to allow it in System Settings, Privacy & Security, Open Anyway. To notarize, get an Apple Developer ID certificate, add the `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` secrets, pass them to the `tauri-action` step, and remove `signingIdentity`. Pass them only once they are set: an empty `APPLE_CERTIFICATE` makes the bundler try to import it and fail.
