import { alt, isMac, mod, shift, shortcut } from "./platform";

/**
 * A key and the modifiers held with it. `mod` is Cmd on macOS and Ctrl
 * elsewhere; `ctrl` is the Ctrl key on every platform.
 */
export interface KeyCombo {
  /** `KeyboardEvent.key`, lowercase for letters. */
  key: string;
  /**
   * `KeyboardEvent.code`, matched instead of `key` where a modifier changes
   * the character: on macOS ⌥F types "ƒ".
   */
  code?: string;
  mod?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  /**
   * When unset, letters need Shift up and other keys ignore it: Shift picks
   * between "=" and "+" on some layouts and not on others.
   */
  shift?: boolean;
}

interface Shortcut {
  /** What the shortcut lists call it. */
  description: string;
  keys: KeyCombo[];
  /** Shown instead of `keys`, for a range such as Cmd+1-8. */
  caps?: string[];
}

const digits = (from: number, to: number): KeyCombo[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    mod: true,
    key: String(from + i),
  }));

const SHORTCUTS = {
  commandMenu: { description: "Command menu", keys: [{ mod: true, key: "k" }] },
  menuRow: {
    description: "Run a row in a menu sub-view",
    keys: digits(1, 9),
    caps: [mod, "1-9"],
  },
  newTab: {
    description: "Open a page in a new tab",
    keys: [{ mod: true, key: "t" }],
  },
  goToTab: {
    description: "Go to tab",
    keys: digits(1, 8),
    caps: [mod, "1-8"],
  },
  lastTab: {
    description: "Go to the last tab",
    keys: [{ mod: true, key: "9" }],
  },
  nextTab: {
    description: "Next tab",
    keys: [{ ctrl: true, shift: false, key: "Tab" }],
  },
  previousTab: {
    description: "Previous tab",
    keys: [{ ctrl: true, shift: true, key: "Tab" }],
  },
  reopenTab: {
    description: "Reopen closed tab",
    keys: [{ mod: true, shift: true, key: "t" }],
  },
  searchPages: {
    description: "Search pages",
    keys: [{ mod: true, shift: true, key: "f" }],
  },
  recentPages: {
    description: "Recent pages",
    keys: [{ mod: true, shift: true, key: "o" }],
  },
  goBack: { description: "Go back", keys: [{ mod: true, key: "[" }] },
  goForward: { description: "Go forward", keys: [{ mod: true, key: "]" }] },
  goToParent: {
    description: "Go to parent page",
    keys: [{ mod: true, alt: true, key: "ArrowUp" }],
  },
  toggleSidebar: {
    description: "Toggle sidebar",
    keys: [{ mod: true, key: "\\" }],
  },
  settings: { description: "Settings", keys: [{ mod: true, key: "," }] },
  shortcuts: {
    description: "Keyboard shortcuts",
    keys: [{ mod: true, key: "/" }],
  },
  closeTab: { description: "Close tab", keys: [{ mod: true, key: "w" }] },
  zoomIn: {
    description: "Zoom in",
    keys: [
      { mod: true, key: "=" },
      { mod: true, key: "+" },
    ],
    caps: [mod, "="],
  },
  zoomOut: {
    description: "Zoom out",
    keys: [
      { mod: true, key: "-" },
      { mod: true, key: "_" },
    ],
    caps: [mod, "-"],
  },
  zoomReset: { description: "Reset zoom", keys: [{ mod: true, key: "0" }] },
  settingsTab: {
    description: "Go to a Settings tab",
    keys: digits(1, 5),
    caps: [mod, "1-5"],
  },
  searchSettings: { description: "Search Settings", keys: [{ key: "/" }] },

  newPage: { description: "New page", keys: [{ mod: true, key: "n" }] },
  newSubPage: {
    description: "New sub-page",
    keys: [{ mod: true, shift: true, key: "n" }],
  },
  duplicatePage: {
    description: "Duplicate page",
    keys: [{ mod: true, key: "d" }],
  },
  reloadPage: { description: "Reload page", keys: [{ mod: true, key: "r" }] },
  deletePage: {
    description: "Delete page",
    keys: [{ key: "Delete" }, { mod: true, key: "Backspace" }],
  },
  stepPages: {
    description: "Navigate pages",
    keys: [{ key: "ArrowDown" }, { key: "ArrowUp" }],
    caps: ["↑", "↓"],
  },
  focusEditor: { description: "Focus editor", keys: [{ key: "Enter" }] },
  backToPageList: {
    description: "Back to page list",
    keys: [{ key: "Escape" }],
  },
  leavePageList: {
    description: "Leave the page list",
    keys: [{ key: "Escape" }],
  },
  exitFocusMode: { description: "Exit focus mode", keys: [{ key: "Escape" }] },

  bold: { description: "Bold", keys: [{ mod: true, key: "b" }] },
  italic: { description: "Italic", keys: [{ mod: true, key: "i" }] },
  addLink: {
    description: "Add or edit link",
    keys: [{ mod: true, shift: true, key: "l" }],
  },
  findInPage: { description: "Find in page", keys: [{ mod: true, key: "f" }] },
  // Cmd+H is macOS's Hide, so replace follows each platform's convention
  replaceInPage: {
    description: "Find and replace",
    keys: isMac
      ? [{ mod: true, alt: true, key: "f", code: "KeyF" }]
      : [{ ctrl: true, key: "h" }],
  },
  copyExportMenu: {
    description: "Copy and export",
    keys: [{ mod: true, shift: true, key: "c" }],
  },
  print: {
    description: "Print as PDF",
    keys: [{ mod: true, shift: true, key: "p" }],
  },
  sourceMode: {
    description: "Toggle Markdown source",
    keys: [{ mod: true, shift: true, key: "m" }],
  },
  focusMode: {
    description: "Focus mode",
    keys: [{ mod: true, shift: true, key: "Enter" }],
  },
  // Listed only: the editor's own Mod-d binding handles it
  duplicateBlock: {
    description: "Duplicate block",
    keys: [],
    caps: [mod, "D"],
  },
  slashCommands: { description: "Slash commands", keys: [], caps: ["/"] },

  // Not listed: keys the app takes so the webview does nothing with them
  tab: { description: "Tab", keys: [{ key: "Tab" }] },
  windowPrint: {
    description: "Print the window",
    keys: [{ mod: true, key: "p" }],
  },
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

/** The parts of a key event a shortcut reads, so DOM and React events both fit. */
type KeyPress = Pick<
  KeyboardEvent,
  "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
>;

function comboMatches(event: KeyPress, combo: KeyCombo): boolean {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (combo.code ? event.code !== combo.code : key !== combo.key) return false;
  if (combo.ctrl) {
    if (!event.ctrlKey) return false;
  } else if ((event.metaKey || event.ctrlKey) !== !!combo.mod) {
    return false;
  }
  if (event.altKey !== !!combo.alt) return false;
  const shiftMatters = combo.shift !== undefined || /^[a-z]$/.test(combo.key);
  return !shiftMatters || event.shiftKey === !!combo.shift;
}

export function matchesShortcut(event: KeyPress, id: ShortcutId): boolean {
  const keys: readonly KeyCombo[] = SHORTCUTS[id].keys;
  return keys.some((combo) => comboMatches(event, combo));
}

/** What the shortcut lists call it, which is also its action's label. */
export function shortcutDescription(id: ShortcutId): string {
  return SHORTCUTS[id].description;
}

const KEY_CAPS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  Escape: "Esc",
};

function capsOf(combo: KeyCombo): string[] {
  const caps: string[] = [];
  if (combo.ctrl) caps.push("Ctrl");
  if (combo.mod) caps.push(mod);
  if (combo.alt) caps.push(alt);
  if (combo.shift) caps.push(shift);
  caps.push(
    KEY_CAPS[combo.key] ??
      (combo.key.length === 1 ? combo.key.toUpperCase() : combo.key),
  );
  return caps;
}

/** The key caps of each way to press the shortcut, one list per row. */
function capRows(id: ShortcutId): string[][] {
  const { keys, caps }: Shortcut = SHORTCUTS[id];
  return caps ? [caps] : keys.map(capsOf);
}

/** Key caps for a menu row, such as "⌘ ⇧ F". */
export function shortcutKeys(id: ShortcutId): string {
  return capRows(id)[0].join(" ");
}

/** Key caps for Cmd plus a digit: a command menu sub-view row, or a Settings tab. */
export function digitKeys(digit: number): string {
  return capsOf({ mod: true, key: String(digit) }).join(" ");
}

/** Compact text for a tooltip or hint: "⌘⇧F" on macOS, "Ctrl+Shift+F" elsewhere. */
export function shortcutHint(id: ShortcutId): string {
  return shortcut(...capRows(id)[0]);
}

export interface ShortcutRow {
  id: ShortcutId;
  description: string;
  caps: string[];
}

export interface ShortcutCategory {
  title: string;
  rows: ShortcutRow[];
}

function category(title: string, ids: ShortcutId[]): ShortcutCategory {
  return {
    title,
    rows: ids.flatMap((id) =>
      capRows(id).map((caps) => ({
        id,
        description: SHORTCUTS[id].description,
        caps,
      })),
    ),
  };
}

/** The app's shortcuts, as the shortcut lists show them. */
export const shortcutCategories: ShortcutCategory[] = [
  category("Navigation", [
    "commandMenu",
    "menuRow",
    "newTab",
    "goToTab",
    "lastTab",
    "nextTab",
    "previousTab",
    "reopenTab",
    "searchPages",
    "recentPages",
    "goBack",
    "goForward",
    "goToParent",
    "toggleSidebar",
    "settings",
    "settingsTab",
    "searchSettings",
    "shortcuts",
    "closeTab",
    "zoomIn",
    "zoomOut",
    "zoomReset",
  ]),
  category("Pages", [
    "newPage",
    "newSubPage",
    "duplicatePage",
    "reloadPage",
    "deletePage",
    "stepPages",
    "focusEditor",
    "backToPageList",
    "leavePageList",
  ]),
  category("Editor", [
    "bold",
    "italic",
    "addLink",
    "findInPage",
    "replaceInPage",
    "copyExportMenu",
    "print",
    "sourceMode",
    "focusMode",
    "duplicateBlock",
    "slashCommands",
  ]),
];

export const markdownSyntax: { syntax: string; description: string }[] = [
  { syntax: "#", description: "Heading 1" },
  { syntax: "##", description: "Heading 2" },
  { syntax: "###", description: "Heading 3" },
  { syntax: "**bold**", description: "Bold text" },
  { syntax: "*italic*", description: "Italic text" },
  { syntax: "~~text~~", description: "Strikethrough" },
  { syntax: "-", description: "Bullet list" },
  { syntax: "1.", description: "Numbered list" },
  { syntax: "- [ ]", description: "To-do list" },
  { syntax: ">", description: "Quote" },
  { syntax: "`code`", description: "Inline code" },
  { syntax: "```", description: "Code block" },
  { syntax: "---", description: "Horizontal rule" },
  { syntax: "[text](url)", description: "Link" },
  { syntax: "[[Page]]", description: "Wikilink" },
  { syntax: "![alt](url)", description: "Image" },
  { syntax: "| | |", description: "Table" },
  { syntax: "$$...$$", description: "Block math" },
  { syntax: "```mermaid", description: "Mermaid diagram" },
];
