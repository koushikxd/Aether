import { invoke } from "@tauri-apps/api/core";
import type { SettingsPatch } from "../lib/settings";
import type { Settings } from "../types/page";

export function getSettings(): Promise<Settings> {
  return invoke("get_settings");
}

export function patchSettings(patch: SettingsPatch): Promise<Settings> {
  return invoke("patch_settings", { patch });
}

export function setPagePinned(id: string, pinned: boolean): Promise<Settings> {
  return invoke("set_page_pinned", { id, pinned });
}

export function setPageOrder(ids: string[]): Promise<Settings> {
  return invoke("set_page_order", { ids });
}

export function pageNamePreview(template: string): Promise<string> {
  return invoke("preview_page_name", { template });
}

export function getDefaultIgnoredPatterns(): Promise<string[]> {
  return invoke("get_default_ignored_patterns");
}
