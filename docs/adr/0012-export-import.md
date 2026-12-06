# Export and import

Decisions about copying and exporting pages (markdown, HTML, zip, print to PDF) and importing zips and Notion exports.

Each entry was a comment in the code. It names the file and the function, component, or test it applies to.

## `src-tauri/src/commands/notion.rs`

- Notion import (commands/notion.rs) is desktop only, because a Notion export arrives as zip files the user picks on disk.
- commands/notion.rs import_notion treats several zips as the parts of a single Notion HTML export and puts top-level pages at the workspace root, emitting notion-import-progress after each page.

## `src-tauri/src/commands/transfer.rs`

- commands/transfer.rs export_page_zip takes the page's current markdown from the editor, so an export includes unsaved edits rather than the file on disk.

## `src-tauri/src/export.rs`

- export.rs add_pages_under skips entries whose names are not UTF-8, because such files cannot be pages and nothing can link to them.
- export.rs add_pages_under copies a page whose bytes are not UTF-8 unchanged instead of rewriting its links, since Aether does not edit such files.
- export.rs export_page writes the page as `<name>`.md at the zip root, its sub-pages under `<name>`/, and the assets they link to beside them, rewriting relative links for the new location; ignored folders and, unless opted in, private pages are left out.
- export.rs export_workspace zips the workspace byte for byte, pages, folders, and all of assets/, without rewriting links; app folders, ignored folders, non-page files, and (unless include_private) private pages and assets are left out.
- export.rs import skips entries in app folders (.git, .aether) and files identical to existing ones, and writes nothing at all when any entry's path is unsafe or a different file already exists at its path.

## `src-tauri/src/notion_import.rs`

- `notion_import` turns Notion's HTML export (one or more zips) into pages: each page becomes a sub-page node (`Page.md` plus `Page/`), files go to `assets/`, and links between pages become relative links. It writes markdown in exactly the forms the editor's serializer writes, so opening and saving an imported page changes nothing, and anything without a mapping is kept as plain text and listed in the summary.
- Notion names exported files `<Title> <32-hex id>.<ext>`. `notion_import::strip_id` removes the trailing id so page titles and sub-page folder names use the plain title.
- `notion_import::Export` opens zips found at an archive's root as part of the same export, because that is how Notion wraps a multi-part export. Every file across all zips is indexed by its path, and the first occurrence of a path wins.
- In `notion_import::scan`, inline database nodes are appended after all page nodes, so a database's node index is `export.pages.len()` plus its position among databases. The Notion id map records that index before the databases are appended.
- `notion_import::scan` counts a database row as held by a page only when the row's path lives under that page's own sub-page folder. This matches where Notion stores rows and also rules out parent cycles between pages.
- `notion_import::assign_parents` gives each imported page a parent: the database that lists it as a row, or else the page whose sub-page folder holds it. When several pages share that folder name, the one that shows it as a sub-page block wins, else the first.
- `notion_import::code_language` maps Notion's `tsx` code block language to `typescript`, because Notion offers TypeScript but labels those blocks `tsx` in its HTML export.
- `Importer::blocks` in notion_import.rs gathers inline content between block elements into a paragraph, and merges consecutive same-kind lists into one, because Notion exports each list item as its own one-item list.
- `Importer::block` in notion_import.rs writes a Notion link preview or embed as its bare URL in a paragraph, because Notion exports those figures as just the URL and the editor reads a bare URL as a link and saves it unchanged.
- The importer maps a Notion text color class (`highlight-red`) to the hex of the entry in src-tauri/src/text_colors.json whose label is that name, ignoring case. The editor's color menu reads the same file, so the color menu labels must stay Notion's color names.
- `Importer::database` in notion_import.rs turns an inline Notion database into its own index page (title plus a table of rows linking to row pages) placed beside the rows' folder, and leaves a link to it in the parent page. A full-page database is rendered as the page's own table instead.

## `src/components/editor/Editor.tsx`

- In src/components/editor/Editor.tsx, runExport derives the export file name from the file name without extension in preview mode, because a previewed file's id is its file path rather than a workspace page id.

## `src/components/editor/pageExport.ts`

- src/components/editor/pageExport.ts defines PAGE_EXPORTS, which both the editor's Copy and export menu (Editor.tsx) and the command menu (useAppActions.tsx) list. Both run exports through the open editor, so unsaved edits are included rather than reading the file from disk.

## `src/components/editor/pageHtml.ts`

- In src/components/editor/pageHtml.ts, pageHtml builds one self-contained HTML document: workspace images are embedded as data URLs, math is rendered to MathML, and file cards become links with the page's relative path, since attachments cannot usefully be embedded. Images that cannot be read keep their relative path and web images keep their URL, and both are counted as missing.

## `src/components/settings/NotionImportDialog.tsx`

- NotionImportDialog refreshes the page list after the import even when it failed, because a failed import can still have written some pages.
- NotionImportDialog shows each zip name with `TruncateMiddle` keeping the last 12 characters, because the parts of one Notion export differ only at the end of their names.

## `src/services/assets.ts`

- `saveClipboardImage` in src/services/assets.ts passes the image as bare base64 without the `data:image/...;base64,` prefix, because the backend `save_clipboard_image` decodes the string directly with a standard base64 engine.

## `src/services/export.ts`

- `importNotion` in src/services/export.ts takes every zip part of a Notion HTML export, since Notion splits large exports across several zips, and places the export's top-level pages at the root of the workspace.

## `src/services/files.ts`

- `pickSavePath` in src/services/files.ts suggests `<name>.<extension>` in the save dialog, and `name` must already be a bare file name such as a page id's last part, because a full page id with slashes is not a valid default file name.

## `tests/e2e/notion-import.spec.ts`

- The expected Notion import output in tests/fixtures/notion/expected/ is the Rust importer's output for aether-import-fixture.zip; the Rust test notion_import_maps_the_fixture_export in src-tauri/src/tests.rs checks it byte for byte, and tests/e2e/notion-import.spec.ts serves it from the fake backend.
