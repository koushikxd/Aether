# The Android app

Decisions specific to the phone layout and the Android build.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `spikes/android-device/cdp.mjs`

- spikes/android-device/cdp.mjs drives the app's WebView on a phone over Chrome DevTools Protocol on port 9333, which only works after `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`.

## `spikes/git2-sync/tests/device.rs`

- spikes/git2-sync/tests/device.rs only compiles for Android and runs on a phone over adb through spikes/android-device/run-core.sh.

## `src-tauri/src/bin/aether-cli/main.rs`

- The aether CLI binary builds only on desktop: Android has no shell to run it, and the app modules it drives (agent_git mailbox, install) are not compiled there.

## `src-tauri/src/commands/assets.rs`

- On Android, commands/assets.rs open_on_android calls MainActivity.openFile over JNI, because the opener plugin hands other apps a bare file path they may not read, while openFile grants a content URI.

## `src-tauri/src/commands/git.rs`

- commands/git.rs git_clone_workspace clones into the app's own workspace folder for devices (Android) with no folder to pick, and an empty token is allowed for public remotes.

## `src-tauri/src/commands/install.rs`

- commands/install.rs (installing the CLI and the agent skill) is desktop only, because Android has no shell or agents to install them for.

## `src-tauri/src/commands/system.rs`

- On Android, commands/system.rs set_title_bar_theme calls MainActivity.setDarkBars, because Android sets the status bar icon color from the system theme only once and would not follow the app's theme otherwise.

## `src-tauri/src/git/libgit.rs`

- libgit.rs BRANCH names main as the initial branch explicitly, because a phone has no git config (init.defaultBranch) to name it.

## `src-tauri/src/lib.rs`

- On Android, `lib.rs` setup calls `git::libgit::load_android_cas` before anything can sync, so the first HTTPS git remote already verifies against the system CA certificates.

## `src-tauri/src/workspace.rs`

- workspace::cloned_path puts a cloned workspace in the app's data folder under `workspace`, because a phone has no folder the user picks.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, the editor's onContextMenu does not open the table menu on mobile, because a phone long-press fires contextmenu after selecting a word and the menu would collapse that selection.
- In src/components/editor/Editor.tsx, the phone layout renders MobileToolbar instead of BlockHandle and SelectionToolbar, because touching the block handle moved blocks on a phone; the mobile toolbar covers both roles.

## `src/components/editor/MobileToolbar.tsx`

- In src/components/editor/MobileToolbar.tsx, keepEditorFocus prevents default on pointerdown and mousedown in the toolbar, except on input elements. A tap that took focus from the editor would close the phone's soft keyboard; the page search input is the one exception.
- In src/components/editor/MobileToolbar.tsx, ToolButton marks unavailable actions with aria-disabled and drops the click handler instead of setting disabled, because a tap on a disabled button blurs the editor on a phone and closes the keyboard.
- In src/components/editor/MobileToolbar.tsx, LinkPagePanel focuses its search input on mount so the phone's soft keyboard stays up, now typing into the page search instead of the editor.
- In src/components/editor/MobileToolbar.tsx, MobileToolbar closes any open sheet when the editor gains focus, because the soft keyboard comes back and takes the sheet's place.
- In src/components/editor/MobileToolbar.tsx, insert runs an insert-sheet command on the current block when it is empty, as typing / does, and otherwise first adds a new block below the caret's block and runs the command there.
- In src/components/editor/MobileToolbar.tsx, the hidden image file input is rendered even while the toolbar is hidden. Opening Android's photo picker blurs the editor, which hides the toolbar, and an unmounted input would lose the picked file.
- In src/components/editor/MobileToolbar.tsx, the toolbar adds env(safe-area-inset-bottom) padding when no keyboard is showing, so it clears Android's gesture bar.
- In src/components/editor/MobileToolbar.tsx, opening the Insert block sheet blurs the editor on purpose, so the soft keyboard closes and the sheet takes its place.

## `src/components/editor/SlashCommand.tsx`

- In src/components/editor/SlashCommand.tsx, SLASH_COMMANDS drops File and Image on Android, because Android's file picker returns content:// URIs that the asset copy commands cannot read. On phones, MobileToolbar's Add image button, which reads the file through a file input, covers images.

## `src/components/mobile/MobileApp.tsx`

- On the phone, MobileApp keeps the merge editor closed until the user taps the conflicts alert, because syncs run on their own and should not throw the user into a merge.
- MobileApp resets `mergeOpen` when conflicts reach zero so a later merge again waits for a tap instead of opening by itself.
- MobileApp sets `data-shell="mobile"` on the html element so App.css shows the pressed state for buttons and links on the phone only; desktop does not show it.
- MobileApp routes Android's system Back to close an open sheet first, then the merge editor, then go up a level; at home it leaves Back to Android, which closes the app, as Android apps do.
- MobileApp pads its root by `env(safe-area-inset-top)` because the Android app draws under the status bar.

## `src/components/mobile/MobileHome.tsx`

- MobileHome debounces search by 200 ms (`SEARCH_DELAY_MS`), long enough to skip the keystrokes of a word typed on a phone.
- MobileHome requires a 250 ms hold (`HOLD_MS`) before a page row lifts for dragging, so a swipe still scrolls the list and a tap still opens the page.
- MobileHome allows 8 px of finger movement (`HOLD_TOLERANCE_PX`) during the hold before a drag, because a finger drifts while held still.
- MobileHome's `ABOVE_FINGER` dnd-kit modifier floats the dragged page's label above the finger, which would otherwise hide the label and the drop line.
- On the phone, `placeAt` in MobileHome uses an edge of 0.5 so every drop goes next to a row; nesting a page under another stays in the Move action.
- MobileHome's page tree starts collapsed, unlike desktop's, because a phone shows few rows.
- In MobileHome only rows of the Pages tree drag; pinned rows do not, because a pin's position is not its page's position in the tree.

## `src/components/mobile/MobilePage.tsx`

- `useTitleScrolledAway` in src/components/mobile/MobilePage.tsx watches mutations to re-find the title heading, because the editor replaces the heading's element when a page loads.
- `useTitleScrolledAway` uses an IntersectionObserver with the viewport as root, since the editor's scroller clips the heading out of it, and ignores entries for headings it no longer tracks, since a batch can still hold a replaced heading that reads as out of view.

## `src/components/mobile/MobileSettings.tsx`

- MobileSettings shows the git account rows only on Android, because only there does the app clone the workspace itself.

## `src/components/mobile/SyncStatus.tsx`

- SyncStatus renders a non-breaking space on Android while git status loads, because the Android workspace is always a clone with a remote and its status line will appear; holding its place keeps the title from shifting.

## `src/components/mobile/screenSlide.ts`

- src/components/mobile/screenSlide.ts records the screen change the user asked for in `next`, and only that change slides; a title edit renames the page and changes the screen id too, and must not animate.
- `useScreenSlide` animates screen changes with `element.animate()` rather than a keyed CSS transition, because a key would remount the editor on every page and drop its pending save.

## `src/components/mobile/useMobileShell.ts`

- `useMobileShell` uses a 640 px breakpoint because the desktop layout needs the sidebar (180 px minimum) beside an editor of at least 480 px; phones are 360 to 430 px wide in portrait.
- `useMobileShell` always shows the phone layout on Android, because a phone turned sideways is wider than the breakpoint and the desktop-only features (AI, CLI, updater) do not exist there.

## `src/components/mobile/useMobileSync.ts`

- `useMobileSync` syncs at once when the app goes to the background with changes waiting, because Android can freeze the app soon after.

## `src/components/mobile/useSystemBack.ts`

- `useSystemBack` handles cleanup running before the async Back handler registration resolves by unregistering once it lands.

## `src/components/ui/BottomSheet.tsx`

- src/components/ui/BottomSheet.tsx counts open bottom sheets in a module store so Android's Back can close a sheet before it navigates.
- BottomSheet's `OpenMarker` counts a sheet as open while its content is mounted, which outlasts `open` by the exit animation.
- BottomSheetContent replaces the safe-area bottom padding with 1.25rem while the soft keyboard is up, because the keyboard covers the gesture bar.

## `src/services/git.ts`

- In src/services/git.ts, `CloneRequest.url` is the repository's HTTPS address, because the Android clone authenticates with a personal access token over HTTPS rather than SSH keys.
- In src/services/git.ts, `CloneRequest.token` is a fine-grained personal access token with Contents read and write permission, the minimum scope the app needs to clone, pull, and push the workspace repository.
- `cloneWorkspace` in src/services/git.ts clones the repository into the app's data folder (`workspace::cloned_path`) rather than a user-picked folder, and resolves to that path; only this cloned workspace can later be removed from the device.

## `src/services/system.ts`

- In src/services/system.ts, onSystemBack registers a handler for Android's system Back button and returns a function that unregisters it. While no handler is registered, Android handles Back itself and closes the app, so screens that must intercept Back keep a handler registered.

## `tests/e2e/fake-backend.ts`

- The fake backend in tests/e2e/fake-backend.ts stores the Channel passed to plugin:app|register_listener for back-button, as Tauri's app plugin keeps the onBackButtonPress handler, so pressBack can call it.
- pressBack in tests/e2e/fake-backend.ts sends the Back handler an OnBackButtonPressPayload with canGoBack false, because Aether's webview never navigates and so has no history of its own.

## `tests/e2e/mobile/editor-toolbar.spec.ts`

- Android's soft keyboard shrinks the visual viewport and leaves the layout viewport alone, so useKeyboardInset in src/components/mobile/useKeyboardInset.ts measures the keyboard as the gap below the visual viewport. The mobile E2E tests replace window.visualViewport with a plain stand-in to play the keyboard.
- useKeyboardInset in src/components/mobile/useKeyboardInset.ts treats a gap under 1px as no keyboard, because Android WebView 158 on a 2.625 dpr phone reports the visual viewport 0.14px short of the layout viewport with no keyboard up. The editor toolbar test covers that case.
- SLASH_COMMANDS in src/components/editor/SlashCommand.tsx drops the File and Image commands on Android because Android's file picker returns content:// URIs, which the asset commands cannot read. The phone toolbar's Add image covers images instead.
- On Android, a long-press selects the word under the finger and then fires a contextmenu event. The long-press test in tests/e2e/mobile/editor-toolbar.spec.ts reproduces that order to check the editor keeps the selected word.

## `tests/e2e/mobile/home.spec.ts`

- Android's soft keyboard shrinks the visual viewport and leaves the layout viewport alone, so the mobile tests in tests/e2e/mobile/home.spec.ts install a stand-in visualViewport to play the keyboard and check the bottom bar rides above it.

## `tests/e2e/mobile/navigation.spec.ts`

- On the Android home screen, the app does not handle the system Back press (pressBack returns false), so Android's Back closes the app as usual; inside a page, Back goes up one level.
- The phone editor (MobileToolbar branch in src/components/editor/Editor.tsx) renders no BlockHandle, because touching a block on a phone with the handle on moved the block by accident.
