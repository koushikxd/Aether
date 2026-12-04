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

export async function importFileToWorkspace(
  path: string,
): Promise<PageMetadata> {
  return invoke("import_file_to_workspace", { path });
}

export function pickSavePath(
  name: string,
  filter: DialogFilter,
): Promise<string | null> {
  return save({
    defaultPath: `${name}.${filter.extensions[0]}`,
    filters: [filter],
  });
}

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
