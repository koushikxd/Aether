# Android

The Android app is the same Tauri app as desktop: the Rust core and the React + TipTap frontend, with a phone layout and git through libgit2. It holds one workspace, cloned from the user's git repository into app-private storage, and syncs it. What users see is in [project-spec.md](project-spec.md#android). The libgit2 backend and the clone, token, and author commands are in [git-sync.md](git-sync.md#android-libgit2). Release signing is in [releasing.md](releasing.md#android-signing).

## Toolchain

| Piece       | Version                                                                     |
| ----------- | --------------------------------------------------------------------------- |
| Rust target | `aarch64-linux-android` (`rustup target add aarch64-linux-android`), stable |
| Android NDK | 29.0.14206865                                                               |
| JDK         | 17                                                                          |
| Android SDK | compileSdk and targetSdk 37, minSdk 24 (`gen/android/app/build.gradle.kts`) |
| Gradle, AGP | the wrapper's Gradle 9.6.1 and AGP 9.3.1, downloaded by the build           |

`spikes/android-device/env.sh` sets up the shell for macOS: `ANDROID_HOME` (`~/Library/Android/sdk`), `NDK_HOME`, `JAVA_HOME` (Homebrew `openjdk@17`), rustup's cargo first on `PATH`, and the NDK's clang as the `aarch64-linux-android` linker. Source it in each shell that builds: `. spikes/android-device/env.sh`. On another OS, set the same variables. CI installs the same NDK and JDK (`.github/workflows/release.yml`, the `android` job).

## Build and install

```sh
. spikes/android-device/env.sh
bun tauri android build --debug --apk --target aarch64
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
adb shell monkey -p com.aether.app -c android.intent.category.LAUNCHER 1
```

The build runs `bun run build` for the frontend, then Gradle, which builds the Rust library. Only arm64 is built, here and in CI. A debug build needs no keystore. Android refuses to install over an app signed with another key, so between a debug build and a release APK, uninstall first (`adb uninstall com.aether.app`), which deletes the clone and anything not yet pushed.

`src-tauri/gen/android/` is tracked: `MainActivity.kt` (edge to edge, `setDarkBars`), `AndroidManifest.xml`, the backup rules that keep the key store out of backups, and the signing block in `app/build.gradle.kts`. Edit them in place. A release build runs R8, which strips any method only Rust calls over JNI, so mark each one `@Keep`. A debug build does not minify and will not show the crash. The files Tauri writes on each build (`tauri.properties`, `tauri.build.gradle.kts`, `jniLibs`, `assets/tauri.conf.json`) are git-ignored. I believe `tauri android init` would regenerate the project over the tracked changes; I have not tried it.

After changing code behind `#[cfg(desktop)]` or `#[cfg(target_os = "android")]`, run `cargo clippy --target aarch64-linux-android -- -D warnings` in `src-tauri/` with `env.sh` sourced, as well as the desktop clippy. Desktop builds compile and lint `git/libgit.rs` too.

## Debug the WebView

A debug build's WebView takes DevTools connections. `spikes/android-device/cdp.mjs` evaluates one JavaScript expression in the app's page over the forwarded DevTools socket and prints the result:

```sh
PID=$(adb shell pidof com.aether.app)
adb forward tcp:9333 localabstract:webview_devtools_remote_$PID
node spikes/android-device/cdp.mjs 'navigator.userAgent'
```

The forward names the process, so repeat it after the app restarts.

## Seed a workspace

`spikes/android-device/seed.sh` skips cloning. It needs a debug build (`run-as`). It stops the app, copies `spikes/android-device/fixture/*.md` into `/data/user/0/com.aether.app/workspace`, the folder a clone uses, and writes the app's `config.json` to open it. The seeded workspace is not a git repository, so the header shows no sync state and Remove workspace refuses. `pull.sh "<page>"` prints a page as the app saved it. `open-page.sh` seeds, launches, and opens the fixture page; it predates the phone layout, so its style that hides the desktop sidebar now hides nothing.

## Run the git2 tests on a phone

`spikes/android-device/run-core.sh` builds the tests of `spikes/git2-sync` (a standalone crate, not the app) for `aarch64-linux-android`, pushes each test binary to `/data/local/tmp/aether-spike` on the phone, runs them one thread at a time, and writes the output to `spikes/android-device/core-result.txt`. It skips the two tests that compare with the `git` program, which Android lacks. The HTTPS clone, commit, and push test reads `/data/local/tmp/aether-spike/creds` on the phone (line 1 a throwaway repository's `https://` URL, line 2 a fine-grained token) and skips without it.

The app's own libgit2 code runs on the host: `vault_tests_libgit` and the clone tests in `tests.rs`, under `bun run test:rust`.

## Differences from desktop

- **No hooks.** libgit2 runs none, so the `pre-commit` plaintext guard never fires on the phone. The app's commits check in Rust instead (`vault::refuse_staged`), on every platform. See [private-pages.md](private-pages.md).
- **Abort works like `git merge --abort`.** libgit2 has none, so `libgit::abort_merge` resets the index, then checks out HEAD only for the files the merge staged or left in conflict. Edits made to other pages while the conflicts waited stay (`abort_merge_keeps_edits_made_while_conflicts_waited` runs on both backends).
- **No `init.defaultBranch`.** The phone has no git config. New repositories and clones of an empty remote start on `main` by name (`libgit::BRANCH`).
- **TLS.** libgit2's OpenSSL finds no CA certificates on Android. At startup `libgit::load_android_cas` adds every PEM in `/apex/com.android.conscrypt/cacerts`, or in `/system/etc/security/cacerts` when that is missing. It calls `libgit2_sys::init()` first: adding a certificate before it segfaults. Without the certificates, HTTPS fails with "the SSL certificate is invalid".
- **HTTPS and a token only.** `git_clone_workspace` refuses other URLs. libgit2 authenticates as `x-access-token` with the token in the key store. It ignores proxy settings unless asked, so `libgit` sets `ProxyOptions::auto()`.
- **Key store.** `key_store/android.rs` keeps the vault key and the git token through `keyring-core` and `android-native-keyring-store`: entries in SharedPreferences (`keyring-default.xml`) encrypted with an Android Keystore key. Backups and device transfers leave that file out, since the Keystore key never leaves the device. They leave out the workspace too, which holds private pages in plaintext, and `config.json`, which points to it. I believe a restored phone opens to the clone screen.
- **Keyboard.** No native insets code. The keyboard shrinks `window.visualViewport` and leaves the layout viewport alone (seen on WebView 158), so `mobile/useKeyboardInset.ts` measures the gap under the visual viewport. The editor toolbar, bottom sheets, and the clone screen's button sit on it.
- **Edge to edge and the status bar.** `MainActivity` calls `enableEdgeToEdge()`, so the app draws under the status bar and pads its top by `env(safe-area-inset-top)`. Android picks the status bar icons' color from the system theme; `set_title_bar_theme` calls `MainActivity.setDarkBars` over JNI so they follow the app's theme.
- **Launcher icon.** An adaptive icon: `src-tauri/icons/android/` holds the stack shrunk into the launcher's safe zone (`foreground.svg`) and the dark backdrop (`background.svg`). After changing them, regenerate the mipmaps without touching the desktop icons: `bun tauri icon src-tauri/icons/android/icon.json -o "$TMPDIR/icons" && cp -R "$TMPDIR/icons/android/" src-tauri/gen/android/app/src/main/res/`.
- **Created times.** The phone has no git CLI, so `created::backfill` skips the commit that first added a page and takes the file's birth time, or its modification time. A clone writes every file at once, so pages missing from `.aether/created.tsv` all look created at clone time; lines a desktop already wrote arrive with the clone.
- **System Back.** `mobile/useSystemBack.ts` registers `onBackButtonPress` only while Back has somewhere to go. At home nothing is registered, and Android closes the app.
- **File cards.** The opener plugin hands Android a bare path, which no other app may read. `open_asset` calls `MainActivity.openFile` over JNI instead, which grants a `content://` URI from the FileProvider (`res/xml/file_paths.xml` exposes only `workspace/assets/`) and lets the user pick the app.
- **No File or Image in the slash menu.** The dialog plugin returns `content://` URIs, which `copy_*_to_assets` cannot read, so the phone drops both. The toolbar's Add image uses a file input and adds the bytes the way a paste does.
- **Long-press selects a word.** Android fires `contextmenu` after the long-press selects; the editor's table menu would put the caret at the finger and drop that selection, so the phone skips it.
- **Reordering pages is a hold, then a drag.** dnd-kit's `TouchSensor` waits 250 ms and allows 8 px of drift, so a swipe scrolls the list and a tap opens the page. Once a row lifts, dnd-kit cancels `contextmenu` and clears the text selection the long-press made. Tested with touch events sent through the DevTools protocol, not yet on a phone.
- **No block handle.** In the first typing test on a phone, a tap moved a list item, and that reached the saved file. The cause is unknown. The phone layout has no block handle, so blocks do not move on touch.
- **Opening files.** The manifest lists Aether for markdown files, generated from `tauri.conf.json`'s file associations. I found no code that opens such a file on Android (`handle_cli_args` reads the command line, and `RunEvent::Opened` is macOS only), so I believe it only launches the app.
- **Updates.** The updater plugin is desktop-only. Android releases apart from desktop, tagged `android-vX.Y.Z` (see [releasing.md](releasing.md)), and GitHub's Latest release stays desktop's. So `mobile/apkUpdate.ts` lists the `android-v` tags, takes the highest version, fetches that tag's release, compares the version with `getVersion()`, and offers the release's `.apk` in a toast that opens it in the browser; Android installs it only when it is signed with the same key. release-please tags a release while it is still a draft, and GitHub hides drafts from anonymous requests, so a draft counts as no update. The webview's CSP blocks those fetches on desktop, so `tauri.android.conf.json` repeats the CSP with `connect-src` adding `https://api.github.com`: change both CSPs together. Unauthenticated, GitHub allows 60 requests an hour per IP, far above one check (two requests) per launch.

## Not verified on a phone yet

- A file card on a phone with no app for its type ("No app on this phone opens …").
- [tauri#16668](https://github.com/tauri-apps/tauri/issues/16668): when the activity is recreated, the old WebView keeps running and receives IPC replies. The manifest's `configChanges` covers rotation, screen size, and dark mode, so I believe those do not recreate the activity; switching navigation mode is unchecked.
