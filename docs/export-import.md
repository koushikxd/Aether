# Export and import

Copy or export one page, zip a page with its sub-pages or the whole workspace, and unpack a zip back into a workspace. Importing from Notion has its own doc: [notion-import.md](notion-import.md).

## Behavior

- Per page (`Cmd+Shift+C`): copy as markdown, plain text, or HTML; print as PDF; export markdown; export a zip (the page, its sub-pages, and their assets); export self-contained HTML.
- Zip export of a page: when a sub-page is private, a dialog asks whether to include private pages (off by default). When the page itself is private, it shows a warning instead, and Export zip includes the page and its sub-pages unencrypted.
- Settings, Workspace, Export and Import, "Export workspace" zips every page and asset. When the workspace has private pages, a dialog asks whether to include them unencrypted (off by default).
- "Import zip" unpacks a zip into the workspace. Files identical to ones already there are skipped. If any file would overwrite one with different content, or any path would leave the workspace, nothing is written.

## Implementation

| File                                       | Role                                                             |
| ------------------------------------------ | ---------------------------------------------------------------- |
| `src-tauri/src/export.rs`                  | Zip export (page with sub-pages, workspace) and zip import       |
| `src/services/export.ts`                   | Zip export and import, Notion import: invoke and dialog wrappers |
| `src/components/editor/pageHtml.ts`        | Self-contained HTML of a page, and clipboard HTML                |
| `src/components/editor/pageExport.ts`      | The export menu, markdown and zip exports with their toasts      |
| `src/components/vault/ExportZipDialog.tsx` | The include-private dialog                                       |

- The editor's Copy and export menu and the command menu's Copy and export sub-view list the same entries from `PAGE_EXPORTS` in `components/editor/pageExport.ts`, and both run them through the open editor (`editorHandle.runExport`), so unsaved edits are included. Export zip and Export HTML are not offered in a preview window.
- Print is `window.print()`.
- The suggested file name is the page id's last part, which `pages::sanitize_filename` already made safe, or the workspace folder's name. The frontend does not sanitize names itself.
- `export_page_zip(id, markdown, dest, includePrivate)` takes the editor's current markdown and adds the page's sub-page folder with the assets those pages use.
- `export_workspace_zip(dest, includePrivate)` zips the whole workspace byte for byte, its pages and all of `assets/`. It asks only when the workspace has a vault.
- Both leave out `vault::current_private_set` unless `includePrivate`.
- `import_zip` (`export::import`) skips entries in app folders (`.git`, `.aether`, ...) but keeps `assets/`. `export::safe_entry_path` refuses absolute paths and `..`, and the Notion import reuses it.

## Tests

`tests/e2e/export.spec.ts` covers the page export menu, HTML and print, the include-private dialog, and the workspace export and import. `src-tauri/src/tests.rs` covers what the zips hold and the import's refusals.
