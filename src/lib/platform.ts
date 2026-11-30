export const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

export const isWindows =
  typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent);

/** The Android app. Playwright's phone devices send an Android user agent too. */
export const isAndroid =
  typeof navigator !== "undefined" && /Android/.test(navigator.userAgent);

export const mod = isMac ? "⌘" : "Ctrl";
export const alt = isMac ? "⌥" : "Alt";
export const shift = isMac ? "⇧" : "Shift";

/** `shortcut(mod, "B")` is "⌘B" on macOS and "Ctrl+B" elsewhere. */
export function shortcut(...parts: string[]): string {
  if (isMac) {
    return parts.join("");
  }
  return parts.join("+");
}
