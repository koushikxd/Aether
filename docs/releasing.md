# Releasing

Releases are cut by [release-please](https://github.com/googleapis/release-please) from the commit messages on `main`, so write them as `type(scope): what changed`.

1. Every push to `main` opens or updates a PR titled `chore(release): vX.Y.Z`. It bumps the version and adds the new commits to `CHANGELOG.md`. Which commit types bump which version is in [git-conventions.md](git-conventions.md).
2. Edit that PR's `CHANGELOG.md` if a line needs rewording, then merge it.
3. The release workflow (`.github/workflows/release.yml`) creates a draft release and its tag, builds macOS (Apple Silicon and Intel, as separate jobs), Windows, Linux, and Android (see [Android signing](#android-signing)) into it, and signs the updater artifacts with the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repo secrets. The changelog section becomes the release body and the `notes` in `latest.json`, which the in-app update toast shows.
4. When every build passes, the workflow publishes the release. The desktop updater reads `releases/latest/download/latest.json`, and the Android app reads the same release from GitHub's API and offers its `.apk`, so installed apps see the update only then. If a build fails, the release stays a draft: fix the cause on `main` in a new PR, or rerun the failed jobs from the Actions tab if the failure was flaky.

The version lives in `package.json`. `tauri.conf.json` reads it from there, and release-please also writes it to `src-tauri/Cargo.toml` and `Cargo.lock`, which the CLI's `aether --version` reports. Do not bump any of them by hand. To force a version, add a `Release-As: 2.0.0` footer to a commit.

The landing page (`site/index.html`) links each download to the latest published release's asset whose name ends in `aarch64.dmg`, `x64.dmg`, `x64-setup.exe`, `.AppImage`, `.deb`, `.rpm`, or `android_arm64.apk`. If the bundle names change, update the `data-suffix` attributes there. Until a release is published, its buttons open the Releases page.

## Android signing

The `android` job in the release workflow builds an arm64 APK, signs it, and uploads it to the same release as `Aether_<version>_android_arm64.apk`. The release is published only after it passes too. Android derives `versionCode` from the version as `major * 1000000 + minor * 1000 + patch`, so every release-please bump raises it; keep minor and patch below 1000.

The job needs three repo secrets. Without them it fails and the release stays a draft. To create them once:

1. Generate a keystore with the `keytool` from JDK 17 or later. Use a letters-and-digits password; the job writes it into a Java properties file, where `\` and `:` are special.

   ```sh
   keytool -genkey -v -keystore aether-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Add the secrets in GitHub, Settings, Secrets and variables, Actions:
   - `ANDROID_KEY_BASE64`: the output of `base64 -i aether-release.jks`.
   - `ANDROID_KEY_ALIAS`: `upload`, or the alias you chose.
   - `ANDROID_KEY_PASSWORD`: the keystore password. `keytool` uses it for the key too.
3. Back up `aether-release.jks` and its password somewhere outside the repo, such as a password manager. Never commit it.

Android installs an update only if it is signed with the same key as the installed app. If the keystore is lost, a new one cannot update existing installs: every user must uninstall Aether, losing local changes that have not synced, and install the new APK.

To build a signed APK locally, create `src-tauri/gen/android/keystore.properties` (git-ignored) with `keyAlias=`, `password=`, and `storeFile=` set to the keystore's absolute path, then run `pnpm tauri android build --apk --target aarch64`. Without that file, release builds come out unsigned and debug builds are unaffected.

## macOS signing

The app is ad-hoc signed (`"signingIdentity": "-"` in `tauri.conf.json`) and not notarized, so on first launch macOS asks the user to allow it in System Settings, Privacy & Security, Open Anyway. To notarize, get an Apple Developer ID certificate, add the `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` secrets, pass them to the `tauri-action` step, and remove `signingIdentity`. Pass them only once they are set: an empty `APPLE_CERTIFICATE` makes the bundler try to import it and fail.
