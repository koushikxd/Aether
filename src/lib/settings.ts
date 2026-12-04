import { UNTITLED } from "./utils";
import type {
  CustomColors,
  EditorFontSettings,
  EditorWidth,
  PageOrder,
  Settings,
  SettingsPatch,
  TextDirection,
  ThemeColorKey,
  ThemeMode,
} from "../types/page";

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
  interfaceZoom: number;
  customColorsLight: CustomColors;
  customColorsDark: CustomColors;
  defaultPageName: string;
  ollamaModel: string;
  pinnedPageIds: string[];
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
  <T extends string>(...values: T[]) =>
  (value: unknown): value is T =>
    (values as readonly unknown[]).includes(value);

const isThemeMode = oneOf<ThemeMode>("light", "dark", "system");
const isTextDirection = oneOf<TextDirection>("auto", "ltr", "rtl");
const isEditorWidth = oneOf<EditorWidth>(
  "narrow",
  "normal",
  "wide",
  "full",
  "custom",
);

const NO_COLORS: CustomColors = {};
const NO_PINS: string[] = [];
const NO_ORDER: PageOrder = {};

export function resolveSettings(settings: Partial<Settings>): AppSettings {
  const font = settings.editorFont;
  const mode = settings.theme?.mode;
  return {
    themeMode: isThemeMode(mode) ? mode : "system",
    editorFont: font
      ? {
          baseFontFamily:
            font.baseFontFamily ?? DEFAULT_EDITOR_FONT.baseFontFamily,
          baseFontSize: font.baseFontSize ?? DEFAULT_EDITOR_FONT.baseFontSize,
          boldWeight: font.boldWeight ?? DEFAULT_EDITOR_FONT.boldWeight,
          lineHeight: font.lineHeight ?? DEFAULT_EDITOR_FONT.lineHeight,
        }
      : DEFAULT_EDITOR_FONT,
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
    interfaceZoom: inRange(settings.interfaceZoom, ZOOM)
      ? settings.interfaceZoom
      : ZOOM.default,
    customColorsLight: settings.customColorsLight ?? NO_COLORS,
    customColorsDark: settings.customColorsDark ?? NO_COLORS,
    defaultPageName: settings.defaultPageName || UNTITLED,
    ollamaModel: settings.ollamaModel || DEFAULT_OLLAMA_MODEL,
    pinnedPageIds: settings.pinnedPageIds ?? NO_PINS,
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
] as const satisfies readonly (keyof Settings & keyof AppSettings)[];

export const APPEARANCE_RESET: SettingsPatch = Object.fromEntries(
  APPEARANCE_KEYS.map((key) => [key, null]),
);

const DEFAULTS = resolveSettings({});

export function hasCustomAppearance(settings: AppSettings): boolean {
  return APPEARANCE_KEYS.some(
    (key) => JSON.stringify(settings[key]) !== JSON.stringify(DEFAULTS[key]),
  );
}
