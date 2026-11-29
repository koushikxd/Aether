import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { BackendEvents } from "../types/events";

export const ZIP_FILTER = { name: "Zip", extensions: ["zip"] };

/**
 * Writes the page as markdown with its sub-pages and the files in `assets/`
 * they use, in one zip at `dest`. Private pages are left out unless
 * `includePrivate`.
 */
export function exportPageZip(
  id: string,
  markdown: string,
  includePrivate: boolean,
  dest: string,
): Promise<void> {
  return invoke("export_page_zip", { id, markdown, includePrivate, dest });
}

/**
 * Writes the whole workspace with its assets in one zip at `dest`. Private
 * pages are left out unless `includePrivate`.
 */
export function exportWorkspaceZip(
  includePrivate: boolean,
  dest: string,
): Promise<void> {
  return invoke("export_workspace_zip", { includePrivate, dest });
}

/** The zip the user picks to import, or null when cancelled. */
export function pickZip(): Promise<string | null> {
  return open({ multiple: false, filters: [ZIP_FILTER] });
}

/** Unpacks the zip at `path` into the workspace. Resolves to the number of files written. */
export function importZip(path: string): Promise<number> {
  return invoke("import_zip", { path });
}

export interface NotionImportSummary {
  /** Ids of the pages written. */
  ids: string[];
  pages: number;
  images: number;
  files: number;
  skipped: { page: string; reason: string }[];
}

/** The zips of a Notion export the user picks, or null when cancelled. */
export function pickNotionZips(): Promise<string[] | null> {
  return open({ multiple: true, filters: [ZIP_FILTER] });
}

/**
 * Imports a Notion HTML export (every zip part of it), with its top-level
 * pages at the root of the workspace.
 */
export async function importNotion(
  paths: string[],
  onProgress: (current: number, total: number) => void,
): Promise<NotionImportSummary> {
  const unlisten = await listen<BackendEvents["notion-import-progress"]>(
    "notion-import-progress",
    ({ payload }) => onProgress(payload.current, payload.total),
  );
  try {
    return await invoke<NotionImportSummary>("import_notion", { paths });
  } finally {
    unlisten();
  }
}
