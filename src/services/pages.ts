import { invoke } from "@tauri-apps/api/core";
import type { Page, PageInfo, PageMetadata } from "../types/page";

export async function getWorkspace(): Promise<string | null> {
  return invoke("get_workspace");
}

export async function setWorkspace(path: string): Promise<void> {
  return invoke("set_workspace", { path });
}

/** Deletes the workspace from this device. Rejects with a sentence while changes are unpushed. */
export async function removeWorkspace(): Promise<void> {
  return invoke("remove_workspace");
}

export async function listPages(): Promise<PageMetadata[]> {
  return invoke("list_pages");
}

export async function readPage(id: string): Promise<Page> {
  return invoke("read_page", { id });
}

export async function getPageInfo(id: string): Promise<PageInfo> {
  return invoke("get_page_info", { id });
}

export async function savePage(
  id: string | null,
  content: string,
): Promise<Page> {
  return invoke("save_page", { id, content });
}

export async function deletePage(id: string): Promise<void> {
  return invoke("delete_page", { id });
}

// The backend names a parent page by its sub-page folder, which has the
// parent's id as its path.

/** Creates a page under `parentId`, or at the top level. */
export async function createPage(parentId?: string): Promise<Page> {
  return invoke("create_page", { parentId: parentId ?? null });
}

/** Moves the page with its sub-pages under `parentId` ("" for the top level). Returns the new id. */
export async function movePage(id: string, parentId: string): Promise<string> {
  return invoke("move_page", { id, parentId });
}

/** The page's absolute path: its file, or the folder of a page without one. */
export async function pagePath(id: string): Promise<string> {
  return invoke("page_path", { id });
}

/** Copies the page next to it, with " (Copy)" after its title; sub-pages stay behind. */
export async function duplicatePage(id: string): Promise<PageMetadata> {
  return invoke("duplicate_page", { id });
}

export interface SubPageCounts {
  subPages: number;
  otherFiles: number;
}

/** What deleting the page takes along: its sub-pages and other files in its folder. */
export async function subPageCounts(id: string): Promise<SubPageCounts> {
  return invoke("sub_page_counts", { id });
}

export interface SearchResult {
  id: string;
  title: string;
  preview: string;
  modified: number;
  score: number;
}

export async function searchPages(query: string): Promise<SearchResult[]> {
  return invoke("search_pages", { query });
}

export async function rebuildSearchIndex(): Promise<void> {
  return invoke("rebuild_search_index");
}
