# Tabs

Aether opens pages in tabs, like a browser. Each tab shows one page and keeps its own back and forward history. The tab strip sits in the editor header. The sidebar toggle is pinned beside the window controls, so with the sidebar hidden the strip starts after it.

## Behavior

### What opens where

- A plain open replaces the page in the active tab. This covers a sidebar click, a link or wikilink click, a command menu pick, and the arrow keys in the page list.
- A page has at most one tab. Opening a page that already has a tab switches to that tab.
- These open the page in a new tab, placed right after the active tab:
  - `Cmd+T`, or the + after the last tab, then pick a page.
  - `Cmd+Enter` on a page in the command menu.
  - `Cmd+click` on a sidebar page row, a link to a page or sub-page in the editor, or a wikilink.
  - Every create action: `Cmd+N`, `Cmd+Shift+N`, the sidebar + button, New Page in the command menu, a row's + or New sub-page, Duplicate (`Cmd+D` or the menu item), and the Sub-page slash command. The slash command inserts the link first, then opens the sub-page.
- With no tabs open (first launch, or a workspace with no pages), the first page you open creates a tab.

### `Cmd+T`

`Cmd+T` opens the command menu in "new tab" mode, which lists pages and no commands. The placeholder reads "Open a page in a new tab...".

- With an empty query, the list shows the 9 most recent pages, without the open one. Typing searches titles and page text as `Cmd+K` does.
- `Enter`, a click, or `Cmd+1` to `Cmd+9` opens the page in a new tab, or switches to its tab if it has one.
- `Esc` closes the menu and opens nothing.

### Back and forward

- `Cmd+[` and `Cmd+]` move through the active tab's own history. A new tab starts with an empty history.
- Back and forward skip pages that were deleted, and pages that are open in another tab.
- History lasts for the session. It is not restored after a restart or by `Cmd+Shift+T`.
- The recent pages in the command menu stay one list for the whole workspace, across tabs.

### Closing and reopening

- The x on a tab closes it. The x shows only while the tab is hovered.
- Closing the active tab switches to the tab on its right, or to the one on its left if it was last.
- Closing the last tab shows the home view. `Cmd+Shift+T` brings the tab back.
- `Cmd+W` closes the active tab. With no tab open, `Cmd+W` closes the window. In Settings and in the preview window, `Cmd+W` closes the window.
- `Cmd+Shift+T` reopens the most recently closed tab at its old position. It skips tabs whose page was deleted or is open again. The closed list lasts for the session.

### Pages that change

- Deleting a page closes its tab and the tabs of its sub-pages. Deletes from outside the app, picked up by the file watcher, close the tabs of other pages. The open page keeps its tab.
- `Cmd+Z` brings a deleted page back, and opens it in a new tab if it was the open page.
- Renaming or moving a page keeps its tab. The tab, its history, and the closed-tab list follow the new path. Sub-pages of a renamed or moved page follow too.

### Scroll position

Switching tabs restores the scroll position the tab had when you left it. Cursor position and undo history are not kept per tab.

### The tab strip

- Tabs are cells split by thin lines. Inactive tabs sit on the strip's muted background; the active tab takes the page's background, so it joins the page below it.
- Each tab shows the page title. Hover a tab for the full title.
- Right-click a tab for Close tab, Close other tabs, and Close tabs to the right, then the page menu for that tab's page (Reveal in sidebar, Pin, New sub-page, Duplicate, and the rest). The items act on the right-clicked tab's page even when another tab is active.
- Tabs share the space evenly and shrink to a minimum of 100px. Past that, the strip scrolls sideways and keeps the active tab in view.
- Drag a tab to reorder it.
- The + after the last tab opens the `Cmd+T` menu.
- Empty space in the strip still drags the window.
- Hiding the sidebar (`Cmd+\`) gives the strip more room.
- Focus mode hides the strip with the rest of the header, and the page bar under it. Tab shortcuts still work.
- Settings and the preview window have no tabs.

### Saved tabs

Open tabs, their order, and the active tab are saved per workspace and restored on launch. Tabs whose page no longer exists are dropped on launch. Scroll positions and history are not saved.

## Shortcuts

`Cmd` is `Ctrl` on Windows and Linux.

| Shortcut                      | Action                                             |
| ----------------------------- | -------------------------------------------------- |
| `Cmd+T`                       | Open a page in a new tab                           |
| `Cmd+Enter` (in command menu) | Open the selected page in a new tab                |
| `Cmd+click`                   | Open a sidebar row, link, or wikilink in a new tab |
| `Cmd+W`                       | Close tab (with no tab open, close the window)     |
| `Cmd+Shift+T`                 | Reopen closed tab                                  |
| `Cmd+1` to `Cmd+8`            | Go to tab 1 to 8                                   |
| `Cmd+9`                       | Go to the last tab                                 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab, wrapping around               |
| `Cmd+[` / `Cmd+]`             | Back / forward in the active tab                   |

While the command menu is open, `Cmd+1` to `Cmd+9` run its rows in "new tab" mode and in sub-views, and `Cmd+T`, `Cmd+Shift+T`, `Ctrl+Tab`, and `Ctrl+Shift+Tab` are off. In Settings, `Cmd+1` to `Cmd+6` switch settings sections.

## Implementation

| File                                                | Role                                                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| `src/context/TabsContext.tsx`                       | Tab state, history, persistence, and the actions (`useTabs`).              |
| `src/components/editor/TabStrip.tsx`                | The strip in the editor header, with drag reorder (`@dnd-kit/sortable`).   |
| `src/lib/pageEvents.ts`                             | Typed events PagesContext emits when pages are created, moved, or deleted. |
| `src/context/usePageNavigation.ts`                  | Recent pages, and the active tab's back and forward for the command menu.  |
| `src/App.tsx`                                       | Tab shortcuts and `Cmd+T`.                                                 |
| `src/components/command-palette/CommandPalette.tsx` | New tab mode (`newTab` prop) and `Cmd+Enter`.                              |
| `src/components/editor/Editor.tsx`                  | Cmd+click on links, Sub-page in a new tab, scroll restore.                 |
| `tests/e2e/tabs.spec.ts`                            | E2E tests for everything above.                                            |

### State

`TabsProvider` sits inside `PagesProvider` and wraps `AppContent`. It holds:

- `tabs`: each tab is `{ id, history: { ids, index } }`. The tab's page is `history.ids[history.index]`.
- `activeTabId`.
- `closed`: closed tabs as `{ pageId, index }`, newest last.

`PagesContext` still holds one open page (`selectedPageId`, `currentPage`). Only the active tab's page is loaded and only one editor is mounted. Tabs and the selection stay in step both ways:

- **Selection to tabs.** When `selectedPageId` changes, the provider places that page: it switches to the page's tab if one exists, else it opens a new tab (for a just-created page) or pushes the page onto the active tab's history. So every existing caller of `selectPage` (sidebar, links, command menu, backend `select-page` events) works with tabs unchanged.
- **Tabs to selection.** When the active tab's page differs from `selectedPageId`, an effect calls `selectPage` with it. Tab switches, closes, reopens, back, and forward only change tab state and rely on this effect.

### Page events

`PagesContext` emits events through `src/lib/pageEvents.ts` before it changes the selection, so the tabs see them first:

- `created`: a page from `createPage`, `createSubPage`, or `duplicatePage`. The next selection of that id opens a new tab.
- `moved`: a rename (`savePage` when the title changed) or `movePage`. It carries a function from old id to new id, applied to every tab's history and to the closed list.
- `deleted`: `deletePage` (the page and its sub-pages). It carries a predicate, and matching tabs close.

Pages deleted outside the app are caught when the page list refreshes: tabs whose page is missing close, except the tab of the selected page. A just-renamed or just-created page can be briefly missing from the list, so the selected page's tab is never closed this way.

### Storage

Tabs are saved in `localStorage` under `aether:tabs:<workspace path>` as `{ tabs: [{ id, pageId }], activeTabId }`, next to `aether:recentPages:<workspace>`. They are never saved to `.aether/settings.json`, because that file is committed through git.

### Scroll restore

The editor reports its scroll position to the provider (`reportScroll`) as the page scrolls. Before a tab switch, the provider saves the last reported position for the tab being left. When the editor loads the new tab's page, it calls `takeScrollRestore(pageId)` and scrolls there instead of to the top.
