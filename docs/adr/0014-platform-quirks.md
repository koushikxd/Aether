# Platform quirks

Behavior of WebKit, WebView2, Tauri, macOS, Windows, and Linux that the code works around. Each entry names the quirk, so it can be removed once the platform fixes it.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `spikes/git2-sync/src/lib.rs`

- load_android_cas (spikes/git2-sync/src/lib.rs, and src-tauri/src/git/libgit.rs) feeds Android's system CA certificates to libgit2's OpenSSL by hand, because openssl-probe only knows Termux's CA path and Android names CA files by an old subject hash OpenSSL's directory lookup no longer uses, so every HTTPS fetch would otherwise fail validation.
- load_android_cas checks /apex/com.android.conscrypt/cacerts before /system/etc/security/cacerts, because Android 14 and later ship updatable CAs in the conscrypt APEX while older releases keep them in /system.
- load_android_cas calls libgit2_sys::init before adding any certificate, because git_libgit2_init creates the SSL_CTX the certificates go into and adding one before it segfaults.
- load_android_cas passes each X509 pointer to GIT_OPT_ADD_SSL_X509_CERT and lets the Rust X509 drop afterwards, which is safe because libgit2's X509_STORE takes its own reference to the certificate.

## `src-tauri/src/bin/aether-cli/cli.rs`

- The CLI's Workspace::as_on_disk respells an id as the entries a case-insensitive file system would match, so a private mark recorded under another letter case still applies.

## `src-tauri/src/commands/ai.rs`

- commands/ai.rs get_expanded_path adds node version manager and installer folders to PATH, because an app started from the macOS Dock does not inherit the shell's PATH and would not find the AI CLIs.

## `src-tauri/src/commands/system.rs`

- commands/system.rs apply_title_bar_theme packs the caption color as 0x00BBGGRR, because Windows COLORREF is little-endian with blue in the high byte.

## `src-tauri/src/git/libgit.rs`

- libgit.rs load_android_cas hands the system's CA certificates to libgit2's OpenSSL, which finds none on Android by itself, so HTTPS remotes verify.
- libgit.rs load_android_cas checks the conscrypt APEX CA folder first, because Android 14 and later ship updatable CAs there, then falls back to /system/etc/security/cacerts.
- libgit.rs load_android_cas calls libgit2_sys::init before adding certificates, because git_libgit2_init creates the SSL_CTX they go into and adding before it segfaults.
- libgit.rs load_android_cas may drop each X509 after passing it to libgit2, because libgit2's X509_STORE takes its own reference.

## `src-tauri/src/install.rs`

- `install::cli_beside` refuses to install the CLI when running from an AppImage, because an AppImage runs from a temporary mount and a link into it breaks once the app quits. Users are told to install the .deb or .rpm package instead.
- On Windows, `install::copy` installs the CLI as a copied `aether.exe` with an `aether-app.txt` file beside it naming the app, instead of a symlink, because creating symlinks on Windows needs admin rights. Unix installs a symlink to the bundled `aether-cli`.
- In `install::copy::install`, a failed copy of the CLI is reported as "Close any terminal running aether, then install again", because Windows refuses to replace an `aether.exe` that is running.
- On Windows, `install::windows::PATH_SCRIPT` edits the user PATH in the registry with `DoNotExpandEnvironmentNames` so `%VAR%` entries stay unexpanded. It then sets and clears a dummy user variable through .NET so Windows broadcasts the change and new terminals see the updated PATH.

## `src-tauri/src/lib.rs`

- On macOS, `lib.rs` `enable_webview_spellcheck_defaults` seeds the WebKit spelling, grammar, and auto-correct keys in NSUserDefaults before the webview is built, because WKWebView reads them per app and they default to off for new bundle IDs, so HTML `spellcheck` and `autocorrect` attributes alone do nothing. Only missing keys are set, so values the user toggled win.

## `src-tauri/src/main.rs`

- `main.rs` sets `windows_subsystem = "windows"` in release builds so Windows does not open an extra console window alongside the app.

## `src-tauri/src/pages/layout.rs`

- `pages::layout::page_name_taken` treats an id as taken when its file or folder exists, except when that path is the renamed page's own file or sub-page folder (compared with `same_file`), because a case-only rename finds the page itself under the new name on a case-insensitive file system. A folder counts too, since the page would pass it off as its sub-pages.
- `pages::layout::rename_path` performs a case-only rename through a temporary `.aether-rename` name, because some case-insensitive file systems do not apply a rename that only changes case.

## `src-tauri/src/pages/names.rs`

- `pages::names::expand_name_template` writes `{time}` as `HH-MM-SS` with dashes, because a colon cannot appear in a file name on Windows (and `sanitize_filename` would replace it anyway).

## `src-tauri/src/paths.rs`

- `paths::is_app_dir` compares app and tool folder names (`.git`, `.aether`, `.obsidian`, `.trash`) without case, because on a case-insensitive file system `.Git/` is the same folder as `.git/` and must never be treated as holding pages.
- `paths::has_exact_name` checks that the parent folder lists an entry with exactly the file's name, because on a case-insensitive file system `exists()` on `page.md` also finds `Page.md`.
- `paths::sub_page_dir` returns a page's sub-page folder (`Page/` next to `Page.md`) only when the folder's name matches the id exactly, as the sidebar does, because on a case-insensitive file system `page/` is a separate folder next to `Page.md`. Reserved and ignored folders are never sub-page folders.

## `src-tauri/src/relink.rs`

- `relink::is_absolute` treats any destination starting with `/` or `\`, or with a URL-scheme-like prefix before `:`, as absolute; the scheme rule deliberately also matches a Windows drive letter such as `C:`, so such paths are never rewritten as relative links.

## `src-tauri/src/tests.rs`

- Deleting a bare page must not touch a page whose name differs only in case, because on case-insensitive file systems such as macOS's default APFS, opening `page.md` opens `Page.md`. The test deleting_a_bare_page_keeps_a_page_whose_name_differs_only_in_case in src-tauri/src/tests.rs guards this.
- The get_page_info test in src-tauri/src/tests.rs sets the file's modified time a day ahead, not behind, because on macOS setting an earlier modified time also moves the birth time back, which would hide whether the created time comes from the modified time.

## `src-tauri/src/watcher.rs`

- The watcher handler in src-tauri/src/watcher.rs accepts notify::EventKind::Any alongside create, modify and remove, because some notify backends report renames and unclassified changes as Any.
- The watcher tests canonicalize the workspace root before watching, because notify reports canonical event paths and the temp dir can sit behind a symlink (as /var does on macOS), so the roots would not match.

## `src-tauri/tests/cli.rs`

- CLI error messages show Windows paths as people type them, never the `\\?\` verbatim form that std::fs::canonicalize returns on Windows. The private-page CLI test asserts this.

## `src/App.tsx`

- The backend opens a markdown file from outside the workspace in its own window at `index.html?mode=preview&file=<path>` (create_preview_window in src-tauri/src/window.rs), and getWindowMode in src/App.tsx reads those query params to render the preview instead of the main app.
- On a cold start with a file argument, the main window can take focus back from the preview when its webview finishes loading. So a preview opened before then is recorded in `AppState::main_page`, and the `on_page_load` hook in src-tauri/src/lib.rs focuses it again at the main webview's `PageLoadEvent::Finished` (`window::main_page_loaded`). A fixed delay would guess at how long the main webview takes to load.
- src/App.tsx prevents the webview's native context menu everywhere except inputs, textareas, the editor and the page list, because the native menu is only useful where it offers Copy and Paste and otherwise exposes browser items like Reload.

## `src/components/editor/CodeBlockView.tsx`

- In src/components/editor/CodeBlockView.tsx, the mermaid and SVG preview still renders a hidden NodeViewContent inside a zero-height wrapper. TipTap needs the node view's content DOM mounted to track and edit the code block's text, even while only the rendered preview is visible.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, the page-load effect blurs the editor before showing a different page's content, to avoid a leftover caret from the previous page appearing in the new content.
- In src/components/editor/Editor.tsx, the source-mode switch layout effect waits a requestAnimationFrame before showInEditor, because TipTap's EditorContent reattaches the ProseMirror view in its own useEffect, which has not run yet during this layout effect. After that frame `coordsAtPos` has a rendered view and a position clamped to the document, so showInEditor catches nothing. On macOS, Home and End scroll the document instead of moving the caret, so an E2E test that places the caret with `caretAtEnd` before measuring scroll measures that scroll, not the switch.
- In src/components/editor/Editor.tsx, the EditorHandle focus calls editor.view.focus() directly instead of editor.commands.focus(). TipTap's focus command waits a frame, and a menu opened in that frame would lose focus to the editor.
- In src/components/editor/Editor.tsx, the header adds left padding (pl-28 on macOS and Linux, pl-11 on Windows) when the sidebar is hidden, to clear the window controls and the sidebar toggle that App pins beside them.

## `src/components/editor/MathExtensions.ts`

- In src/components/editor/MathExtensions.ts, AetherBlockMath's blockMathSelection plugin clears the native DOM selection when a blockMath node is selected. ProseMirror's NodeSelection sets a DOM selection spanning the content before the atom node, which shows a visible highlight bleed.

## `src/components/editor/PageInfoPanel.tsx`

- In src/components/editor/PageInfoPanel.tsx, the created time is nullable because some platforms and file systems record no creation time for a file; the panel then shows no created date.

## `src/components/editor/extensions.ts`

- In src/components/editor/extensions.ts, the codeBlock node view's update callback returns false while a page is loading. ProseMirror reuses node views across setContent, and refusing reuse during a load makes a code block's Preview/Edit state start fresh from the new page's content.
- In src/components/editor/extensions.ts, StarterKit is configured with link: false and AetherLink is added separately with openOnClick false. StarterKit's bundled Link opens every clicked link with window.open, including links to pages, which Aether handles itself in useLinkClicks.

## `src/components/editor/sourceMode.ts`

- In src/components/editor/sourceMode.ts, editorAnchors wraps ProseMirror's posAtCoords in try/catch and falls back to the first block, because posAtCoords can throw for coordinates at the edges of the view.

## `src/components/editor/useEditorPopups.ts`

- In src/components/editor/useEditorPopups.ts, cancelling the math editor puts a text cursor after the math node instead of restoring a NodeSelection, because ProseMirror's NodeSelection leaves a native selection highlight that bleeds around the node.

## `src/components/layout/Sidebar.tsx`

- The Sidebar's title bar row is a Tauri drag region whose buttons sit at the right, because the macOS window controls occupy its left side.

## `src/components/layout/Toaster.tsx`

- The Toaster in src/components/layout/Toaster.tsx sets `pointer-events-auto` on toasts because a Radix modal dialog turns pointer events off everywhere outside it, which would make toasts unclickable.

## `src/components/mobile/apkUpdate.ts`

- `showApkUpdateToast` reports offline when the error is a TypeError, because fetch rejects with a TypeError only when no response arrived.

## `src/components/mobile/useKeyboardInset.ts`

- `useKeyboardInset` measures the soft keyboard as the gap under the visual viewport, because on Android WebView (seen on 158) the keyboard shrinks the visual viewport and leaves the layout viewport alone.
- `keyboardHeight` treats gaps under 1 px as zero because Android WebView 158 reports a subpixel gap with no keyboard (0.14 px at 2.625 dpr), which would replace the safe-area padding.

## `src/components/pages/PageTree.tsx`

- PageTree's row ... button dispatches a synthetic `contextmenu` event from its bottom-left corner, because Radix opens its context menu only from a contextmenu event.

## `src/components/preview/PreviewApp.tsx`

- The preview window in PreviewApp binds `windowPrint` to a no-op, because Cmd+P would print the whole webview window, toolbar included.

## `src/components/settings/UpdateToast.tsx`

- `showUpdateToast` classifies updater failures by message text (404 as no update, network text as offline), because the Tauri updater plugin rejects with a bare message and no error kind.
- UpdateToast settles pending edits after download and before `update.install()`, because on Windows install quits Aether itself.

## `src/components/ui/ColorPicker.tsx`

- `parseColor` in src/components/ui/ColorPicker.tsx uses a canvas 2D context's `fillStyle` to normalize any other CSS color (names, hsl()) to #rrggbb or rgba(), which the earlier cases parse.

## `src/context/PagesContext.tsx`

- In src/context/PagesContext.tsx, `useOptionalPages` returns null outside a `PagesProvider`, because the preview window for markdown files outside the workspace renders the editor without one.

## `src/context/TabsContext.tsx`

- In src/context/TabsContext.tsx, `useOptionalTabs` returns null outside a `TabsProvider`, because the preview window for markdown files outside the workspace has no tabs.

## `src/context/VaultContext.tsx`

- In src/context/VaultContext.tsx, `useOptionalVault` returns null outside a `VaultProvider`, because the preview window for markdown files outside the workspace renders without one.

## `src/context/useTauriEvent.ts`

- In src/context/useTauriEvent.ts, cleanup sets a `mounted` flag and unlistens after the `listen` promise resolves, because Tauri's `listen` registers asynchronously and can finish after the component unmounted.

## `src/lib/assetPaths.ts`

- In src/lib/assetPaths.ts, `ASSET_URL` matches both URL shapes Tauri's `convertFileSrc` produces: `asset://localhost/` on macOS and Linux, and `http(s)://asset.localhost/` on Windows and Android.
- In src/lib/assetPaths.ts, `NOT_RELATIVE` treats any URL scheme, absolute path, or anchor as not page-relative; the scheme pattern deliberately also matches Windows drive letters like `C:` so absolute Windows paths are never resolved against the page folder.

## `src/lib/errors.ts`

- `errorMessage` in src/lib/errors.ts accepts both strings and Error objects because Tauri commands reject with the backend's error sentence as a plain string, while code in the app throws Error. It falls back to a given sentence when neither carries text.

## `src/lib/shortcuts.ts`

- In src/lib/shortcuts.ts, `KeyCombo.mod` means Cmd on macOS and Ctrl elsewhere, while `KeyCombo.ctrl` means the Ctrl key on every platform, so shortcuts like Ctrl+Tab stay Ctrl on macOS.
- In src/lib/shortcuts.ts, `KeyCombo.code` matches the physical `KeyboardEvent.code` instead of `key` for combos where a modifier changes the character, because on macOS Option+F types `ƒ` and the `key` would not match.
- In src/lib/shortcuts.ts, a `KeyCombo` without `shift` requires Shift up for letters but ignores Shift for other keys, because on some keyboard layouts Shift is needed to type `=` or `+` and on others it is not.
- In src/lib/shortcuts.ts, find and replace is Cmd+Option+F on macOS and Ctrl+H elsewhere, because Cmd+H is the macOS Hide command; each platform gets its own convention.
- In src/lib/shortcuts.ts, `tab` and `windowPrint` are not shown in the shortcut lists; the app registers them only to take Tab and Cmd+P so the webview's default focus movement and print dialog do not run.

## `src/types/page.ts`

- PageInfo.created in src/types/page.ts is the file birth time in Unix seconds, not milliseconds; formatDateTime in src/lib/dates.ts multiplies by 1000. It is null on platforms or file systems that do not record a birth time.

## `tests/e2e/fake-backend.ts`

- Tauri commands returning Err(String) reject invoke() with that bare string, not an Error. The fake backend in tests/e2e/fake-backend.ts throws or rejects with strings to match, so the app's errorMessage handling is exercised against the same shape.
- Tauri commands returning Err(String) reject invoke() with that bare string. The fake backend in tests/e2e/fake-backend.ts throws strings at the same points, such as createPage in a hidden folder, to match.

## `tests/e2e/header-actions.spec.ts`

- While a Radix menu is open, Radix marks everything outside it aria-hidden, so role-based locators cannot find other buttons. tests/e2e/header-actions.spec.ts locates the Copy and export button by its aria-label attribute instead.

## `tests/e2e/sidebar-toggle.spec.ts`

- On macOS the window's traffic-light dots (trafficLightPosition in src-tauri/tauri.conf.json) end at about 68px, inside the 44px title bar row, so the sidebar toggle must sit right of 68px in that row; sidebar-toggle.spec.ts asserts this.

## `tests/e2e/update.spec.ts`

- The desktop updater waits for the user to resolve a page conflict before installing, because on Windows the installer quits Aether itself, so nothing may install before unsaved edits are settled.

## `vite.config.ts`

- vite.config.ts serves on port 1420 with strictPort, because tauri.conf.json's devUrl points at localhost:1420 and Tauri cannot follow Vite to another port.
