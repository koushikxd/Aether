import { invoke } from "@tauri-apps/api/core";
import type { Settings, SettingsPatch } from "../types/page";

export function getSettings(): Promise<Settings> {
  return invoke("get_settings");
}

/**
 * Writes only the fields in `patch` (null clears one) and returns the
 * workspace's settings after the write.
 */
export function patchSettings(patch: SettingsPatch): Promise<Settings> {
  return invoke("patch_settings", { patch });
}

/** Pins (appending to the pinned list) or unpins a page. */
export function setPagePinned(id: string, pinned: boolean): Promise<Settings> {
  return invoke("set_page_pinned", { id, pinned });
}

/** Ranks `ids`, the sibling pages of one sidebar level, in that order. */
export function setPageOrder(ids: string[]): Promise<Settings> {
  return invoke("set_page_order", { ids });
}

/** The file name a page-name template gives a new page today. */
export function pageNamePreview(template: string): Promise<string> {
  return invoke("preview_page_name", { template });
}

export function getDefaultIgnoredPatterns(): Promise<string[]> {
  return invoke("get_default_ignored_patterns");
}
