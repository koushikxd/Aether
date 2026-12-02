import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { setTitleBarTheme } from "../services/system";
import { toast } from "sonner";
import {
  APPEARANCE_RESET,
  clamp,
  clampZoom,
  EDITOR_WIDTH_PX,
  SIDEBAR_WIDTH_PX,
  type EditorFont,
} from "../lib/settings";
import { errorMessage } from "../lib/errors";
import {
  THEME_COLOR_KEYS,
  type CustomColors,
  type EditorWidth,
  type FontFamily,
  type SettingsPatch,
  type TextDirection,
  type ThemeColorKey,
  type ThemeMode,
} from "../types/page";
import { useSettings } from "./SettingsContext";

const fontFamilyMap: Record<FontFamily, string> = {
  "system-sans":
    '"Geist Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  monospace:
    "'Geist Mono Variable', ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Monaco, 'Courier New', monospace",
};

const editorWidthMap: Record<Exclude<EditorWidth, "custom">, string> = {
  narrow: "36rem",
  normal: "48rem",
  wide: "64rem",
  full: "100%",
};

type ColorMode = "light" | "dark";

// Normalize any CSS color string (hex, rgb(), rgba(), hsl(), named) to an RGB
// triple by letting the browser parse it via getComputedStyle.
function parseCssColorToRgb(value: string): [number, number, number] | null {
  const probe = document.createElement("div");
  probe.style.color = value;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  document.body.removeChild(probe);
  const match = computed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

interface ThemeContextType {
  theme: ThemeMode;
  resolvedTheme: ColorMode;
  setTheme: (theme: ThemeMode) => void;
  editorFontSettings: EditorFont;
  setEditorFontSetting: <K extends keyof EditorFont>(
    key: K,
    value: EditorFont[K],
  ) => void;
  /** Resets every appearance setting: fonts, layout, zoom, sidebar width, colors. */
  resetAppearance: () => void;
  textDirection: TextDirection;
  setTextDirection: (dir: TextDirection) => void;
  editorWidth: EditorWidth;
  setEditorWidth: (width: EditorWidth) => void;
  interfaceZoom: number;
  /** Clamps to the zoom range in whole steps and returns the zoom set. */
  setInterfaceZoom: (
    zoomOrUpdater: number | ((prev: number) => number),
  ) => number;
  customEditorWidthPx: number;
  setCustomEditorWidthPx: (px: number) => void;
  /** Null when the sidebar has its default width. */
  sidebarWidthPx: number | null;
  /** Saves the width, clamped; null goes back to the default. */
  setSidebarWidthPx: (px: number | null) => void;
  /** Shows a width without saving it, as during a drag; null shows the saved one. */
  previewSidebarWidth: (px: number | null) => void;
  customColorsLight: CustomColors;
  customColorsDark: CustomColors;
  setCustomColor: (mode: ColorMode, key: ThemeColorKey, value: string) => void;
  resetCustomColor: (mode: ColorMode, key: ThemeColorKey) => void;
  resetAllCustomColors: (mode: ColorMode) => void;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}

function applyFontCSSVariables(fonts: EditorFont) {
  const root = document.documentElement;
  const baseSize = fonts.baseFontSize;

  root.style.setProperty(
    "--editor-font-family",
    fontFamilyMap[fonts.baseFontFamily],
  );
  root.style.setProperty("--editor-base-font-size", `${baseSize}px`);
  root.style.setProperty("--editor-bold-weight", String(fonts.boldWeight));
  root.style.setProperty("--editor-line-height", String(fonts.lineHeight));

  root.style.setProperty("--editor-h1-size", `${baseSize * 2.25}px`);
  root.style.setProperty("--editor-h2-size", `${baseSize * 1.75}px`);
  root.style.setProperty("--editor-h3-size", `${baseSize * 1.5}px`);
  root.style.setProperty("--editor-h4-size", `${baseSize * 1.25}px`);
  root.style.setProperty("--editor-h5-size", `${baseSize}px`);
  root.style.setProperty("--editor-h6-size", `${baseSize}px`);

  root.style.setProperty("--editor-paragraph-spacing", "0.875em");
}

function applyEditorWidth(width: EditorWidth, customWidthPx: number) {
  document.documentElement.style.setProperty(
    "--editor-max-width",
    width === "custom" ? `${customWidthPx}px` : editorWidthMap[width],
  );
}

// The one writer of --sidebar-width; App.css falls back to the default
function applySidebarWidth(px: number | null) {
  const root = document.documentElement;
  if (px === null) root.style.removeProperty("--sidebar-width");
  else root.style.setProperty("--sidebar-width", `${px}px`);
}

/**
 * Applies the appearance settings to the document (theme class, colors,
 * fonts, widths, zoom) and offers setters for them. The values live in
 * SettingsContext.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const { settings, current, update } = useSettings();
  const {
    themeMode: theme,
    editorFont: editorFontSettings,
    textDirection,
    editorWidth,
    interfaceZoom,
    customEditorWidthPx,
    sidebarWidthPx,
    customColorsLight,
    customColorsDark,
  } = settings;

  const [systemTheme, setSystemTheme] = useState<ColorMode>(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? "dark" : "light");
    };
    mediaQuery.addEventListener("change", handler);
    return () => mediaQuery.removeEventListener("change", handler);
  }, []);

  const resolvedTheme = theme === "system" ? systemTheme : theme;

  const save = useCallback(
    (patch: SettingsPatch) => {
      update(patch).catch((error: unknown) =>
        toast.error(
          errorMessage(error, "Could not save the setting. Try again."),
        ),
      );
    },
    [update],
  );

  // Layout effects, so the first paint already has them
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
  }, [resolvedTheme]);

  useLayoutEffect(() => {
    applyFontCSSVariables(editorFontSettings);
  }, [editorFontSettings]);

  useLayoutEffect(() => {
    applyEditorWidth(editorWidth, customEditorWidthPx);
  }, [editorWidth, customEditorWidthPx]);

  useLayoutEffect(() => {
    applySidebarWidth(sidebarWidthPx);
  }, [sidebarWidthPx]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add("zoom-no-transition");
    root.style.zoom = String(interfaceZoom);
    const raf = requestAnimationFrame(() => {
      root.classList.remove("zoom-no-transition");
    });
    return () => cancelAnimationFrame(raf);
  }, [interfaceZoom]);

  // Only overrides go on the element; App.css holds each mode's defaults
  useLayoutEffect(() => {
    const root = document.documentElement;
    const colors =
      resolvedTheme === "dark" ? customColorsDark : customColorsLight;
    for (const key of THEME_COLOR_KEYS) {
      const value = colors[key];
      if (value) root.style.setProperty(`--color-${key}`, value);
      else root.style.removeProperty(`--color-${key}`);
    }

    const caption = getComputedStyle(root).getPropertyValue(
      "--color-bg-secondary",
    );
    const rgb = parseCssColorToRgb(caption);
    if (rgb) {
      setTitleBarTheme(resolvedTheme === "dark", rgb).catch((error: unknown) =>
        console.error("Failed to color the title bar:", error),
      );
    }
  }, [resolvedTheme, customColorsLight, customColorsDark]);

  const setTheme = useCallback(
    (mode: ThemeMode) => save({ theme: { mode } }),
    [save],
  );

  const setEditorFontSetting = useCallback(
    <K extends keyof EditorFont>(key: K, value: EditorFont[K]) =>
      save({ editorFont: { ...current().editorFont, [key]: value } }),
    [save, current],
  );

  const resetAppearance = useCallback(() => save(APPEARANCE_RESET), [save]);

  const setTextDirection = useCallback(
    (dir: TextDirection) => save({ textDirection: dir }),
    [save],
  );

  const setEditorWidth = useCallback(
    (width: EditorWidth) => save({ editorWidth: width }),
    [save],
  );

  const setInterfaceZoom = useCallback(
    (zoomOrUpdater: number | ((prev: number) => number)) => {
      const prev = current().interfaceZoom;
      const zoom = clampZoom(
        typeof zoomOrUpdater === "function"
          ? zoomOrUpdater(prev)
          : zoomOrUpdater,
      );
      if (zoom !== prev) save({ interfaceZoom: zoom });
      return zoom;
    },
    [save, current],
  );

  const setCustomEditorWidthPx = useCallback(
    (px: number) =>
      save({
        editorWidth: "custom",
        customEditorWidthPx: Math.round(clamp(px, EDITOR_WIDTH_PX)),
      }),
    [save],
  );

  const setSidebarWidthPx = useCallback(
    (px: number | null) =>
      save({
        sidebarWidthPx:
          px === null ? null : Math.round(clamp(px, SIDEBAR_WIDTH_PX)),
      }),
    [save],
  );

  const previewSidebarWidth = useCallback(
    (px: number | null) => applySidebarWidth(px ?? current().sidebarWidthPx),
    [current],
  );

  // Each mode's colors are one settings field
  const setCustomColors = useCallback(
    (mode: ColorMode, colors: CustomColors) => {
      const value = Object.keys(colors).length === 0 ? null : colors;
      save(
        mode === "light"
          ? { customColorsLight: value }
          : { customColorsDark: value },
      );
    },
    [save],
  );

  const colorsOf = useCallback(
    (mode: ColorMode) =>
      mode === "light"
        ? current().customColorsLight
        : current().customColorsDark,
    [current],
  );

  const setCustomColor = useCallback(
    (mode: ColorMode, key: ThemeColorKey, value: string) =>
      setCustomColors(mode, { ...colorsOf(mode), [key]: value }),
    [colorsOf, setCustomColors],
  );

  const resetCustomColor = useCallback(
    (mode: ColorMode, key: ThemeColorKey) => {
      const colors = { ...colorsOf(mode) };
      delete colors[key];
      setCustomColors(mode, colors);
    },
    [colorsOf, setCustomColors],
  );

  const resetAllCustomColors = useCallback(
    (mode: ColorMode) => setCustomColors(mode, {}),
    [setCustomColors],
  );

  const value = useMemo<ThemeContextType>(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      editorFontSettings,
      setEditorFontSetting,
      resetAppearance,
      textDirection,
      setTextDirection,
      editorWidth,
      setEditorWidth,
      interfaceZoom,
      setInterfaceZoom,
      customEditorWidthPx,
      setCustomEditorWidthPx,
      sidebarWidthPx,
      setSidebarWidthPx,
      previewSidebarWidth,
      customColorsLight,
      customColorsDark,
      setCustomColor,
      resetCustomColor,
      resetAllCustomColors,
    }),
    [
      theme,
      resolvedTheme,
      setTheme,
      editorFontSettings,
      setEditorFontSetting,
      resetAppearance,
      textDirection,
      setTextDirection,
      editorWidth,
      setEditorWidth,
      interfaceZoom,
      setInterfaceZoom,
      customEditorWidthPx,
      setCustomEditorWidthPx,
      sidebarWidthPx,
      setSidebarWidthPx,
      previewSidebarWidth,
      customColorsLight,
      customColorsDark,
      setCustomColor,
      resetCustomColor,
      resetAllCustomColors,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
