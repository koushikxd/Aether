# Releasing

Desktop and Android release apart, each with its own version, changelog, and GitHub release. [release-please](https://github.com/googleapis/release-please) cuts both from the commit messages on `main`, so write them as `type(scope): what changed`.

|            | Desktop                                                                               | Android                                                                      |
| ---------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Config     | `release-please-config.json`                                                          | `release-please-config-android.json`                                         |
| Version in | `.release-please-manifest.json`, `package.json`, `src-tauri/Cargo.toml`, `Cargo.lock` | `.release-please-manifest-android.json`, `src-tauri/tauri.android.conf.json` |
| Changelog  | `CHANGELOG.md`                                                                        | `CHANGELOG-android.md`                                                       |
| Release PR | `chore(release): v1.2.0`                                                              | `chore(release): android v1.1.1`                                             |
| Tag        | `v1.2.0`, marked Latest                                                               | `android-v1.1.1`, never Latest                                               |

## Which release a commit lands in

release-please picks by the files a commit changes, not by its scope. Each config sees every commit except one whose files all sit under that config's `exclude-paths`:

- Desktop skips `site/`, `src/components/mobile/`, `src-tauri/gen/android/`, `src-tauri/icons/android/`, and `tests/e2e/mobile/`.
- Android skips `site/`, `skills/`, and the CLI in `src-tauri/src/bin/`.

So a fix in the Rust core or the editor releases both apps, a landing page change in `site/` releases neither, a fix only in `src/components/mobile/` releases Android alone, and a CLI change releases desktop alone. To ship a change on one side only, keep its PR's files on that side. `exclude-paths` takes folders, not single files, so a commit that changes only `tauri.android.conf.json` or `docs/android.md` still counts for desktop; the type decides whether it bumps anything.

## Cutting a release

1. Every push to `main` opens or updates each side's release PR, when it has commits to release. The PR bumps that side's version and adds the commits to its changelog. Which commit types bump which version is in [git-conventions.md](git-conventions.md).
2. Edit the PR's changelog if a line needs rewording.
3. Run the dry run: `gh workflow run release.yml --ref main`, or Actions, Release, Run workflow. It builds every desktop platform and the signed APK with the release's own steps, and releases nothing. The release PR runs no CI of its own, and PR CI builds neither macOS, Android, nor any installer, so this is the first place a break on those shows before it holds a release back. It cannot catch GitHub failing to start a job; rerun those.
4. Merge the PR once the dry run passes. The two PRs merge independently.
5. The release workflow (`.github/workflows/release.yml`) creates a draft release and its tag for the side that merged, then builds into it:
   - Desktop: macOS (Apple Silicon and Intel, as separate jobs), Windows, and Linux. It signs the updater artifacts with the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repo secrets. The changelog section becomes the release body and the `notes` in `latest.json`, which the in-app update toast shows.
   - Android: an arm64 APK (see [Android signing](#android-signing)).
6. When that side's builds pass, the workflow publishes its release. A failed Android build does not hold desktop back, and the reverse. If a build fails, the release stays a draft: fix the cause on `main` in a new PR, or rerun the failed jobs from the Actions tab if the failure was flaky.

The desktop updater reads `releases/latest/download/latest.json`, so desktop's release must stay GitHub's Latest: `publish-android` passes `--latest=false`. The Android app and the landing page find the newest `android-v` tag and read its release; see [android.md](android.md).

Do not bump any version by hand. Desktop's `tauri.conf.json` reads its version from `package.json`, and the CLI's `aether --version` reports `Cargo.toml`'s. Android's version in `tauri.android.conf.json` overrides it on Android. To force a version, add a `Release-As: 2.0.0` footer to a commit; it applies to every side the commit lands in.

The landing page (`site/index.html`) links each Windows and Linux download to the Latest release's asset whose name ends in `x64-setup.exe`, `.AppImage`, `.deb`, or `.rpm`, and the Android button to the newest Android release's `android_arm64.apk`. If the bundle names change, update the `data-suffix` attributes there. Until a release is published, its buttons open the Releases page. Mac visitors get no download button: they get the command for `site/install.sh`, which builds the asset name `Aether_<version>_<aarch64|x64>.dmg` from the Latest release's tag.

## DMG window

The macOS `.dmg` opens on a designed window: `src-tauri/dmg/background.html`, rendered to a Retina TIFF by `bun scripts/dmg-background.ts` (needs ImageMagick). Edit the HTML, rerun the script, and commit both. The window size and icon positions are under `bundle.macOS.dmg` in `tauri.conf.json`; keep them in step with the HTML. Check the result by building a `.dmg` locally (`bun tauri build --bundles dmg`) and opening it in both light and dark appearance.

## Android signing

The `android` job in the release workflow builds an arm64 APK, signs it, and uploads it to the Android release as `Aether_<version>_android_arm64.apk`. Android derives `versionCode` from the version as `major * 1000000 + minor * 1000 + patch`, so every release-please bump raises it; keep minor and patch below 1000. Android's version started at 1.1.0, the last release that shipped both apps, and must never go below it: a phone refuses an update with a lower `versionCode`.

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

To build a signed APK locally, create `src-tauri/gen/android/keystore.properties` (git-ignored) with `keyAlias=`, `password=`, and `storeFile=` set to the keystore's absolute path, then run `bun tauri android build --apk --target aarch64`. Without that file, release builds come out unsigned and debug builds are unaffected.

## macOS signing

The app is ad-hoc signed (`"signingIdentity": "-"` in `tauri.conf.json`) and not notarized, so macOS refuses to open a copy downloaded in a browser until the user clicks Open Anyway in System Settings, Privacy & Security. The landing page sends Mac users to `site/install.sh` instead: it downloads the `.dmg` with `curl`, which sets no quarantine flag, so Gatekeeper never checks the app. Once notarized, the `.dmg` links can come back. To notarize, get an Apple Developer ID certificate, add the `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` secrets, pass them to the `tauri-action` step, and remove `signingIdentity`. Pass them only once they are set: an empty `APPLE_CERTIFICATE` makes the bundler try to import it and fail.
