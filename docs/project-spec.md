# Aether: Product Spec

Aether is an offline-first app for markdown pages on macOS, Windows, and Linux, with an Android app that edits the same workspace through git sync. Pages are plain `.md` files in a workspace, a folder you pick. There is no account and no cloud service. Optional git sync moves pages between devices, and private pages are encrypted before they leave the device.

## Workspace

- On first launch you pick a workspace folder. Every `.md` file in it (recursively) is a page.
- A page's file name follows its title (the first heading). The sidebar, tabs, search, and the command menu show titles without markdown syntax. Renaming the title renames the file. Name clashes get a `-1`, `-2` suffix.
- New pages use the "Default Page Name" template from settings. Tags such as `{date}`, `{time}`, `{year}`, `{month}`, `{day}`, `{weekday}`, `{timestamp}` and `{counter}` are expanded. With the default name, "Untitled", the file starts empty and the title shows "Untitled" as a placeholder; any other template is written as the title.
- Images and attached files are copied into `assets/` at the root of the workspace and linked with relative paths, so the workspace works in other markdown apps.
- App folders (`.git`, `.aether`, `.obsidian`, `.trash`, `assets`) never hold pages. Common build folders (`node_modules`, `dist`, `target`, ...) are ignored by default. The list is editable under Settings, Ignored Folders.
- Edits made outside the app (another editor, an AI agent) are picked up by a file watcher.

## Home

With no page open, the editor area shows the home view: New page, Search pages (opens the command menu), and the five most recently modified pages, newest first, with how long ago each changed. A sub-page shows its parent's path. Click a page to open it; `Cmd+click` opens it in a new tab.

## Sidebar

- The sidebar has no title row. Its top row shares the title bar with the window controls and holds Search (opens the command menu) and "+" (new top-level page).
- The sidebar is a page tree under a "Pages" header. Sub-pages sit under their page, which expands and collapses. The sidebar draws only the rows near the viewport, so a workspace of 10,000 pages scrolls as fast as one of ten.
- Manual order (the default): at the top level, pages the user has not placed come first, newest created first, then the pages the user placed, in the order they were put. A new page shows at the top. Under a page, the placed sub-pages come first, then the rest, oldest created first, so a new sub-page shows at the bottom.
- The sort button on the Pages header orders the top level by Manual, Name, Created, or Last edited, with A to Z or Z to A for Name and Oldest or Newest first for dates. Sub-pages keep Manual order. With a sort other than Manual, dragging a top-level page onto another nests it but cannot reorder the top level; sub-pages still reorder.
- Clicking the Pinned or Pages header collapses or expands its list. The sort and the collapsed headers are saved per workspace on this device.
- When a page was created is kept in `.aether/created.tsv`, one `<seconds>\t<page id>` line per page, so it survives clones and syncs. Pages from before this file existed get the earlier of the file's birth time and the commit that first added it.
- Pages start collapsed. Only the user expands or collapses a page: the chevron, the row's "+" or New sub-page, dropping a page onto it (or moving one there with Move to...), and Reveal in sidebar. Opening a page from a tab, link, or search neither expands nor scrolls the tree, unless Keep sidebar in sync is on; the arrow keys in the tree scroll it to the selected row. A renamed or moved page keeps its expanded state.
- Reveal in sidebar (`Cmd+Shift+E`, the page menu, a tab's menu, or the command menu) shows the sidebar if it is hidden, expands the page's parents, scrolls its row into view, and flashes it. The parents stay expanded, as if the user had opened them.
- Keep sidebar in sync (Settings, Workspace; off by default, saved in `.aether/settings.json`) reveals every page you open. A hidden sidebar stays hidden; showing it again shows the page already revealed.
- A "Pinned" section above the tree lists pinned pages, sub-pages included, in the order they were pinned. It shows only when a page is pinned. Its sort button orders it by Date pinned, Name, Created, or Last edited, either way. Pinned pages also stay in their place in the tree.
- The "+" on a row (shown on hover) creates a sub-page of that page. `Cmd+N`, the "+" at the top of the sidebar, the New page row on the home view, and New page in the command menu create a top-level page.
- The row menu opens on right-click or from the "..." shown on hover. It has pin, new sub-page, duplicate, copy file path (the page's absolute path), select multiple, make private or public, move to, move to parent page, and delete. The page menu in the page bar and a tab's right-click menu show the same items, without select multiple and with Reveal in sidebar first.
- Drag a page onto another page to make it a sub-page. Drop it on the empty space below the tree to move it to the top level.
- Drag a page to the top or bottom edge of a tree row to put it above or below that row: a line shows where it goes. Dropping it next to a row under another parent moves it there too. The order is saved in `.aether/settings.json`, so git sync carries it to other devices; the order of private pages stays on this device, like their pins. A page cannot go among its own sub-pages.
- "Move to..." opens a searchable list of pages plus "Top level". It is in the row menu, the selection bar, and the command menu. The list leaves out the moved pages and their sub-pages.
- `Up` and `Down` outside the sidebar move through the rows the tree shows, in order.
- Moving or renaming a page rewrites the relative links and image paths that point at it. A page that cannot be written, such as a read-only file, keeps its old links, and a warning names it.

### Selection mode

- "Select multiple" in a page row's context menu turns on selection mode with that row selected. `Shift+click` on a row selects every row from the open page to that row (in the order the rows show) and also turns it on.
- In selection mode a click selects or deselects a row instead of opening it. A bar above the footer shows the count, Move to..., Delete, and Done.
- Done or `Esc` ends selection mode. So does deselecting the last row, moving, deleting, or dragging the selection.
- Dragging a selected row onto a page, onto the top-level area, or next to a row, moves the whole selection.
- Delete asks once, and the dialog counts every page that goes, sub-pages of the selected pages included.

## Sub-pages

- A page can hold sub-pages: `Page.md` plus a `Page/` folder next to it. The sidebar shows them as one node.
- Create one with the "+" on a row, "New sub-page" in the row menu, `Cmd+Shift+N`, the "New sub-page" command, the "Sub-page" slash command, or `[[` with the new page's name.
- A page's file stays where it is when the page gains or loses sub-pages. When its last sub-page is deleted or moved away, the empty `Page/` folder is removed.
- `Cmd+Z` brings back the last deleted page with everything under it: sub-pages, other files, pins, sidebar order, created dates, and private marks. It opens again if it was open. Pages deleted together come back together, and each further `Cmd+Z` brings back the delete before. In the editor, typing done after the delete is undone first. If another page took the name, the page comes back with a `-1`, `-2` suffix. This works until Aether closes or another workspace opens; after that, restore the page from the archive. Not on a phone, which has the archive only.
- A deleted page goes to the archive, with everything under it. It stays there for 7 days, or the time picked in Settings, Archive, then Aether deletes it for good: when a workspace opens, and once an hour while Aether runs. The archive is on the device that deleted the page. It is never committed, synced, exported, or searched.
- Removing a line that only links to a sub-page of the open page asks, in a popover at that place, whether to delete the sub-page too: Keep page or Delete page. Several lines removed at once are asked about together. `Tab` moves into the popover; `Esc`, a click elsewhere, or typing on keeps the page. After Delete page, one `Cmd+Z` brings back the page and its line. Nothing is asked when the line is cut, when an undo or redo removes it, when the page still links to the sub-page elsewhere, when the linked page is not a sub-page of the open page, or in the Markdown source.
- Deleting a page from anywhere else leaves the links to it in other pages. They work again once the page is restored to the same place.
- Deleting a page deletes its sub-pages. The delete dialog says how many. If the sub-pages cannot be counted, the dialog says why and Delete page stays off; Cancel closes it.
- A folder with no matching `.md` (such as `Work/` with no `Work.md`, left by a git clone or Finder) shows as a page that holds only its title. Opening it writes nothing. `Work.md` is created on the first save, or when the page is made private or moved. Its last modified time is the folder's. Deleting it deletes the folder. A folder whose name starts with a dot (`.github/`, `.vscode/`) is never a bare page, though `.Page.md` with its `.Page/` folder is a page with sub-pages.

## Tabs

Pages open in tabs shown in the editor header. A plain open replaces the active tab's page; `Cmd+T`, `Cmd+click`, `Cmd+Enter` in the command menu, and every create action open a new tab. Each tab has its own back and forward history. Tabs are saved per workspace. The full behavior is in [tabs.md](tabs.md).

## Editor

- WYSIWYG editing (TipTap) that saves as markdown. Saving is automatic.
- Every page starts with a title: an H1 as the first block, after any frontmatter. An empty title shows "Untitled" in grey and is left out of the file, so a page without a heading opens and saves unchanged. Backspace and deleting everything leave the title in place.
- Markdown source mode toggles with `Cmd+Shift+M`.
- Slash menu (`/`): text, headings 1 to 4, bullet, numbered and to-do lists, quote, code block, callout, toggle, Mermaid diagram, block and inline math, horizontal rule, file, image, table, sub-page, link to page (types `[[`). It opens at the start of a line or after a space, not inside a word, a URL, a path such as `and/or`, or code. Mid-line, a block type such as a heading changes the whole line and keeps its text, inline math and link to page go in at the cursor, and an item that needs its own block (code block, Mermaid diagram, block math, horizontal rule, file, image, table, sub-page) goes below the line. `Esc` closes the menu and leaves the typed `/`.
- Selecting text shows a toolbar: turn into another block type, bold, italic and other marks, text color, and link.
- A handle next to each block opens a menu to turn it into another type, duplicate it (`Cmd+D` in the editor), or delete it. A heading's menu also has Copy link to heading.
- Highlight and text color are stored as inline HTML (`<mark>`, `<span style="color: ...">`) so other markdown apps keep them.
- Code blocks have syntax highlighting. Mermaid blocks render as diagrams. KaTeX renders math.
- SVG code blocks show a preview with an Edit toggle.
- Links to pages: type `[[` to pick a page with autocomplete. It inserts a relative markdown link, which renames and moves keep up to date. Pages that share a title show their parent pages under it. Below the matches, New sub-page "Name" creates a page with the typed name under the open page and links it, without leaving the line; it is not offered when a page already has exactly that title. A link that shows the page's title gets the new title when the page is renamed; a link with its own words keeps them. `[[wikilinks]]` already in a page still open the page they name.
- Links to headings: a link such as `Page.md#setup` opens the page and scrolls to that heading, and `#setup` scrolls within the open page. If the heading is gone, the page opens at the top. Copy link to heading, in a heading's block menu, copies a link that becomes relative to whatever page it is pasted into, in the formatted view or the Markdown source. The part after `#` is the one GitHub gives the heading: lowercase, hyphens for spaces, no punctuation. Headings with the same text are numbered from the top: `#setup`, `#setup-1`, `#setup-2`.
- Renaming a heading updates the links to it across the workspace, once you leave the heading: the cursor moves out, the editor loses focus, or another page opens. A heading emptied and left waits for its new name. A link that shows the heading's text gets the new text; a link with its own words keeps them. A heading renamed in the Markdown source updates its links when you switch back or leave the page. Renames made outside Aether or with the CLI do not update links.
- A line holding only a link to a page shows as a page block: a page icon and the title. A click anywhere on it opens the page. The markdown stays a plain link.
- Images can be pasted, dropped in, and resized. Other files show as file cards.
- Copying from the formatted view puts the selected text on the clipboard as it reads, without markdown syntax. Copying from the Markdown source gives markdown. Pasting back into Aether keeps the formatting.
- `Cmd+X` with nothing selected cuts the line the cursor is on: a paragraph, a heading, a whole list item, or one line of a code block. In the title or a table cell it cuts the text and leaves the title or cell in place.
- When the open page changes on disk (the CLI or another app), the editor reloads it and keeps the cursor. If the editor has unsaved edits, it saves nothing and asks "This page changed elsewhere": Load the new version drops your edits, Keep my edits saves them over the change. Keys typed while it opens pick nothing.
- Find in page (`Cmd+F`) and focus mode (`Cmd+Shift+Enter`), which fades the sidebar and toolbar.
- Find steps through and highlights the first 500 matches; past that its count reads `1/500+`. Replace all replaces every match.
- The page bar sits under the tabs, as part of the page. Breadcrumbs are on its left; on its right are the save status and the page actions: Find in page, Markdown source, and "..." (the page menu). The page actions start folded behind a chevron at the right end; the chevron unfolds them, and the device remembers the choice. `Cmd+Shift+C` opens the page menu on its Copy and export items and unfolds the actions while it is open. Focus mode hides the page bar.
- Breadcrumbs show the page's path, from its top-level page to the page itself. A click opens a parent; `Cmd+click` opens it in a new tab. Hovering a crumb below the top one for a moment lists its sibling pages, with the crumb's page marked; a page with sub-pages has a > that lists them. The top crumb shows no list: a click opens its page, and on its own page a click reveals it in the sidebar. A path longer than four pages shows the first and the last two, with "…" between; hovering "…" lists the hidden parents. The preview window has no breadcrumbs.
- Page history, in the page menu, lists the older versions of the page that git holds, newest first, each with its date and the title it had if that differs. A version is a commit that changed the page's text: edits between two commits are not kept, and the text you have now is not in the list. Picking one shows it read-only, with its links and images, and its text can be copied. Restore puts it back as an ordinary edit: `Cmd+Z` brings back the text you had, until you open another page. If that text is not in a commit yet, a note says so beside Restore. The list follows the page through renames, moves, and Make private or Make public, and holds both sides of a merge. Links in an older version are adjusted to where the page is now; an image or page deleted since then stays missing. When the workspace has no git repository the item is off and says what to turn on. The preview window has no page history.
- Backlinks: "4 backlinks" near the bottom of the page menu, above the page's dates, counts the pages that link to the open page. It is hidden when none do. It opens a list of them by title, each with the line that holds its first link to this page. A click on one opens it; `Cmd+click` opens it in a new tab. Relative markdown links and `[[wikilinks]]` both count; a wikilink counts for every page with that title. Links inside code, images, and a page's links to itself do not count, nor do archived pages. The list follows edits, renames, moves, and deletes, including ones made outside Aether. It holds the first 200 pages and says how many more there are. The preview window has no backlinks.
- The page menu ("...") ends with Page history, the page's backlinks, last modified date, created date (hidden when the system does not record it, common on Linux), and word and character count. In the preview window it holds only Copy and export.
- The outline is a column of short lines at the page's right edge, one per heading, shorter for deeper levels, with the section in view darker. Hovering it spreads the lines apart and shows each heading's name beside its line, with the page faded out behind; a click scrolls to one, and opens the toggle it is in if that is closed. It follows headings as you type. The page's title and empty headings are left out. It shows once a page has two headings, and not in focus mode or the Markdown source. It is never written to the page.
- The page title starts 48px below the page bar (32px on a phone).

## Command menu and search

- `Cmd+K` opens the command menu, the one place to search and to run a command. `Cmd+Shift+F` and `Cmd+Shift+O` open the same menu.
- Typing searches page titles and page text at once, in one list of up to 50 pages: titles that hold every typed word, then pages whose text matches, then titles that are only similar ("prj rd" finds "Project roadmap"). Each row shows the page's parent and when it was edited, and a text match shows the matching line with the typed words in bold. Text search matches the typed words in order, with the last word as a prefix; when no page matches that way, it finds the typed text anywhere, also inside a word.
- A preview of the selected page shows on the right, for the row under the pointer or picked with the arrow keys. It shows the start of a long page, and is left out when the window is too narrow for it. With a command selected there is nothing to preview, so the list takes the full width.
- `Enter` opens the selected page and `Cmd+Enter` opens it in a new tab. The bottom of the menu lists these keys.
- With nothing typed, the menu lists the pages you opened last, without the open one, then every command. So `Cmd+K`, `Enter` switches back to the previous page.
- Commands: new page or sub-page, back and forward, parent page, pin, edit with AI, duplicate, move to, delete, copy and export, git commit and sync, focus mode, source mode, open the workspace folder, shortcuts, settings, theme. Commands whose name contains the typed text show under the pages, or above them when a name starts with it.
- The menu learns. Pinned pages and pages you open often and recently rank higher among title matches, and the page you picked for a query ranks first the next time you type that query or the start of it. Settings, Workspace, "Clear search history" forgets this. The history stays on this device and the CLI does not use it.
- Sub-views: Theme, Edit with AI, and Copy and export (copy as Markdown, plain text, or HTML, print as PDF, export Markdown, zip, or HTML). `Cmd+1` to `Cmd+9` run a row in a sub-view.
- Command names use sentence case, and a command's name in the menu is the same as in the shortcut lists.
- Recent pages are kept per workspace and follow moves, renames, and deletes. Back and forward move through the active tab's history for the current session.
- `Cmd+Enter` on a page opens it in a new tab.

## Copy, export, import

Per page (`Cmd+Shift+C`): copy as markdown, plain text, or HTML, print as PDF, or export markdown, a zip of the page with its sub-pages, or self-contained HTML. Settings exports the whole workspace as a zip and imports a zip back. Private pages stay out of exports unless the user opts in. See [export-import.md](export-import.md).

"Import from Notion" turns the zips of a Notion HTML export into pages with sub-pages and assets, then offers to make imported pages private. See [notion-import.md](notion-import.md).

## Git sync

Optional, under Settings, Version Control. The footer shows the branch, uncommitted changes, and a sync button. Commit stages everything; sync pulls with a merge, then pushes. Quick commit is refused while a sync is stopped on conflicts: finish it in the merge editor, or cancel it. Conflicts open a merge editor that handles public and private pages. See [git-sync.md](git-sync.md).

## Private pages

Right-click a page and choose "Make private". The page stays readable on disk, but git only ever sees an encrypted copy, so it can sync through a shared remote. Other devices need the key to read it. See [private-pages.md](private-pages.md).

## AI editing

Edit the current page with a local CLI: Claude Code, OpenAI Codex, OpenCode, or Ollama (fully offline). Open it from the command menu ("Edit with AI"). Aether runs the tool on the page file and reloads the page. Every AI provider (Claude, Codex, OpenCode, Ollama) edits only a .md or .markdown file inside the open workspace; any other path fails with "File must be within workspace" or "AI editing is only supported for markdown files". Private pages are left out: the menu hides "Edit with AI" on them, and the backend refuses them. Claude, Codex, and OpenCode can still read other files in the workspace, private pages included, while they edit a public page (see [private-pages.md](private-pages.md)).

## Preview mode and CLI

- Opening a `.md` file from outside the workspace (drag-and-drop or "Open With") shows it in a standalone preview window, whose Add to workspace button copies it into the workspace as a top-level page. When the window regains focus it re-reads the file: a change made elsewhere reloads it, or asks which version to keep when there are unsaved edits, and a file that can no longer be read (deleted, moved, or unreadable) shows the error once, keeping the last content on screen.
- Settings, Integrations, Install CLI tool puts an `aether` command on PATH, and Install agent skill teaches AI agents to use it. The CLI reads and edits pages with the app closed, cannot see private pages, and hands commit and sync to the app. See [cli.md](cli.md).

## Settings

Settings (`Cmd+,`) opens as a dialog over the page. `Esc`, a click outside it, its close button, or `Cmd+,` again closes it; `Esc` in a field first leaves the field. The command menu opens over Settings, and `Esc` returns to it; opening a page or Edit with AI from the menu closes Settings.

Tabs: Workspace (`Cmd+1`), Integrations (`Cmd+2`), Appearance (`Cmd+3`), Shortcuts (`Cmd+4`), Archive (`Cmd+5`), About (`Cmd+6`).

The search field above the tabs (`/` focuses it) finds a section by its name, its tab, or the settings in it, such as "git" for Version Control or "line height" for Typography. `Enter` or a click opens the section's tab scrolled to it; `Esc` clears the search.

- Workspace: workspace location, keep sidebar in sync, search history, export and import, version control, private pages, default page name, ignored folders.
- Integrations: AI providers, the CLI tool, and the agent skill.
- Appearance: light, dark, or system theme with custom colors, typography (font, size, bold weight, line height), page width, and text direction (including right to left). Reset appearance shows whenever any appearance setting (fonts, layout, zoom, sidebar width, colors) differs from its default, and unsets them all.
- Archive: the deleted pages, newest first, with where each was, its number of sub-pages, and when it will be deleted for good. Restore puts a page back under its parent, or under the nearest parent that still exists, with a `-1`, `-2` suffix if the name is taken. Delete forever and Empty archive ask first. "Keep deleted pages for" sets the time: 1, 7, 14, 30, or 90 days. It is saved in the workspace, so it syncs; a shorter time takes effect at the next cleaning.
- About: Check for updates. Aether also checks on its own at launch, every hour, and when its window comes back to the front. A new version shows a toast. One you close stays closed until you check here, or until a newer version comes out. Update now installs it and restarts Aether, after saving pending edits. If a page is asking which version to keep, the restart waits for that choice.

## Window

The main window reopens at the size and position it closed at, maximized if it was (double-click the title bar). Native fullscreen is not restored. Preview windows open at the default size.

## Android

The Android app holds one workspace, a clone of a git repository, and keeps it in step with the desktop app through git sync. It uses the phone layout below. A desktop window 640 px wide or less uses the same layout too, without the parts marked Android only, and picks a folder instead of cloning. Building and debugging the app: [android.md](android.md).

### Clone (Android only)

- With no workspace, the app shows "Clone your workspace": repository URL, access token, and the commit author's name and email, all required. Clone stays at the bottom of the screen, above the keyboard.
- The URL must start with `https://`. Otherwise: "Enter the repository's HTTPS address, like https://github.com/you/notes.git." The token is a fine-grained personal access token with Contents read and write access to that repository.
- The clone goes into the app's private storage, which other apps cannot read, and opens as the workspace. A failed clone shows why ("Authentication failed. Check your access token.", "Remote repository not found. Check the URL.", "Could not connect to remote. Check your internet connection.") and keeps the form filled in.

### Home

- The header shows "Aether" with the sync state under it, then Sync now and Settings.
- Pinned (in pin order, a sub-page with its parent pages) and Pages (top-level pages in sidebar order, or "No pages yet. Select + to create one."). Each header collapses its list and has the same sort button as the desktop sidebar. Each row shows a page icon and the title. A page with sub-pages has a chevron before its icon, which shows them indented under it, in sidebar order, without opening the page. To reorder, hold a row in Pages until it lifts, then drag it: a line shows where it goes, above or below the row under the finger. Dropping it next to a sub-page of another page moves it there. A quick swipe still scrolls and a tap still opens. Pinned rows do not drag, top-level rows drag only in Manual order, and a drop never makes a sub-page: Move does that. Pages start collapsed, and the phone remembers which ones you opened.
- A bar at the bottom holds Search pages and a round "+", and rides above the keyboard. Search pages lists fuzzy title matches first, ranked like the command menu, then pages whose text matches, with the matching line under each result, or `No pages match "<query>".` The "+" creates a top-level page and opens it.

### Pages

- A page opens full screen. Its app bar has Back and a three-dots button, plus "Sync failed" or "Resolve conflicts" when sync needs you. The page's title shows in the app bar once its heading scrolls out of view.
- Sub-pages show as a row of chips above the title, newest first, which scrolls sideways and scrolls away with the page. Tapping one opens it. Opening a page slides it in from the right; going back slides in from the left.
- Back, on screen or Android's system Back, goes up one level: from a page to its parent page, from a top-level page or Settings to home, whichever way the page was opened. Android's Back first closes an open sheet or hides the merge editor. At home it leaves the app.
- Dialogs open as bottom sheets above the keyboard.

### Page actions

The three-dots button opens a sheet titled with the page's name, in three groups: Pin or Unpin, View breadcrumbs (on a sub-page), Outline (on a page with two headings or more, not in markdown view), Page history, the page's backlinks ("4 backlinks", when a page links here), Find in page (not in markdown view), View Markdown source or View formatted; New sub-page, Make private or Make public, Move to...; and Delete. View breadcrumbs opens a sheet titled Breadcrumb that lists the page's path in one card, a row per page: the top-level page first, then each page below it after a ↳ arrow, ending with the open page. Tap a parent to open it. Outline opens a sheet with the page's headings, the main ones bold and the deeper ones smaller and grey under them, scrolled to the section in view, which is highlighted; tap one to scroll to it. Page history opens full screen: the list of older versions, then the one you tap, with Restore under it; Back goes from the version to the list, then to the page. The backlinks item opens a sheet with the pages that link here and their lines; tap one to open it. They run the same code as the desktop's row menu and editor header. Under a private page, Make public is off and says which page made it private.

### Editor on a phone

- The editor has no block handle, selection toolbar, export menu, info panel, or tabs. Saving is automatic, as on desktop, with no saved indicator. When the page changes on disk while it has unsaved edits, the same question opens as a bottom sheet.
- While the editor has focus, a toolbar sits on top of the keyboard. Left to right, scrolling sideways:
  - "+" (Insert block) hides the keyboard for a list of the slash menu's blocks. The block replaces an empty line, or goes below the current one.
  - "Aa" (Text style): the marks of the desktop selection toolbar, and Link.
  - Turn into: converts the current block.
  - Add image: pick an image file, which is added as a pasted image is.
  - Undo and Redo.
  - "@" (Link to page): search page titles and insert a relative link to the page, the link desktop writes. Pages that share a title show their parent pages beside it. As with `[[`, a name no page has offers New sub-page "Name".
  - Indent and Outdent, for list and task items.
  - Delete block.
  - Close keyboard, pinned at the right end.
- The slash menu (`/`) works as on desktop, without File and Image: Add image covers images.

### Sync on a phone

- Home's header shows the sync state under the title, with a Sync now button: "Syncing...", "Sync failed" (tap it for the reason and Try again), "Changes waiting", "Synced <time>", or "Not synced yet". With conflicts, "Resolve conflicts" shows in their place. A page's app bar shows only "Sync failed" and "Resolve conflicts". Nothing shows while the workspace has no remote.
- A sync commits every change as "Sync from Aether", then pulls and pushes. One runs at a time; a sync asked for during one runs once after it.
- Android only: a sync runs when the app opens, when it comes back to the foreground, 5 seconds after edits stop (not after a failed sync: tap Try again, or leave and come back), and when the app goes to the background with changes waiting. Nothing syncs while the app is closed.
- Conflicts do not interrupt. "Resolve conflicts" opens the merge editor full screen, one page and one conflict at a time, with Cancel sync and Finish sync at the bottom. Back hides it and keeps the picks. No sync runs until the merge is finished or canceled. See [git-sync.md](git-sync.md).

### Settings on a phone

Settings are grouped rows, each opening a sheet.

- Appearance: Theme picks System, Light, or Dark in place. It is the desktop's Theme setting, saved in the workspace, so it syncs both ways; System follows each device's own dark mode. Dark is the desktop's dark theme, custom colors included.
- Sync (Android only): Access token says whether one is saved, and its sheet saves a new token or removes the saved one after a confirmation. Commit author sets the name and email on this phone's commits.
- Private pages: Generate key, Show key, or Enter key, whichever applies. To make a page private, use the page's three-dots sheet.
- Archive: the deleted pages. Tap one to Restore it or Delete it forever. The number of days is set on desktop.
- About (Android only): Check for updates shows the installed version. Tapping it checks GitHub's latest release and says "Aether is up to date", or shows the update toast.
- Workspace (Android only): Remove workspace deletes the clone, its archive, and the saved token from the phone, after a confirmation, and goes back to the clone screen. The private pages key stays. It is refused while the remote lacks something, uncommitted or unpushed changes included: "This workspace has changes your repository does not have yet. Sync, then remove it."

### Updates on a phone

Android only. 3 seconds after the app opens, it checks GitHub's latest release. If it is newer than the installed version, a toast shows "Aether <version> is available" with Download, which opens the release's APK in the browser. Opening the downloaded file installs it over the app, keeping the workspace, since every release APK is signed with the same key. Offline or failed checks at launch show nothing.

### Not on Android

The `aether` CLI and the agent request mailbox, the agent skill, Notion import, copy and export, AI editing, tabs, the command menu, preview windows, installing an update inside the app (the update toast downloads the APK in the browser; Android installs it), more than one workspace, picking a folder, and the desktop settings (appearance other than Theme, version control, default page name, ignored folders).

## Keyboard shortcuts

`Cmd` is `Ctrl` on Windows and Linux.

| Shortcut                                    | Action                                                          |
| ------------------------------------------- | --------------------------------------------------------------- |
| `Cmd+K`                                     | Search and command menu                                         |
| `Cmd+1` to `Cmd+9`                          | Run a row in a menu sub-view (while the menu is open)           |
| `Cmd+Shift+F` / `Cmd+Shift+O`               | The same menu                                                   |
| `Cmd+[` / `Cmd+]`                           | Back / Forward in the active tab                                |
| `Cmd+T`                                     | Open a page in a new tab                                        |
| `Cmd+Shift+T`                               | Reopen closed tab                                               |
| `Cmd+1` to `Cmd+8`, `Cmd+9`                 | Go to tab 1 to 8, go to the last tab                            |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`               | Next / previous tab                                             |
| `Cmd+Alt+Up`                                | Go to parent page                                               |
| `Cmd+\`                                     | Toggle sidebar                                                  |
| `Cmd+Shift+E`                               | Reveal in sidebar                                               |
| `Cmd+,`                                     | Settings                                                        |
| `Cmd+/`                                     | Keyboard shortcuts                                              |
| `Cmd+W`                                     | Close tab (with no tab open, close the window)                  |
| `Cmd+=` / `Cmd+-` / `Cmd+0`                 | Zoom in / out / reset                                           |
| `Cmd+1` to `Cmd+6` in Settings              | Go to a Settings tab                                            |
| `/` in Settings                             | Search Settings                                                 |
| `Cmd+N`                                     | New top-level page                                              |
| `Cmd+Shift+N`                               | New sub-page                                                    |
| `Cmd+D`                                     | Duplicate page (duplicates the block when the editor has focus) |
| `Cmd+R`                                     | Reload page                                                     |
| `Delete` or `Cmd+Backspace`                 | Delete page                                                     |
| `Cmd+Z`                                     | Bring back the last deleted page                                |
| `Up` / `Down`                               | Move through pages in sidebar order                             |
| `Enter` / `Esc`                             | Focus editor / back to page list                                |
| `Esc` in the page list                      | Leave the page list                                             |
| `Cmd+B` / `Cmd+I`                           | Bold / Italic                                                   |
| `Cmd+Shift+L`                               | Add or edit link                                                |
| `Cmd+F`                                     | Find in page                                                    |
| `Cmd+Alt+F` (`Ctrl+H` on Windows and Linux) | Find and replace                                                |
| `Cmd+Shift+C`                               | Copy and export                                                 |
| `Cmd+Shift+P`                               | Print as PDF                                                    |
| `Cmd+Shift+M`                               | Toggle Markdown source                                          |
| `Cmd+Shift+Enter`                           | Focus mode                                                      |
| `/`                                         | Slash commands                                                  |

Settings, Shortcuts lists every shortcut, and the shortcuts modal (Cmd+/) also lists the markdown syntax (source: `src/lib/shortcuts.ts`). The shortcuts list (`Cmd+/`) closes on `Esc` or a click outside it and puts focus back where it was.
