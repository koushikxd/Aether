import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { BackendEvents } from "../types/events";

export const ZIP_FILTER = { name: "Zip", extensions: ["zip"] };

export function exportPageZip(
  id: string,
  markdown: string,
  includePrivate: boolean,
  dest: string,
): Promise<void> {
  return invoke("export_page_zip", { id, markdown, includePrivate, dest });
}

export function exportWorkspaceZip(
  includePrivate: boolean,
  dest: string,
): Promise<void> {
  return invoke("export_workspace_zip", { includePrivate, dest });
}

export function pickZip(): Promise<string | null> {
  return open({ multiple: false, filters: [ZIP_FILTER] });
}

export function importZip(path: string): Promise<number> {
  return invoke("import_zip", { path });
}

export interface NotionImportSummary {
  ids: string[];
  pages: number;
  images: number;
  files: number;
  skipped: { page: string; reason: string }[];
}

export function pickNotionZips(): Promise<string[] | null> {
  return open({ multiple: true, filters: [ZIP_FILTER] });
}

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
