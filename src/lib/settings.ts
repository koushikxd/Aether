import { UNTITLED } from "./utils";
import type {
  BackendSettings,
  PageOrder,
  PinnedAt,
  Settings,
} from "../types/page";

export const THEME_MODES = ["light", "dark", "system"] as const;
export const FONT_FAMILIES = ["system-sans", "serif", "monospace"] as const;
export const TEXT_DIRECTIONS = ["auto", "ltr", "rtl"] as const;
export const EDITOR_WIDTHS = [
  "narrow",
  "normal",
  "wide",
  "full",
  "custom",
] as const;
export const BOLD_WEIGHTS = [500, 600, 700, 800] as const;
export const ARCHIVE_DAYS = [1, 7, 14, 30, 90] as const;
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

export type ThemeMode = (typeof THEME_MODES)[number];
export type FontFamily = (typeof FONT_FAMILIES)[number];
export type TextDirection = (typeof TEXT_DIRECTIONS)[number];
export type EditorWidth = (typeof EDITOR_WIDTHS)[number];
export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];
export type CustomColors = Partial<Record<ThemeColorKey, string>>;

export interface EditorFontSettings {
  baseFontFamily?: FontFamily | null;
  baseFontSize?: number | null;
  boldWeight?: number | null;
  lineHeight?: number | null;
}

interface FrontendSettings {
  theme: { mode: ThemeMode };
  editorFont: EditorFontSettings;
  textDirection: TextDirection;
  editorWidth: EditorWidth;
  customEditorWidthPx: number;
  sidebarWidthPx: number;
  syncSidebar: boolean;
  interfaceZoom: number;
  ollamaModel: string;
  archiveDays: number;
  customColorsLight: CustomColors;
  customColorsDark: CustomColors;
}

type AllSettings = BackendSettings & FrontendSettings;

export type SettingsPatch = {
  [K in keyof AllSettings]?: AllSettings[K] | null;
};

export type EditorFont = {
  [K in keyof EditorFontSettings]-?: NonNullable<EditorFontSettings[K]>;
};

export interface AppSettings {
  themeMode: ThemeMode;
  editorFont: EditorFont;
  textDirection: TextDirection;
  editorWidth: EditorWidth;
  customEditorWidthPx: number;
  sidebarWidthPx: number | null;
  syncSidebar: boolean;
  interfaceZoom: number;
  customColorsLight: CustomColors;
  customColorsDark: CustomColors;
  defaultPageName: string;
  ollamaModel: string;
  archiveDays: number;
  pinnedPageIds: string[];
  pinnedAt: PinnedAt;
  pageOrder: PageOrder;
  ignoredPatterns: string[] | null;
  gitEnabled: boolean | null;
}

interface Range {
  min: number;
  max: number;
}

export const ZOOM = { min: 0.7, max: 1.5, step: 0.05, default: 1 } as const;
export const EDITOR_WIDTH_PX = { min: 480, max: 3840, default: 768 } as const;
export const SIDEBAR_WIDTH_PX = { min: 180, max: 800, default: 256 } as const;
export const FONT_SIZE_PX = { min: 12, max: 24 } as const;
export const LINE_HEIGHT = { min: 1, max: 2.5 } as const;

const DEFAULT_ARCHIVE_DAYS = 7;

export const DEFAULT_OLLAMA_MODEL = "qwen3:8b";

export const DEFAULT_EDITOR_FONT: EditorFont = {
  baseFontFamily: "system-sans",
  baseFontSize: 16,
  boldWeight: 600,
  lineHeight: 1.6,
};

export const DEFAULT_THEME_COLORS: Record<
  "light" | "dark",
  Record<ThemeColorKey, string>
> = {
  light: {
    bg: "#f8f8f8",
    "bg-secondary": "#ffffff",
    "bg-muted": "rgba(0, 0, 0, 0.045)",
    "bg-emphasis": "rgba(0, 0, 0, 0.07)",
    text: "#0a0a0a",
    "text-muted": "#737373",
    border: "#e5e5e5",
    accent: "#171717",
    selection: "rgba(250, 204, 21, 0.4)",
  },
  dark: {
    bg: "#141414",
    "bg-secondary": "#101010",
    "bg-muted": "rgba(255, 255, 255, 0.06)",
    "bg-emphasis": "rgba(255, 255, 255, 0.085)",
    text: "#f4f4f4",
    "text-muted": "#a0a0a0",
    border: "rgba(255, 255, 255, 0.06)",
    accent: "#d4d4d4",
    selection: "rgba(253, 224, 71, 0.35)",
  },
};

export const clamp = (value: number, { min, max }: Range) =>
  Math.min(Math.max(value, min), max);

export function clampZoom(zoom: number) {
  const steps = 1 / ZOOM.step;
  return Math.round(clamp(zoom, ZOOM) * steps) / steps;
}

const inRange = (value: unknown, { min, max }: Range): value is number =>
  typeof value === "number" && value >= min && value <= max;

const oneOf =
  <T extends string | number>(values: readonly T[]) =>
  (value: unknown): value is T =>
    (values as readonly unknown[]).includes(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isThemeMode = oneOf(THEME_MODES);
const isFontFamily = oneOf(FONT_FAMILIES);
const isTextDirection = oneOf(TEXT_DIRECTIONS);
const isEditorWidth = oneOf(EDITOR_WIDTHS);
const isBoldWeight = oneOf(BOLD_WEIGHTS);
const isArchiveDays = oneOf(ARCHIVE_DAYS);
const isColorKey = oneOf(THEME_COLOR_KEYS);

const NO_COLORS: CustomColors = {};
const NO_PINS: string[] = [];
const NO_ORDER: PageOrder = {};
const NO_PIN_DATES: PinnedAt = {};

function resolveEditorFont(stored: unknown): EditorFont {
  if (!isRecord(stored)) return DEFAULT_EDITOR_FONT;
  const family = isFontFamily(stored.baseFontFamily)
    ? stored.baseFontFamily
    : DEFAULT_EDITOR_FONT.baseFontFamily;
  const weight = isBoldWeight(stored.boldWeight)
    ? stored.boldWeight
    : DEFAULT_EDITOR_FONT.boldWeight;
  return {
    baseFontFamily: family,
    baseFontSize: inRange(stored.baseFontSize, FONT_SIZE_PX)
      ? stored.baseFontSize
      : DEFAULT_EDITOR_FONT.baseFontSize,
    boldWeight:
      family === "monospace" && weight === 500
        ? DEFAULT_EDITOR_FONT.boldWeight
        : weight,
    lineHeight: inRange(stored.lineHeight, LINE_HEIGHT)
      ? stored.lineHeight
      : DEFAULT_EDITOR_FONT.lineHeight,
  };
}

function resolveColors(stored: unknown): CustomColors {
  if (!isRecord(stored)) return NO_COLORS;
  const colors = Object.entries(stored).filter(
    (entry): entry is [ThemeColorKey, string] =>
      isColorKey(entry[0]) && typeof entry[1] === "string",
  );
  return colors.length ? Object.fromEntries(colors) : NO_COLORS;
}

const nonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

export function resolveSettings(settings: Partial<Settings>): AppSettings {
  const mode = isRecord(settings.theme) ? settings.theme.mode : undefined;
  return {
    themeMode: isThemeMode(mode) ? mode : "system",
    editorFont: resolveEditorFont(settings.editorFont),
    textDirection: isTextDirection(settings.textDirection)
      ? settings.textDirection
      : "auto",
    editorWidth: isEditorWidth(settings.editorWidth)
      ? settings.editorWidth
      : "normal",
    customEditorWidthPx: inRange(settings.customEditorWidthPx, EDITOR_WIDTH_PX)
      ? settings.customEditorWidthPx
      : EDITOR_WIDTH_PX.default,
    sidebarWidthPx: inRange(settings.sidebarWidthPx, SIDEBAR_WIDTH_PX)
      ? settings.sidebarWidthPx
      : null,
    syncSidebar: settings.syncSidebar === true,
    interfaceZoom: inRange(settings.interfaceZoom, ZOOM)
      ? settings.interfaceZoom
      : ZOOM.default,
    customColorsLight: resolveColors(settings.customColorsLight),
    customColorsDark: resolveColors(settings.customColorsDark),
    defaultPageName: settings.defaultPageName || UNTITLED,
    ollamaModel: nonEmptyString(settings.ollamaModel)
      ? settings.ollamaModel
      : DEFAULT_OLLAMA_MODEL,
    archiveDays: isArchiveDays(settings.archiveDays)
      ? settings.archiveDays
      : DEFAULT_ARCHIVE_DAYS,
    pinnedPageIds: settings.pinnedPageIds ?? NO_PINS,
    pinnedAt: settings.pinnedAt ?? NO_PIN_DATES,
    pageOrder: settings.pageOrder ?? NO_ORDER,
    ignoredPatterns: settings.ignoredPatterns ?? null,
    gitEnabled: settings.gitEnabled ?? null,
  };
}

const APPEARANCE_KEYS = [
  "editorFont",
  "textDirection",
  "editorWidth",
  "customEditorWidthPx",
  "interfaceZoom",
  "sidebarWidthPx",
  "customColorsLight",
  "customColorsDark",
] as const satisfies readonly (keyof FrontendSettings & keyof AppSettings)[];

export const APPEARANCE_RESET: SettingsPatch = Object.fromEntries(
  APPEARANCE_KEYS.map((key) => [key, null]),
);

const DEFAULTS = resolveSettings({});

export function hasCustomAppearance(settings: AppSettings): boolean {
  return APPEARANCE_KEYS.some(
    (key) => JSON.stringify(settings[key]) !== JSON.stringify(DEFAULTS[key]),
  );
}
