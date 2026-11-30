import { onBackButtonPress } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";

export async function copyToClipboard(text: string): Promise<void> {
  return invoke("copy_to_clipboard", { text });
}

/** Opens an http, https, or mailto link in the default app; the backend refuses other schemes. */
export async function openUrl(url: string): Promise<void> {
  return invoke("open_url_safe", { url });
}

export async function openInFileManager(path: string): Promise<void> {
  return invoke("open_in_file_manager", { path });
}

/** Colors the Windows title bar; does nothing on other platforms. */
export async function setTitleBarTheme(
  isDark: boolean,
  [r, g, b]: [number, number, number],
): Promise<void> {
  return invoke("set_title_bar_theme", { isDark, r, g, b });
}

/**
 * Takes over Android's system Back until the returned function runs. While
 * no handler is registered, Back closes the app.
 */
export async function onSystemBack(
  handler: () => void,
): Promise<() => Promise<void>> {
  const listener = await onBackButtonPress(() => handler());
  return () => listener.unregister();
}
