import { invoke } from "@tauri-apps/api/core";
import type { Page, PageInfo, PageMetadata } from "../types/page";
import type { HeadingRename } from "../types/generated/HeadingRename";
import type { SubPageCounts } from "../types/generated/SubPageCounts";
import type { SearchResult } from "../types/generated/SearchResult";
import type { Backlinks } from "../types/generated/Backlinks";
import type { PageVersion } from "../types/generated/PageVersion";
import type { PageVersions } from "../types/generated/PageVersions";
import type { ArchivedPage } from "../types/generated/ArchivedPage";
import type { FoundPage } from "../types/generated/FoundPage";
import type { RankedPage } from "../types/generated/RankedPage";
import type { MainWindowStart } from "../types/generated/MainWindowStart";

export type {
  ArchivedPage,
  Backlinks,
  PageVersion,
  PageVersions,
  SubPageCounts,
  SearchResult,
  RankedPage,
  FoundPage,
};

export async function getWorkspace(): Promise<string | null> {
  return invoke("get_workspace");
}

export async function mainWindowReady(): Promise<MainWindowStart> {
  return invoke("main_window_ready");
}

export async function takeWorkspaceProblems(): Promise<string[]> {
  return invoke("take_workspace_problems");
}

export async function setWorkspace(path: string): Promise<void> {
  return invoke("set_workspace", { path });
}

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

export async function listBacklinks(id: string): Promise<Backlinks> {
  return invoke("list_backlinks", { id });
}

export async function listPageVersions(id: string): Promise<PageVersions> {
  return invoke("list_page_versions", { id });
}

export async function readPageVersion(
  id: string,
  { commit, file }: PageVersion,
): Promise<string> {
  return invoke("read_page_version", { id, commit, file });
}

export async function savePage(id: string, content: string): Promise<Page> {
  return invoke("save_page", { id, content });
}

export async function renameHeadings(
  id: string,
  renamed: HeadingRename[],
  ownLinks: boolean,
): Promise<void> {
  return invoke("rename_headings", { id, renamed, ownLinks });
}

export async function deletePage(id: string): Promise<string | null> {
  return invoke("delete_page", { id });
}

export async function listArchivedPages(): Promise<ArchivedPage[]> {
  return invoke("list_archived_pages");
}

export async function restoreArchivedPage(key: string): Promise<string> {
  return invoke("restore_archived_page", { key });
}

export async function deleteArchivedPages(keys: string[]): Promise<void> {
  return invoke("delete_archived_pages", { keys });
}

export async function cleanArchive(days: number): Promise<void> {
  return invoke("clean_archive", { days });
}

export async function createPage(
  parentId?: string,
  title?: string,
): Promise<Page> {
  return invoke("create_page", {
    parentId: parentId ?? null,
    title: title ?? null,
  });
}

export async function movePage(id: string, parentId: string): Promise<string> {
  return invoke("move_page", { id, parentId });
}

export async function pagePath(id: string): Promise<string> {
  return invoke("page_path", { id });
}

export async function duplicatePage(id: string): Promise<PageMetadata> {
  return invoke("duplicate_page", { id });
}

export async function subPageCounts(id: string): Promise<SubPageCounts> {
  return invoke("sub_page_counts", { id });
}

export async function searchPages(query: string): Promise<SearchResult[]> {
  return invoke("search_pages", { query });
}

export async function findPages(
  query: string,
  limit: number,
): Promise<FoundPage[]> {
  return invoke("find_pages", { query, limit });
}

export async function rebuildSearchIndex(): Promise<void> {
  return invoke("rebuild_search_index");
}

export async function rankPages(
  query: string,
  limit: number,
): Promise<RankedPage[]> {
  return invoke("rank_pages", { query, limit });
}

export async function recordPageOpen(
  id: string,
  query?: string,
): Promise<void> {
  return invoke("record_page_open", { id, query: query ?? null });
}

export async function clearSearchHistory(): Promise<void> {
  return invoke("clear_search_history");
}
