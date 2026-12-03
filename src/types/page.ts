export interface PageMetadata {
  id: string;
  title: string;
  preview: string;
  modified: number;
}

export interface Page {
  id: string;
  title: string;
  content: string;
  path: string;
  modified: number;
}

export interface PageInfo {
  /** File birth time in Unix seconds, null when the platform does not record it. */
  created: number | null;
}

export type ThemeMode = "light" | "dark" | "system";

export interface ThemeSettings {
  mode: ThemeMode;
}

export type FontFamily = "system-sans" | "serif" | "monospace";
export type TextDirection = "auto" | "ltr" | "rtl";
export type EditorWidth = "narrow" | "normal" | "wide" | "full" | "custom";

/** Defaults in `DEFAULT_EDITOR_FONT` (src/lib/settings.ts). */
export interface EditorFontSettings {
  baseFontFamily?: FontFamily | null;
  /** In px. */
  baseFontSize?: number | null;
  /** Of headings and bold text. */
  boldWeight?: number | null;
  lineHeight?: number | null;
}

/** The theme colors a user can override, each the CSS variable `--color-<key>`. */
export const THEME_COLOR_KEYS = [
  "bg",
  "bg-secondary",
  "bg-muted",
  "bg-emphasis",
  "text",
  "text-muted",
  "border",
  "accent",
  "selection",
] as const;

export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];

export type CustomColors = Partial<Record<ThemeColorKey, string>>;

/**
 * Per-workspace settings (`.aether/settings.json`) as `get_settings` returns
 * them: Rust's `Settings`, where every unset field is null.
 */
export interface Settings {
  theme: ThemeSettings;
  editorFont: EditorFontSettings | null;
  gitEnabled: boolean | null;
  pinnedPageIds: string[] | null;
  pageOrder: PageOrder | null;
  textDirection: TextDirection | null;
  editorWidth: EditorWidth | null;
  customEditorWidthPx: number | null;
  sidebarWidthPx: number | null;
  defaultPageName: string | null;
  interfaceZoom: number | null;
  ollamaModel: string | null;
  ignoredPatterns: string[] | null;
  customColorsLight: CustomColors | null;
  customColorsDark: CustomColors | null;
}

/** The fields `patch_settings` changes; null clears one. */
export type SettingsPatch = Partial<Settings>;

/** Each page's place among its sibling pages in the sidebar, lowest first. */
export type PageOrder = Record<string, number>;
