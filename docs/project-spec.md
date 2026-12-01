# Aether: Product Spec

Aether is an offline-first app for markdown pages on macOS, Windows, and Linux. Pages are plain `.md` files in a workspace, a folder you pick. There is no account and no cloud service. Optional git sync moves pages between devices, and private pages are encrypted before they leave the device.

## Workspace

- On first launch you pick a workspace folder. Every `.md` file in it (recursively) is a page.
- A page's file name follows its title (the first heading). The sidebar, tabs, search, and the command menu show titles without markdown syntax. Renaming the title renames the file. Name clashes get a `-1`, `-2` suffix.
- New pages use the "Default Page Name" template from settings. Tags such as `{date}`, `{time}`, `{year}`, `{month}`, `{day}`, `{weekday}`, `{timestamp}` and `{counter}` are expanded. With the default name, "Untitled", the file starts empty and the title shows "Untitled" as a placeholder; any other template is written as the title.
- Images and attached files are copied into `assets/` at the root of the workspace and linked with relative paths, so the workspace works in other markdown apps.
- App folders (`.git`, `.aether`, `.obsidian`, `.trash`, `assets`) never hold pages. Common build folders (`node_modules`, `dist`, `target`, ...) are ignored by default. The list is editable under Settings, Ignored Folders.
- Edits made outside the app (another editor, an AI agent) are picked up by a file watcher.

## Home

With no page open, the editor area shows the home view: New page, Search pages, and the five most recently modified pages, newest first, with how long ago each changed. A sub-page shows its parent's path. Click a page to open it; `Cmd+click` opens it in a new tab.

## Sidebar

- The sidebar has no title row. Its top row shares the title bar with the window controls and holds Search (opens Search pages) and "+" (new top-level page).
- The sidebar is a page tree. Sub-pages sit under their page, which expands and collapses. Pages are ordered by last modified, newest first, at every level.
- A "Pinned" section above the tree lists pinned pages, sub-pages included, in the order they were pinned. Pinned pages also stay in their place in the tree.
- The "+" on a row (shown on hover) creates a sub-page of that page. `Cmd+N`, the "+" at the top of the sidebar, the New page row on the home view, and New page in the command menu create a top-level page.
- The row menu opens on right-click or from the "..." shown on hover. It has new sub-page, pin, duplicate, copy file path (the page's absolute path, as in the info panel), select multiple, make private or public, move to, move to parent page, and delete.
- Drag a page onto another page to make it a sub-page. Drop it on the empty space below the tree to move it to the top level.
- "Move to..." opens a searchable list of pages plus "Top level". It is in the row menu, the selection bar, and the command menu. The list leaves out the moved pages and their sub-pages.
- `Up` and `Down` outside the sidebar move through the rows the tree shows, in order.
- Moving or renaming a page rewrites the relative links and image paths that point at it.

### Selection mode

- "Select multiple" in a page row's context menu turns on selection mode with that row selected. `Shift+click` on a row selects every row from the open page to that row (in the order the rows show) and also turns it on.
- In selection mode a click selects or deselects a row instead of opening it. A bar above the footer shows the count, Move to..., Delete, and Done.
- Done or `Esc` ends selection mode. So does deselecting the last row, moving, deleting, or dragging the selection.
- Dragging a selected row onto a page, or onto the top-level area, moves the whole selection.
- Delete asks once, and the dialog counts every page that goes, sub-pages of the selected pages included.

## Sub-pages

- A page can hold sub-pages: `Page.md` plus a `Page/` folder next to it. The sidebar shows them as one node.
- Create one with the "+" on a row, "New sub-page" in the row menu, `Cmd+Shift+N`, the "New sub-page" command, or the "Sub-page" slash command.
- A page's file stays where it is when the page gains or loses sub-pages. When its last sub-page is deleted or moved away, the empty `Page/` folder is removed.
- Deleting a page deletes its sub-pages. The delete dialog says how many. If the sub-pages cannot be counted, the dialog says why and Delete stays off; Cancel closes it.
- A folder with no matching `.md` (such as `Work/` with no `Work.md`, left by a git clone or Finder) shows as a page that holds only its title. Opening it writes nothing. `Work.md` is created on the first save, or when the page is made private or moved. Its last modified time is the folder's. Deleting it deletes the folder. A folder whose name starts with a dot (`.github/`, `.vscode/`) is never a bare page, though `.Page.md` with its `.Page/` folder is a page with sub-pages.

## Tabs

Pages open in tabs shown in the editor header. A plain open replaces the active tab's page; `Cmd+T`, `Cmd+click`, `Cmd+Enter` in the command menu, and every create action open a new tab. Each tab has its own back and forward history. Tabs are saved per workspace. The full behavior is in [tabs.md](tabs.md).

## Editor

- WYSIWYG editing (TipTap) that saves as markdown. Saving is automatic.
- Every page starts with a title: an H1 as the first block, after any frontmatter. An empty title shows "Untitled" in grey and is left out of the file, so a page without a heading opens and saves unchanged. Backspace and deleting everything leave the title in place.
- Markdown source mode toggles with `Cmd+Shift+M`.
- Slash menu (`/`): text, headings 1 to 4, bullet, numbered and task lists, blockquote, code block, callout, toggle, Mermaid diagram, block and inline math, horizontal rule, file, image, table, sub-page, wikilink.
- Selecting text shows a toolbar: turn into another block type, bold, italic and other marks, text color, and link.
- A handle next to each block opens a menu to turn it into another type, duplicate it (`Cmd+D` in the editor), or delete it.
- Highlight and text color are stored as inline HTML (`<mark>`, `<span style="color: ...">`) so other markdown apps keep them.
- Code blocks have syntax highlighting. Mermaid blocks render as diagrams. KaTeX renders math.
- SVG code blocks show a preview with an Edit toggle.
- Wikilinks: type `[[` to link to another page with autocomplete.
- Images can be pasted, dropped in, and resized. Other files show as file cards.
- When the open page changes on disk (the CLI or another app), the editor reloads it and keeps the cursor. If the editor has unsaved edits, it shows Refresh and Overwrite instead, and saves nothing until you pick one or open another page.
- Find in page (`Cmd+F`) and focus mode (`Cmd+Shift+Enter`), which fades the sidebar and toolbar.
- The editor header's page actions (Pin, Find in page, Markdown source, Info, and Copy and export) start folded behind a chevron at its right end; the save status stays visible. The chevron unfolds them, and the device remembers the choice. `Cmd+Shift+C` unfolds them while its menu is open.
- The Info button next to Export in the editor header shows the page's last modified date, created date (hidden when the system does not record it, common on Linux), word and character count, and path relative to the workspace. Click the path to copy the absolute path (for a page without its own file, its folder's path). Not shown in the preview window.

## Command menu and search

- `Cmd+K` opens the command menu: new page or sub-page, back and forward, parent page, pin, edit with AI, duplicate, move to, delete, copy and export, git commit and sync, focus mode, source mode, open the workspace folder, shortcuts, settings, theme.
- Typing in the menu also lists up to 10 pages whose title matches, pinned pages first, then newest first.
- Sub-views: Search pages, Recent pages, Theme, Edit with AI, and Copy and export (copy as Markdown, plain text, or HTML, print as PDF, export Markdown, zip, or HTML). `Cmd+1` to `Cmd+9` run a row in a sub-view.
- Command names use sentence case, and a command's name in the menu is the same as in the shortcut lists.
- Search matches the typed words in order, with the last word as a prefix. Title hits rank first. Results show the matching line with the match highlighted.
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

- Opening a `.md` file from outside the workspace (drag-and-drop or "Open With") shows it in a standalone preview window, whose Add to workspace button copies it into the workspace as a top-level page.
- Settings, Integrations, Install CLI Tool puts an `aether` command on PATH, and Install Agent Skill teaches AI agents to use it. The CLI reads and edits pages with the app closed, cannot see private pages, and hands commit and sync to the app. See [cli.md](cli.md).

## Settings

Tabs: Workspace (`Cmd+1`), Integrations (`Cmd+2`), Appearance (`Cmd+3`), Shortcuts (`Cmd+4`), About (`Cmd+5`).

- Workspace: workspace location, export and import, version control, private pages, default page name, ignored folders.
- Integrations: AI providers, the CLI tool, and the agent skill.
- Appearance: light, dark, or system theme with custom colors, typography (font, size, bold weight, line height), page width, and text direction (including RTL). Reset to defaults shows whenever any appearance setting (fonts, layout, zoom, sidebar width, colors) differs from its default, and unsets them all.

## Keyboard shortcuts

`Cmd` is `Ctrl` on Windows and Linux.

| Shortcut                                    | Action                                                          |
| ------------------------------------------- | --------------------------------------------------------------- |
| `Cmd+K`                                     | Command menu                                                    |
| `Cmd+1` to `Cmd+9`                          | Run a row in a menu sub-view (while the menu is open)           |
| `Cmd+Shift+F`                               | Search pages                                                    |
| `Cmd+Shift+O`                               | Recent pages                                                    |
| `Cmd+[` / `Cmd+]`                           | Back / Forward in the active tab                                |
| `Cmd+T`                                     | Open a page in a new tab                                        |
| `Cmd+Shift+T`                               | Reopen closed tab                                               |
| `Cmd+1` to `Cmd+8`, `Cmd+9`                 | Go to tab 1 to 8, go to the last tab                            |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`               | Next / previous tab                                             |
| `Cmd+Alt+Up`                                | Go to parent page                                               |
| `Cmd+\`                                     | Toggle sidebar                                                  |
| `Cmd+,`                                     | Settings                                                        |
| `Cmd+/`                                     | Keyboard shortcuts                                              |
| `Cmd+W`                                     | Close tab (the last tab closes the window)                      |
| `Cmd+=` / `Cmd+-` / `Cmd+0`                 | Zoom in / out / reset                                           |
| `Cmd+1` to `Cmd+5` in Settings              | Go to a Settings tab                                            |
| `Cmd+N`                                     | New top-level page                                              |
| `Cmd+Shift+N`                               | New sub-page                                                    |
| `Cmd+D`                                     | Duplicate page (duplicates the block when the editor has focus) |
| `Cmd+R`                                     | Reload page                                                     |
| `Delete` or `Cmd+Backspace`                 | Delete page                                                     |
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
