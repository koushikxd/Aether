# Interaction, focus, and accessibility

Decisions about focus, keyboard handling, layout, and motion that a reader would otherwise "simplify" and break.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/lib.rs`

- In `lib.rs` `run`, the window-state plugin restores only size, position, and maximized for the main window. Visibility is left to setup, which hides the main window when only a preview window opens, and native fullscreen is deliberately not restored.

## `src/App.tsx`

- App in src/App.tsx bumps paletteKey, used as the CommandPalette's React key, each time openPaletteIn runs, so an already open palette remounts and starts in the requested sub-view instead of keeping its old state.
- openAiModal in src/App.tsx switches the view back to main before opening the AI edit modal, because the edit applies to the open page, which the Settings view would cover.
- The sidebar toggle in src/App.tsx is position-fixed in the title bar (left-19 on macOS, left-2 on Windows) so it stays beside the window controls whether the sidebar is open or closed.
- The AI modal backdrop in src/App.tsx appears without a fade, because it takes over from the command menu's own backdrop and a fade would flash.

## `src/components/actions/actions.ts`

- AppAction.scope in src/components/actions/actions.ts decides where a shortcut works: "always" everywhere, "main" in dialogs but not in Settings, and "page" (the default) in neither. scopeAllows implements it.
- AppAction.takesKey lets several actions share one shortcut: when it returns false for where the key was pressed, useShortcutKeys passes the key on to the next matching action instead of consuming it.
- AppAction.run may return false, or a promise of false, to mean nothing happened; CommandPalette's runAction then keeps the command menu open instead of closing it.

## `src/components/actions/useAppActions.tsx`

- useAppActions in src/components/actions/useAppActions.tsx returns every main-window command; App's key handler runs their shortcuts, the command menu lists those with a label in the object's key order, and the shortcut lists show their keys. Reordering entries reorders the menu.
- In useAppActions the tab-switching shortcuts use notInMenu as takesKey, because while the command menu is open Cmd+1-9 run the menu's rows.
- The duplicatePage action in useAppActions does not take Cmd+D inside the editor or inputs, because the editor's own Mod-d binding (src/components/editor/blocks.tsx) duplicates the current block there.

## `src/components/actions/useShortcutKeys.ts`

- keyTarget in src/components/actions/useShortcutKeys.ts counts a key as inside a dialog for any role=dialog or alertdialog except the command menu (data-command-menu), because dialogs handle their own Tab, Enter and arrow keys, while the command menu is a dialog only so it can stack over Settings and its keys switch its views.

## `src/components/ai/AiEditModal.tsx`

- AiEditModal focuses its prompt a frame after it opens, because the command menu can open it while closing Settings, and Settings' focus trap stays active until the end of that commit and would pull focus back.
- AiEditModal does not check for the provider's CLI again: the command menu lists only providers whose CLI it found when it opened, and a CLI removed since then fails the edit with its own error.
- AiEditModal listens for Escape on the window rather than on its input, because the input is disabled while an edit runs and a disabled input receives no key events, yet Escape must still go back.

## `src/components/ai/AiResponseToast.tsx`

- The inline markdown renderer in src/components/ai/AiResponseToast.tsx applies the code-span pattern before bold and italic, because each pass skips parts already rendered as elements, so markdown inside code stays literal.

## `src/components/command-palette/CommandPalette.tsx`

- highlight in src/components/command-palette/FoundPageRow.tsx sorts query words longest first before joining them into one regex alternation, because the alternation takes the first word that matches, so "pages" must win over "pa" where both match.
- The menu is one list with no Search pages or Recent pages view: titles and text are searched together, so the user never picks where to search first. Cmd+Shift+F and Cmd+Shift+O open the same menu, so old habits still work.
- With nothing typed, CommandPalette leaves the open page out of the recent pages, so Cmd+K then Enter switches back to the previous page.
- Commands come before pages only when a command's name starts with the typed text, because someone typing "new" wants New page, while a word inside a command's name is more often a search.
- useFoundPages does not debounce, against the rule in AGENTS.md: a search takes 2 to 19 ms at 10,000 pages, off the UI thread, and the 150 ms wait it replaced was most of the delay for a word that matched. It keeps the last results on screen until the new ones arrive, so the list does not blink.
- Enter on a page row does nothing while the results are for an earlier query, because the row under the selection is about to change. Commands filter in the same render, so they run at once.
- Rows are selected on mouse move, and only when the pointer's screen position changed, because a list that changes under a still pointer also fires mouse events and would steal the selection from the first result.
- The list takes the full width while a command is selected, because an empty preview column looked broken and previewing a page that is not selected would mislead. FoundPageRow caps the matching line at the width it has beside the preview (`58cqw` less the row's padding and icon), so it wraps the same either way and rows never move up or down when the preview comes and goes.
- PagePreview waits 60 ms on a row before it reads the page, so running down the list with the arrow keys does not read and render every page passed. It renders at most the first 6,000 characters, so a very long page does not stall the menu.
- The preview is `inert`, so Tab and clicks never leave the menu's input, and its editor has `role: "document"`, because a read-only editor is not a text box to a screen reader.
- CommandPalette remembers the element that had focus when it opened (openerRef) so it can give focus back to it when the menu closes over Settings.
- CommandPalette focuses its input when it opens and again whenever the view changes, because clicking a row to enter a sub-view moves focus off the input; `view` is a deliberate dependency of that effect.
- In CommandPalette's handleKeyDown, Cmd+1-9 in a sub-view or in new tab mode runs the row in that slot and stops the event, so App and Settings (whose settingsTab shortcut binds Cmd+1-6 to tabs) do not also handle it.
- CommandPalette renders as a Radix dialog so it stacks over the Settings dialog: Escape, focus and clicks go to the menu while it is open and return to Settings when it closes.
- CommandPalette restores focus in Radix's onCloseAutoFocus, because only then is the menu's focus trap gone; focusing earlier would be pulled back into the menu.
- When the command menu closes while Settings is open, CommandPalette refocuses the element inside the open Settings dialog that opened it, because the editor behind Settings cannot take focus. It does so only while focus is still on the body: Radix runs `onCloseAutoFocus` in a timeout after the menu unmounts, and a key pressed before then (`/` to search Settings) may already have moved focus.
- CommandPalette calls onFocusAway only when focus is on the document body after closing, so an action that took focus itself, such as Edit with AI, keeps it.
- CommandPalette disables Radix's own Escape handling and lets its input handle Esc, because Radix learns which layer is on top one render late, so an Esc right after opening could reach and close Settings instead of the menu.
- CommandPalette shows "No recent pages yet." when no rows match an empty query, because only new tab mode, which lists recent pages and no commands, can be empty then.

## `src/components/editor/BlockHandle.tsx`

- In src/components/editor/BlockHandle.tsx, hoveredAt aligns the handle with the list element (block.dom.parentElement) for list items, because list items render to the right of their bullets. Measuring from the item itself would put the handle between the bullet and the text.
- In src/components/editor/BlockHandle.tsx, dropLineAt passes topLevel to blockAtY for non-list blocks, so a top-level block can only be dropped between top-level blocks, while a list item can also be dropped into other lists.
- In src/components/editor/BlockHandle.tsx, BlockHandle resets the drag, the lock, the drop line, and the open menu on every editor update. A doc change shifts block positions, so a menu action or drop computed before it would act on a stale position.
- In src/components/editor/BlockHandle.tsx, onGripDown calls preventDefault and captures the pointer because Radix DropdownMenu.Trigger opens on press. The grip opens the block menu on release instead, and only when the pointer moved less than DRAG_THRESHOLD, so the same grip can both drag a block and open its menu.

## `src/components/editor/ChangedElsewhereDialog.tsx`

- In src/components/editor/ChangedElsewhereDialog.tsx, onOpenAutoFocus prevents Radix from focusing a button and focuses the dialog content instead. The dialog appears mid-typing when the file changes on disk, and a focused button would be triggered by the user's next Space or Enter.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, when a new or empty page loads the editor focuses it and selects all so the user can type, but skips this when the page list has focus, so arrow-key navigation through the list is not interrupted.
- In src/components/editor/Editor.tsx, loading an existing non-empty page does not focus the editor; the user clicks where they want to type.
- In src/components/editor/Editor.tsx, the page actions row is unfolded when either actionsOpen or menuOpen is true, so opening the page menu with the copy and export shortcut shows the row and anchors the menu even when the row is folded.
- In src/components/editor/Editor.tsx, the copy and export shortcut opens the page menu, then opens its Copy and export submenu one frame later. A Radix `Menu.Sub` closes itself in its mount effect's cleanup, which StrictMode runs on mount, so a submenu mounted already open closes at once.
- The page menu (PageActionsMenu.tsx) sets `updatePositionStrategy="always"`, so it repositions every frame while open. Its button slides in with the row, and a menu opened mid-slide was placed where its button started, then jumped.
- In src/components/editor/PageActionsMenu.tsx, the page menu stops ArrowUp and ArrowDown from bubbling, because a window-level handler uses those keys to navigate the page list.
- In src/components/editor/Editor.tsx, EditorContent sets overflow-wrap: anywhere on links and code inside table cells. A long URL or code span may break anywhere so it cannot push other columns out of view, while ordinary words stay whole and a table with many columns scrolls.

## `src/components/editor/FileCard.tsx`

- In src/components/editor/FileCard.tsx, NAME_END keeps the last 12 characters of a file name visible when TruncateMiddle shortens it, because file names often differ only at the end, as in report-v11.pdf and report-v12.pdf.
- In src/components/editor/FileCard.tsx, a failed openAsset shows the backend's error string directly, because the backend (open_asset in commands/assets.rs) returns a sentence the user can act on, such as refusing to open an executable file.
- In src/components/editor/FileCard.tsx, the file card button sets an explicit aria-label with the name and size, because TruncateMiddle renders the name in two pieces that a screen reader would read as two words.

## `src/components/editor/LinkEditor.tsx`

- LinkEditor focuses its first input as it mounts, with `preventScroll`. Tippy has already put the popup in the document by then, but Popper places it a moment later, so a plain focus would scroll the page to where the popup was before it moved.
- In src/components/editor/LinkEditor.tsx, handleKeyDown stops propagation of Tab so it moves focus between the link editor's inputs. The app registers a window-level Tab shortcut (tab in src/lib/shortcuts.ts) that would otherwise swallow it.

## `src/components/editor/MobileToolbar.tsx`

- In src/components/editor/MobileToolbar.tsx, each page title in LinkPagePanel is wrapped in a span with its own dir="auto", so an Arabic or other right-to-left title does not flip the toolbar row through the editor's dir="auto".

## `src/components/editor/BacklinksMenu.tsx`

- Backlinks are a submenu of the page menu, not a count in the page bar: few pages need them often enough to earn a permanent place there.
- The backlinks item sits below Delete, right above the page info. It appears once the lookup answers, after the menu has opened, and there it moves only text, never an item someone is about to click.

## `src/components/editor/Breadcrumbs.tsx`

- Each crumb's sibling menu is a controlled, non-modal Radix DropdownMenu that opens on hover after 300 ms and closes 200 ms after the pointer leaves both the crumb and the menu, so passing over the bar opens nothing and the pointer can cross the gap into the menu.
- A crumb's button prevents default on pointerdown, so Radix does not toggle the menu on press and a click only navigates.
- A crumb remembers whether the editor had focus when its menu opened and gives it back on close, because hovering a crumb should not take the caret away from the page.
- A long path collapses by count (more than four crumbs shows the first, "…", and the last two), not by measuring overflow, which keeps the row's layout free of measurement.

## `src/components/editor/PageHistoryDialog.tsx`

- Page history is in the page menu only, with no shortcut and no button in the page bar, for the same reason as backlinks: it is needed rarely.
- Without a git repository the item stays in the menu, disabled, with what to turn on. Hidden, nobody would learn that the app can do it.
- The note that the current text is not in a commit shows before Restore, not as a confirmation after it: Undo already brings the text back.

## `src/components/editor/PageInfo.tsx`

- In src/components/editor/PageInfo.tsx, created is undefined until getPageInfo answers and null when there is no creation time, so the Created row keeps its place while loading instead of shifting the menu.
- In src/components/editor/PageInfo.tsx, word and character counts are computed once when the page menu opens. The Radix menu is modal, so the page text cannot change while it is open.

## `src/components/pages/PageMenuItems.tsx`

- The sidebar row menu, a tab's menu, and the page menu render the same PageMenuItems, given a ContextMenu or DropdownMenu kit (`MenuKit` in src/components/ui/menu.ts), so a page action added once shows in all three. Each caller adds only what is its own: Select multiple in the sidebar, Close tab items on a tab, Copy and export and page info in the page menu.

## `src/components/editor/Outline.tsx` and `pageOutline.ts`

- The outline rests as short lines at the page's right edge and opens its list on hover. At the default window size only about 50 px is free beside the text, so a list that is always open would not fit, and a button in the page bar would not show which section is in view.
- The outline leaves out the page's title. Every page has one, so counting it would show the outline on pages with a single section.
- Outline is a sticky element inside the editor's scroller, not an overlay beside it, so a classic scrollbar on Windows does not cover it.
- The outline opens on hover only while no mouse button is down, so dragging a text selection to the right edge does not open it.
- The open outline shows level by the length of each heading's line, not by indenting. Indented names left a ragged gap that looked like a mistake, and guide lines in the gap did not fix it. The phone's sheet has no lines, so it shows main headings bold and deeper ones smaller; there all deeper levels look the same.
- The outline's rows spread out from the resting lines only when the whole list fits. A longer list is scrolled to the section in view, so its rows do not line up with the resting lines.
- `usePageOutline` remembers the picked heading with the scroll position it left. A section near the end of the page cannot reach the top, so without it the mark would land on another section until the next scroll.
- `show` uses scrollIntoView and a CSS scroll margin instead of computing scrollTop, because interface zoom scales getBoundingClientRect but not scrollTop.

## `src/components/editor/SearchToolbar.tsx`

- In src/components/editor/SearchToolbar.tsx, the find input's keydown handler stops propagation of Tab so focus moves within the find bar. The app registers a window-level Tab shortcut (tab in src/lib/shortcuts.ts) that would otherwise swallow it.

## `src/components/editor/SelectionToolbar.tsx`

- In src/components/editor/SelectionToolbar.tsx, COLORS uses Notion's text color values because they stay readable on both light and dark backgrounds, and the hex value is what gets written into the page's `<span style="color">`.
- In src/components/editor/SelectionToolbar.tsx, the BubbleMenu prevents default on mousedown so clicking toolbar buttons does not blur the editor or collapse the text selection the toolbar acts on.

## `src/components/editor/TabStrip.tsx`

- In src/components/editor/TabStrip.tsx, each tab's title button sets dir="auto" so an Arabic or Hebrew title reads, and truncates, from the right.
- In src/components/editor/TabStrip.tsx, a tab's menu items act on that tab's page, not the active page, so a right-click on a background tab never touches the open page.
- In src/components/editor/TabStrip.tsx, the tab strip sits in the editor header with a + button after the tabs. Tabs shrink to a minimum width and then the strip scrolls, and empty space in the strip remains a Tauri drag region so the window can still be dragged from it.

## `src/components/editor/assets.ts`

- In src/components/editor/assets.ts, useAssets.insertFiles inserts each file at the end of the current selection with insertContentAt(selection.to) rather than replacing the selection. When several files are dropped or picked, each one lands after the previous instead of overwriting it.
- In src/components/editor/assets.ts, the useAssets drag-drop listener filters out .md and .markdown paths because the Rust side (the DragDrop window event in src-tauri/src/lib.rs) opens dropped markdown files as pages itself. Only other files are copied into assets/ and inserted into the editor.

## `src/components/editor/findReplace.ts`

- In src/components/editor/findReplace.ts, useFindReplace.open focuses inputRef directly only for an already-mounted find bar. A newly mounted SearchToolbar focuses its own input in a frame after mount, since inputRef is still null when open runs.
- In src/components/editor/findReplace.ts, replaceCurrent recomputes matches from the current document before replacing, because the match list is debounced by 150 ms and may not reflect the latest edits.

## `src/components/editor/links.ts`

- In src/components/editor/links.ts, openInBrowser shows the backend's error in a toast because open_url in src-tauri/src/commands/system.rs opens only http, https, and mailto links and rejects other schemes with a message.
- In src/components/editor/links.ts, useLinkClicks opens wikilinks and links to pages on a plain click (Cmd/Ctrl+click opens a new tab), while other links open in the browser only on Cmd/Ctrl+click, so a plain click while editing never leaves the app.

## `src/components/editor/popups.ts`

- In src/components/editor/popups.ts, suggestionPopup's onUpdate ignores updates while props.loading is true. Each keystroke first reports an empty list while items load; positioned at that empty list's height, the popup would never flip above the text near the bottom of the window, so the last list is kept until items arrive.
- In src/components/editor/popups.ts, Escape that closes a suggestion menu stops propagating. The app's Escape shortcut moves focus from the editor to the page list, so without this one press closed the menu and took the caret out of the line.

## `src/components/editor/SlashCommand.tsx`

- The slash menu opens only when a typed edit puts the caret after `/`, not when the caret moves next to one already in the text. Now that `/` works after any space, text such as `Run /tmp` would otherwise open the menu each time the caret passed it, and Enter would pick an item.
- In src/components/editor/SuggestionList.tsx, Enter falls through to the editor when the menu has no row to pick, so a line ending in `/etc` still breaks.

## `src/components/editor/PageLinkSuggestion.tsx`

- pagesTitled puts exact title matches first. The list is cut to a few rows, so an exact match further down would be hidden and the menu would offer to create a second page with the same title.

## `src/components/layout/Home.tsx`

- Home in src/components/layout/Home.tsx re-sorts pages by modified time for its Recent list, because the pages list from PagesContext puts pinned pages first.
- Page titles that truncate (Home rows, PageTree rows, the command menu rows in src/components/ui/index.tsx) set `dir="auto"` so a right-to-left title keeps its start in view when it is cut off.

## `src/components/layout/SelectionBar.tsx`

- SelectionBar in src/components/layout/SelectionBar.tsx adds right padding only when the Footer's floating settings button (`data-floating-settings`, shown without git) follows it, so the bar never sits under that button.
- SelectionBar's action buttons wrap below the count and onto further lines in a narrow sidebar rather than running under the floating settings button.

## `src/components/layout/Sidebar.tsx`

- The Sidebar's `BELOW_POINTER` dnd-kit modifier hangs the dragged label just below the pointer so the drop line it points at stays visible.
- The Sidebar's DndContext uses dnd-kit's `pointerWithin` collision detection so the drop target, and the drop line, follow the pointer rather than the dragged overlay's rectangle.
- The Sidebar's drag overlay label truncates to one line at the dragged row's width so it never covers a drop target.

## `src/components/layout/SidebarResizeHandle.tsx`

- SidebarResizeHandle restores the `sidebar-no-transition` class and clears the preview width on unmount, because focus mode can unmount it mid-drag and the live drag width would otherwise stick.

## `src/components/layout/WorkspacePicker.tsx`

- WorkspacePicker centers its content with auto margins instead of align-items, because auto margins still let the content scroll when a short window cuts it off.

## `src/components/mobile/MobileHome.tsx`

- MobileHome's DragOverlay sets `dropAnimation={null}` because the dropped row is already in its new place, so there is nothing to fly back to.

## `src/components/mobile/MobilePage.tsx`

- MobilePage shows sub-pages as one sideways-scrolling row of chips so the page text stays close; each chip is 32 px tall with a pseudo-element extending the tap target to 44 px.
- MobilePage's sub-page chips put the title in a `dir="auto"` span so an Arabic title does not set the direction of the editor's auto direction around it.

## `src/components/mobile/MobileSettings.tsx`

- In MobileSettings' theme picker, options use an 18 px radius inside the card's 24 px corners because they are inset 6 px; changing one requires changing the others.
- The token row in MobileSettings shows a non-breaking space until the key store answers, so the rows below do not shift.

## `src/components/mobile/PageActionsSheet.tsx`

- PageActionsSheet closes the sheet before running an action, so whatever the action opens takes the focus instead of the closing sheet returning it.

## `src/components/mobile/PageRow.tsx`

- PageRow on the phone reserves a 32 px chevron column before every tree row's icon, so leaf pages line up with pages that have sub-pages.
- PageRow's sub-page chevron is 32 px wide with a pseudo-element widening its tap target to 44 px over the row's left edge.

## `src/components/mobile/SyncStatus.tsx`

- SyncStatus's `alertClass` extends the alert text's tap target with a pseudo-element to about 44 px, the touch target size.

## `src/components/editor/RemovedSubPagesPrompt.tsx`

- The question about a removed sub-page line does not take focus, because the user may have removed it while typing. It listens on the document instead: `Tab` enters it, `Escape` closes it, and any edit or outside click closes it. It keeps `Enter` on its buttons from App, whose `focusEditor` shortcut would move focus to the editor instead of pressing the button.
- `removedSubPages` skips transactions marked `cut`, because a cut line is usually pasted somewhere else. `cutLine` in clipboard.ts sets the same mark that ProseMirror sets on its own cuts.

## `src/components/pages/DeletePagesDialog.tsx`

- DeletePagesDialog resolves a pending confirmation when a new request replaces it, so no caller awaits forever.
- DeletePagesDialog prevents the Radix AlertDialogAction's default close so the dialog stays open until the deletes finish.

## `src/components/pages/MovePageDialog.tsx`

- MovePageDialog overrides `onOpenAutoFocus` to focus its search input, because Radix AlertDialog focuses its Cancel button by default and this picker has none.
- MovePageDialog lays out as a column whose list shrinks, so the picker fits the app's 400 px minimum window height.

## `src/components/pages/PageTree.tsx`

- PageTree's FileItem scopes its dnd-kit ids by `section` (pinned or tree), because pinned rows repeat tree rows and dnd-kit ids must be unique.
- Page titles that truncate (Home rows, PageTree rows, the command menu rows in src/components/ui/index.tsx) set `dir="auto"` so a right-to-left title keeps its start in view when it is cut off.
- PageTree's `TopLevelDropZone` takes the empty space below the tree as a drop target for the top level and is at least as tall as the Footer's floating Settings button, so the last row scrolls clear of it.
- PageTree persists `expanded` and changes it only on the user's own expand, so opening a page from elsewhere leaves the tree as it was. Reveal in sidebar and Keep sidebar in sync are the exceptions, because the user asked for them; they expand through the same persisted state as a manual expand.
- PageTree scrolls the selected row into view only when its own arrow keys move the selection, or when Reveal asks it to, not when a page is opened from elsewhere.
- PageTree's reveal scrolls the sidebar's own scroller by hand rather than calling `scrollIntoView`, which can also scroll `overflow: hidden` ancestors such as the app shell.
- Keep sidebar in sync reveals without scrolling while the sidebar is hidden, and flashes a row only when the reveal expanded or scrolled something, so moving between pages already in view does not flash on every switch.

## `src/components/preview/PreviewApp.tsx`

- After `importFileToWorkspace`, PreviewApp only closes its own window, because the backend command emits `select-page` to the main window and brings it to the front.

## `src/components/settings/SettingsDialog.tsx`

- SettingsDialog and KeyboardShortcutsModal record the focused element on open and restore it on close, because Radix returns focus to a trigger and the shortcuts that open them have none.
- SettingsDialog overrides the Radix AlertDialog role to `dialog`, because Settings asks nothing, unlike an alert.
- SettingsDialog focuses the dialog itself on open rather than the search field, so the `/` and tab shortcuts work as soon as it opens.
- SettingsDialog restores focus on close only when focus is on the body, because what closed Settings, such as the command menu, may hold focus.
- SettingsDialog ignores repeated Escape keydowns, because a held Esc that closed a dialog over Settings keeps repeating and would close Settings too.
- In SettingsDialog, Escape inside a text field moves focus back to the dialog instead of closing it; the next Escape closes Settings.
- SettingsBody stores the search-result section with an incrementing id that keys the content, so picking the same section again remounts and scrolls again.
- The Settings content container is keyed by tab and jump id so its scroll position resets on a tab change and on a search jump.

## `src/components/settings/ToolsSettingsSection.tsx`

- ToolsSettingsSection renders the AI provider rows while detection runs, so the sections below do not shift when it finishes.

## `src/components/shortcuts/KeyboardShortcutsModal.tsx`

- SettingsDialog and KeyboardShortcutsModal record the focused element on open and restore it on close, because Radix returns focus to a trigger and the shortcuts that open them have none.

## `src/components/ui/AlertDialog.tsx`

- AlertDialogContent in src/components/ui/AlertDialog.tsx uses a single `minmax(0,1fr)` column, max height and overflow scrolling so a long name or error wraps or truncates instead of widening the dialog, and a short window scrolls it.

## `src/components/ui/BottomSheet.tsx`

- `closeTopSheet` closes the top bottom sheet by dispatching an Escape keydown, so it goes through Radix's own Escape handling and the sheet's dialog can refuse it.
- `BottomSheetContent` uses role `dialog` when a tap outside closes it and `alertdialog` otherwise, because a sheet that dismisses on outside tap is not an alert.

## `src/components/ui/TruncateMiddle.tsx`

- TruncateMiddle uses `whitespace-pre` rather than nowrap so a space at the cut point is kept, which nowrap would trim.

## `src/components/ui/index.tsx`

- Page titles that truncate (Home rows, PageTree rows, the command menu rows in src/components/ui/index.tsx) set `dir="auto"` so a right-to-left title keeps its start in view when it is cut off.

## `src/context/SettingsContext.tsx`

- In src/context/SettingsContext.tsx, `SettingsProvider` renders nothing until the first settings read completes, so no component shows default settings and then jumps to the stored ones.

## `src/context/TabsContext.tsx`

- In src/context/TabsContext.tsx, the editor calls `takeScrollRestore` when it shows a page; it returns the saved scroll position for that page only once, right after a tab switch, and undefined otherwise, so ordinary page opens start at the top.
- In src/context/TabsContext.tsx, `savedTabs` persists only each tab's current page and the active tab per workspace; back/forward histories and the closed-tab stack are deliberately not saved and start empty after a restart.
- In src/context/TabsContext.tsx, `TabsProvider` keeps each tab's own back/forward history and makes the active tab follow the selected page: a plain open replaces the active tab's page, and any tab change selects the active tab's page. Tabs are saved per workspace.
- In src/context/TabsContext.tsx, `TabsProvider` tracks the page the editor actually shows in `shownPageRef`, separately from the active tab, because the editor lags the active tab while the next page loads, and the scroll saved for a tab must belong to its own page.
- In src/context/TabsContext.tsx, `TabsProvider` saves the leaving tab's scroll position in a layout effect on `activeTabId`, which runs before the editor loads the entering page, so the editor still shows the tab being left and its last scroll is recorded.
- In src/context/TabsContext.tsx, `takeScrollRestore` sets the last known scroll to the restored position (or 0) itself, because the browser fires a scroll event only if the editor's scroll actually moved.

## `src/context/ThemeContext.tsx`

- In src/context/ThemeContext.tsx, `ThemeProvider` applies the theme class, fonts, widths, zoom, and colors in layout effects rather than effects, so the first paint already uses them and the window never flashes the defaults.
- In src/context/ThemeContext.tsx, `ThemeProvider` sets only the user's custom colors as `--color-*` properties on the root element and removes the rest, because App.css holds each mode's default colors and inline values would override the dark/light switch.

## `src/context/VaultContext.tsx`

- In src/context/VaultContext.tsx, a failed vault status fetch shows its toast with the fixed id `vault-status`, so repeated refetch failures show one toast instead of stacking.

## `src/lib/pageTree.ts`

- `buildPageTree` in src/lib/pageTree.ts nests pages by id and, at every level, puts pages without a rank in the sidebar order first (newest first), then ranked pages by rank. A page whose parent page is missing gets a stand-in parent node so the page stays reachable in the sidebar.

## `src/lib/shortcuts.ts`

- In src/lib/shortcuts.ts, `KeyCombo.key` is the `KeyboardEvent.key` value with letters lowercase, because `comboMatches` lowercases single-character keys before comparing; an uppercase letter in a combo would never match.

## `tests/e2e/command-menu.spec.ts`

- Settings uses Cmd+`<digit>` to switch tabs, and the command menu's sub-views use Cmd+1 to run their first visible row. When the menu is open over Settings, the menu takes the key and Settings keeps its tab, as tests/e2e/command-menu.spec.ts checks.

## `tests/e2e/mobile/worst-case-mobile.spec.ts`

- The editor's text direction defaults to auto (textDirection in src/lib/settings.ts), so the first text inside it sets the direction of chips and the phone toolbar around it. MobileToolbar wraps page titles in their own dir="auto" span so an Arabic title in a link chip does not turn an English page's toolbar right to left.

## `tests/e2e/page-tree.spec.ts`

- The delete dialog disables Delete when it could not count a page's sub-pages, because deleting without the count could remove more pages than the dialog says.

## `tests/e2e/settings-dialog.spec.ts`

- The Toaster in src/components/layout/Toaster.tsx gives each toast pointer-events-auto, because a Radix modal dialog such as Settings turns pointer events off everywhere outside it, toasts included.
