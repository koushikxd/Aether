import { invoke } from "@tauri-apps/api/core";
import { save, type DialogFilter } from "@tauri-apps/plugin-dialog";
import type { PageMetadata } from "../types/page";

export interface FileContent {
  path: string;
  content: string;
  title: string;
  modified: number;
}

export async function readFileDirect(path: string): Promise<FileContent> {
  return invoke("read_file_direct", { path });
}

export async function saveFileDirect(
  path: string,
  content: string,
): Promise<FileContent> {
  return invoke("save_file_direct", { path, content });
}

/** Copies the markdown file into the workspace as a top-level page and opens it there. */
export async function importFileToWorkspace(
  path: string,
): Promise<PageMetadata> {
  return invoke("import_file_to_workspace", { path });
}

/**
 * Asks where to save a file, suggesting `<name>.<extension>`. `name` must
 * already be a file name, as a page id's last part is. Null if cancelled.
 */
export function pickSavePath(
  name: string,
  filter: DialogFilter,
): Promise<string | null> {
  return save({
    defaultPath: `${name}.${filter.extensions[0]}`,
    filters: [filter],
  });
}

/**
 * Asks where to save a text file, as `pickSavePath` does, and writes it
 * there. Returns false if the user cancelled.
 */
export async function saveTextFile(
  text: string,
  name: string,
  filter: DialogFilter,
): Promise<boolean> {
  const path = await pickSavePath(name, filter);
  if (!path) return false;
  await invoke("write_file", {
    path,
    contents: Array.from(new TextEncoder().encode(text)),
  });
  return true;
}
