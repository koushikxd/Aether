// Runs in the browser before the app (injected by tests/e2e/app.ts).
// Fakes the Tauri backend with an in-memory workspace.
import { Channel } from "@tauri-apps/api/core";
import { emit as emitEvent } from "@tauri-apps/api/event";
import type {
  CommitAuthor,
  GitResult,
  GitStatus,
} from "../../src/services/git";
import type { SearchResult, SubPageCounts } from "../../src/services/pages";
import type { BackendEvents } from "../../src/types/events";
import type {
  Page,
  PageInfo,
  PageMetadata,
  Settings,
} from "../../src/types/page";
import { isInside, leafOf, parentOf } from "../../src/lib/pageIds";
import { integrationsHandlers } from "./fake-integrations";
import { mergeHandlers } from "./fake-merge";
import { vaultHandlers } from "./fake-vault";
import {
  mockConvertFileSrc,
  mockIPC,
  mockWindows,
} from "@tauri-apps/api/mocks";

const WORKSPACE_ROOT = "/fake/workspace";

/** Emits a backend event with the payload the app expects for it. */
function emit<K extends keyof BackendEvents>(
  event: K,
  payload: BackendEvents[K],
): Promise<void> {
  return emitEvent(event, payload);
}

/** Relative path (with extension, `/` separators) to file content. */
export type FakeFiles = Record<string, string>;

export interface FakeCall {
  cmd: string;
  args: Record<string, unknown>;
}

export interface FakeBackend {
  files: FakeFiles;
  calls: FakeCall[];
  unhandled: string[];
  /** Path or paths the next file-picker dialog returns (null = cancelled). */
  pickedFile: string | string[] | null;
  /** Ends the pending `import_notion` call: writes the files, returns the summary. */
  finishNotionImport: ((files: FakeFiles, summary: unknown) => void) | null;
  /** Holds calls to `cmd` (a slow backend) until `release(cmd)` runs them in order. */
  hold: (cmd: string) => void;
  release: (cmd: string) => void;
  /** Answers only the most recent held call to `cmd`, ahead of earlier ones. */
  releaseLatest: (cmd: string) => void;
  /** Makes every later call to `cmd` reject with `message`, as a Rust Err(String) does. */
  fail: (cmd: string, message: string) => void;
  /** Undoes `fail`: later calls to `cmd` succeed again. */
  recover: (cmd: string) => void;
  emit: (event: string, payload: unknown) => Promise<void>;
  /** Birth time `get_page_info` reports for every page (null = the platform has none). */
  pageCreated: number | null;
  /** Ms `move_page` takes after the watcher reports the move (0 = no report). */
  moveLag: number;
  /** Writes a file as another program would, and reports it like the watcher. */
  writeExternally: (path: string, content: string) => Promise<void>;
  /** The remote's token in the device's key store (null = none saved). */
  gitToken: string | null;
  /** The commit author `git_get_author` reports. */
  gitAuthor: CommitAuthor | null;
  /**
   * Presses Android's system Back. Returns false when the app registered no
   * handler, so Android would close it.
   */
  pressBack: () => boolean;
}

declare global {
  interface Window {
    aetherFakeSeed?: FakeFiles;
    aetherFake?: FakeBackend;
    /** Use Windows display URLs (`http://asset.localhost/...`), which a test can serve. */
    aetherFakeWindowsUrls?: boolean;
    /** No workspace chosen yet, as on first launch. */
    aetherFakeNoWorkspace?: boolean;
  }
}

type Args = Record<string, unknown>;
type Handler = (args: Args) => unknown;

const SETTINGS_PATH = ".aether/settings.json";
const DEFAULT_IGNORED_DIRS = [
  "node_modules",
  ".next",
  ".nuxt",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  "__pycache__",
  ".venv",
  "venv",
  ".cache",
  "coverage",
  ".svn",
  ".hg",
  "bower_components",
  ".turbo",
  ".parcel-cache",
];
// paths.rs reserved dirs, which no case of the name escapes.
const RESERVED_DIRS = new Set([
  ".git",
  ".aether",
  ".obsidian",
  ".trash",
  "assets",
]);

/** Mirrors is_hidden_dir with the workspace's ignored dirs. */
function isHiddenDir(name: string): boolean {
  const ignored = readSettings().ignoredPatterns ?? DEFAULT_IGNORED_DIRS;
  return RESERVED_DIRS.has(name.toLowerCase()) || ignored.includes(name);
}
// Rust `Settings::default()` serialized: every Option is null. Typed as the
// app's Settings, so a field added there must be added here.
const DEFAULT_SETTINGS: Settings = {
  theme: { mode: "system" },
  editorFont: null,
  gitEnabled: null,
  pinnedPageIds: null,
  pageOrder: null,
  textDirection: null,
  editorWidth: null,
  defaultPageName: null,
  interfaceZoom: null,
  customEditorWidthPx: null,
  sidebarWidthPx: null,
  ollamaModel: null,
  ignoredPatterns: null,
  customColorsLight: null,
  customColorsDark: null,
};

const files: FakeFiles = { ...window.aetherFakeSeed };
// Any folder opened holds `files`; file paths stay under WORKSPACE_ROOT.
let workspace: string | null = window.aetherFakeNoWorkspace
  ? null
  : WORKSPACE_ROOT;
const modified = new Map<string, number>();
const calls: FakeCall[] = [];
const unhandled: string[] = [];
let clock = Math.floor(Date.now() / 1000);
/** When the seeded files were written: older than any save in the test. */
const seededAt = clock;

function writeFile(path: string, content: string) {
  files[path] = content;
  modified.set(path, (clock += 1));
}

function isArgs(value: unknown): value is Args {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof ArrayBuffer) &&
    !ArrayBuffer.isView(value)
  );
}

function asArgs(value: unknown): Args {
  if (value === undefined) return {};
  if (isArgs(value)) return value;
  throw new Error("[fake-backend] expected object args");
}

function str(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== "string") {
    throw new Error(`[fake-backend] arg "${key}" must be a string`);
  }
  return value;
}

function optStr(args: Args, key: string): string | null {
  const value = args[key];
  return value === undefined || value === null ? null : str(args, key);
}

function isPageFile(path: string): boolean {
  const dirs = path.split("/").slice(0, -1);
  return path.endsWith(".md") && !dirs.some(isHiddenDir);
}

function stripFrontmatter(content: string): string {
  const match = /^\s*---[\s\S]*?\n---\r?\n?/.exec(content);
  return match ? content.slice(match[0].length) : content;
}

// Mirrors extract_title in src-tauri/src/pages/text.rs.
function extractTitle(content: string): string {
  for (const line of stripFrontmatter(content).split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("# ") && trimmed.slice(2).trim()) {
      return trimmed.slice(2).trim();
    }
    if (trimmed) return trimmed.slice(0, 50);
  }
  return "Untitled";
}

// unwrap_pairs in src-tauri/src/pages/text.rs: each `marker`...`marker` pair
// becomes what it encloses; with `nonEmpty`, an adjacent pair ends the search.
function unwrapPairs(text: string, marker: string, nonEmpty: boolean) {
  let result = text;
  for (;;) {
    const start = result.indexOf(marker);
    const end = result.indexOf(marker, start + marker.length);
    if (start < 0 || end < 0) return result;
    if (nonEmpty && end === start + marker.length) return result;
    result =
      result.slice(0, start) +
      result.slice(start + marker.length, end) +
      result.slice(end + marker.length);
  }
}

// display_title in src-tauri/src/pages/text.rs, step for step (strip_markdown,
// then "Untitled").
function displayTitle(title: string): string {
  let result = title.trimStart().startsWith("#")
    ? title.trimStart().replace(/^#+/, "").trimStart()
    : title;
  for (const marker of ["~~", "**", "__", "`"]) {
    result = unwrapPairs(result, marker, false);
  }
  result = result
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  result = unwrapPairs(result, "*", true);
  result = unwrapPairs(result, "_", true);
  result = result
    .replace(/- \[[ xX]\] /g, "")
    .replace(/^(\s*[-+*]|\s*\d+\.)\s+/, "")
    .replace(/&nbsp;|\u00A0/g, " ")
    .replace(/\u200B/g, "")
    .trim();
  return result || "Untitled";
}

// Simplified generate_preview: first non-empty line after the title.
function generatePreview(content: string): string {
  const lines = stripFrontmatter(content).split("\n").slice(1);
  const line = lines.find((l) => l.trim()) ?? "";
  return line
    .trim()
    .replace(/^#+\s*|[*_`~]/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .slice(0, 100);
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .replace(/[\u00A0\uFEFF]/g, "")
    .replace(/[/\\:*?"<>|]/g, "-")
    .trim();
  return cleaned || "Untitled";
}

// Mirrors bare_page_dir: a visible folder with no page file of its own.
function isBarePage(id: string): boolean {
  const leaf = leafOf(id);
  return (
    !(`${id}.md` in files) &&
    !leaf.startsWith(".") &&
    !isHiddenDir(leaf) &&
    hasFolder(id)
  );
}

// bare_page_markdown: what a bare page reads as until its file exists.
function bareMarkdown(id: string): string {
  return `# ${leafOf(id)}\n`;
}

function metadata(id: string): PageMetadata {
  const path = `${id}.md`;
  if (isBarePage(id)) {
    // Rust gives the folder's mtime; the newest file under it stands in.
    const times = Object.keys(files)
      .filter((p) => p.startsWith(`${id}/`))
      .map((p) => modified.get(p) ?? seededAt);
    return {
      id,
      title: leafOf(id),
      preview: "",
      modified: Math.max(...times),
    };
  }
  const content = files[path];
  return {
    id,
    title: displayTitle(extractTitle(content)),
    preview: generatePreview(content),
    modified: modified.get(path) ?? seededAt,
  };
}

function page(id: string): Page {
  const path = `${id}.md`;
  return {
    ...metadata(id),
    content: files[path] ?? bareMarkdown(id),
    path: `${WORKSPACE_ROOT}/${path}`,
  };
}

// Mirrors create_bare_page_file, for actions that need the page's file.
function createBarePageFile(id: string) {
  if (isBarePage(id)) writeFile(`${id}.md`, bareMarkdown(id));
}

type Check = (value: unknown) => boolean;
const optional =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const isString: Check = (value) => typeof value === "string";
const isNumber: Check = (value) => typeof value === "number";
const isU32: Check = (value) =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 0xffffffff;
const isStringList: Check = (value) =>
  Array.isArray(value) && value.every(isString);
const isStringMap: Check = (value) =>
  isArgs(value) && Object.values(value).every(isString);
// A serde struct: a missing field defaults, an unknown one is ignored.
const struct =
  (fields: Record<string, Check>): Check =>
  (value) =>
    isArgs(value) &&
    Object.entries(fields).every(
      ([key, check]) => !(key in value) || check(value[key]),
    );

// The types of Rust's Settings fields. Only an Option field may be null.
const SETTINGS_FIELDS: Record<keyof Settings, Check> = {
  theme: struct({ mode: isString }),
  editorFont: optional(
    struct({
      baseFontFamily: optional(isString),
      baseFontSize: optional(isNumber),
      boldWeight: optional(Number.isInteger),
      lineHeight: optional(isNumber),
    }),
  ),
  gitEnabled: optional((value) => typeof value === "boolean"),
  pinnedPageIds: optional(isStringList),
  pageOrder: optional(
    (value) => isArgs(value) && Object.values(value).every(isU32),
  ),
  textDirection: optional((value) =>
    ["auto", "ltr", "rtl"].includes(String(value)),
  ),
  editorWidth: optional(isString),
  customEditorWidthPx: optional(isU32),
  sidebarWidthPx: optional(isU32),
  defaultPageName: optional(isString),
  interfaceZoom: optional(isNumber),
  ollamaModel: optional(isString),
  ignoredPatterns: optional(isStringList),
  customColorsLight: optional(isStringMap),
  customColorsDark: optional(isStringMap),
};

/**
 * Mirrors serde's parse of Settings: a missing field takes its default, and
 * a mistyped one fails the whole parse. Unknown keys are kept.
 */
function parseSettings(stored: unknown): Settings | { invalid: string } {
  if (!isArgs(stored)) return { invalid: "expected an object" };
  for (const [key, check] of Object.entries(SETTINGS_FIELDS)) {
    if (key in stored && !check(stored[key])) {
      return { invalid: `invalid value for "${key}"` };
    }
  }
  const font = isArgs(stored.editorFont) ? stored.editorFont : null;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    theme: { ...DEFAULT_SETTINGS.theme, ...asArgs(stored.theme) },
    editorFont: font && {
      baseFontFamily: null,
      baseFontSize: null,
      boldWeight: null,
      lineHeight: null,
      ...font,
    },
  };
}

/** Mirrors settings::load_for_update: refuses a file that does not parse. */
function settingsForUpdate(): Settings {
  const raw = files[SETTINGS_PATH];
  if (raw === undefined) return structuredClone(DEFAULT_SETTINGS);
  let parsed: ReturnType<typeof parseSettings>;
  try {
    parsed = parseSettings(JSON.parse(raw));
  } catch (error) {
    parsed = { invalid: String(error) };
  }
  if ("invalid" in parsed) {
    // Commands reject with a string, as Tauri does for Err(String)
    throw `Aether cannot read .aether/settings.json (${parsed.invalid}). Fix or delete that file, then try again.`;
  }
  return parsed;
}

/** Mirrors settings::load: the defaults while the file does not parse. */
function readSettings(): Settings {
  try {
    return settingsForUpdate();
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

function writeSettings(settings: Settings) {
  writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2));
}

/** Mirrors settings::update: writes only when `change` changed something. */
function updateSettings(change: (settings: Settings) => Settings): Settings {
  const before = settingsForUpdate();
  const after = change(structuredClone(before));
  if (JSON.stringify(after) !== JSON.stringify(before)) writeSettings(after);
  return after;
}

// Mirrors patch_settings: only the fields in the patch change.
function patchSettings(args: Args): Settings {
  return updateSettings((settings) => {
    const patched = parseSettings({ ...settings, ...asArgs(args.patch) });
    if ("invalid" in patched) {
      throw `Those settings are not valid: ${patched.invalid}`;
    }
    return patched;
  });
}

// Mirrors set_page_pinned: a new pin goes last, and pinning a pinned page
// keeps it where it is.
function setPagePinned(args: Args): Settings {
  const id = str(args, "id");
  return updateSettings((settings) => {
    let pinned = settings.pinnedPageIds ?? [];
    if (args.pinned !== true) pinned = pinned.filter((pin) => pin !== id);
    else if (!pinned.includes(id)) pinned = [...pinned, id];
    return { ...settings, pinnedPageIds: pinned };
  });
}

// Mirrors set_page_order: ranks `ids`, one level's pages, in that order.
function setPageOrder(args: Args): Settings {
  const ids: unknown = args.ids;
  if (
    !Array.isArray(ids) ||
    !ids.every((id): id is string => typeof id === "string")
  ) {
    throw new Error('[fake-backend] arg "ids" must be a list of strings');
  }
  return updateSettings((settings) => {
    const pageOrder = { ...settings.pageOrder };
    ids.forEach((id, rank) => (pageOrder[id] = rank));
    return { ...settings, pageOrder };
  });
}

// IMAGE_EXTENSIONS in commands/assets.rs.
const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "svg",
  "bmp",
  "tiff",
  "tif",
  "ico",
  "avif",
]);
// Leading bytes per type, as sniffed by image_extension in commands/assets.rs.
const IMAGE_SIGNATURES: [string, string][] = [
  ["\x89PNG", "png"],
  ["\xff\xd8\xff", "jpg"],
  ["GIF8", "gif"],
  ["BM", "bmp"],
  ["II*\0", "tiff"],
  ["MM\0*", "tiff"],
];

// `assets/<stem>.<ext>`, adding `-N` to the stem while the name is taken.
function freeAssetPath(stem: string, ext: string): string {
  let path = `assets/${stem}.${ext}`;
  for (let n = 1; path in files; n += 1) path = `assets/${stem}-${n}.${ext}`;
  return path;
}

function copyImageToAssets(args: Args): Promise<string> | string {
  const name = str(args, "sourcePath").split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  const ext = name.slice(dot + 1);
  if (dot <= 0 || !IMAGE_EXTENSIONS.has(ext.toLowerCase())) {
    return Promise.reject("Only image files can be copied to assets");
  }
  const path = freeAssetPath(sanitizeFilename(name.slice(0, dot)), ext);
  writeFile(path, `copied from ${str(args, "sourcePath")}`);
  return path;
}

// Mirrors copy_file_to_assets: any file, by its sanitized name. Paths outside
// the workspace are files unless they end in a separator.
function copyFileToAssets(args: Args): Promise<never> | string {
  const source = str(args, "sourcePath");
  const prefix = `${WORKSPACE_ROOT}/`;
  if (
    /[\\/]$/.test(source) ||
    (source.startsWith(prefix) && hasFolder(source.slice(prefix.length)))
  ) {
    return Promise.reject("Only files can be attached");
  }
  const name = source.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  const [stem, ext] =
    dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let path = `assets/${sanitizeFilename(stem)}${ext}`;
  for (let n = 1; path in files; n += 1) {
    path = `assets/${sanitizeFilename(stem)}-${n}${ext}`;
  }
  writeFile(path, `copied from ${source}`);
  return path;
}

/** Mirrors asset_file: the `path` arg as a file in the workspace's assets/, or null. */
function assetFile(args: Args): string | null {
  const prefix = `${WORKSPACE_ROOT}/`;
  const path = str(args, "path");
  const rel = path.startsWith(prefix) ? path.slice(prefix.length) : "";
  return rel.startsWith("assets/") && rel in files ? rel : null;
}

function getAssetSize(args: Args): Promise<number> | number {
  const rel = assetFile(args);
  if (!rel) return Promise.reject("Not a file in the assets folder");
  return files[rel].length;
}

// commands/assets.rs EXECUTABLE_EXTENSIONS.
const EXECUTABLE_EXTENSIONS = new Set(
  "exe com bat cmd msi msp scr pif cpl hta lnk url reg vbs vbe js jse wsf wsh ps1 psm1 jar app command tool terminal workflow action pkg mpkg sh bash zsh csh ksh fish py pyw pl rb desktop appimage run".split(
    " ",
  ),
);

// Mirrors openable_asset.
function openAsset(args: Args): Promise<never> | null {
  const rel = assetFile(args);
  if (!rel) return Promise.reject("Not a file in the assets folder");
  const name = leafOf(rel);
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return EXECUTABLE_EXTENSIONS.has(ext)
    ? Promise.reject(
        "Aether won't open executable files. Open it from your file manager instead.",
      )
    : null;
}

function saveClipboardImage(args: Args): Promise<string> | string {
  const bytes = atob(str(args, "base64Data"));
  const webp = bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP";
  const ext = webp
    ? "webp"
    : IMAGE_SIGNATURES.find(([magic]) => bytes.startsWith(magic))?.[1];
  if (!ext) {
    return Promise.reject(
      "Could not paste this image: Aether reads only PNG, JPEG, GIF, WebP, BMP, and TIFF. Paste one of those instead.",
    );
  }
  const path = freeAssetPath(
    `screenshot-${Math.floor(Date.now() / 1000)}`,
    ext,
  );
  writeFile(path, str(args, "base64Data"));
  return path;
}

type Move = [from: string, to: string];

function relocate(path: string, from: string, to: string): string | null {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : null;
}

function parentDir(path: string): string[] {
  return path.split("/").slice(0, -1);
}

function resolve(dir: string[], relative: string): string | null {
  const out = [...dir];
  for (const part of relative.split("/")) {
    if (part === "..") {
      if (!out.pop()) return null;
    } else if (part && part !== ".") {
      out.push(part);
    }
  }
  return out.join("/");
}

function relativeTo(dir: string[], target: string): string {
  const parts = target.split("/");
  let shared = 0;
  while (shared < dir.length && shared < parts.length - 1) {
    if (dir[shared] !== parts[shared]) break;
    shared += 1;
  }
  return [...dir.slice(shared).map(() => ".."), ...parts.slice(shared)]
    .join("/")
    .replace(/[\s%<>()#?]/g, encodeURIComponent);
}

// relink_pages in src-tauri/src/relink.rs, without its code-block,
// angle-bracket, reference-definition, and single-quoted src handling:
// re-points relative links after files moved.
function relink(moves: Move[]) {
  const moved = (path: string, back = false) =>
    moves
      .map(([from, to]) =>
        back ? relocate(path, to, from) : relocate(path, from, to),
      )
      .find((p) => p !== null) ?? path;
  for (const path of Object.keys(files).filter(isPageFile)) {
    const oldDir = parentDir(moved(path, true));
    const newDir = parentDir(path);
    const content = files[path].replace(
      /(\]\(|src=")([^\s)"]+)/g,
      (match, lead: string, dest: string) => {
        const hash = dest.indexOf("#");
        const link = hash < 0 ? dest : dest.slice(0, hash);
        if (!link || /^(?:[a-z][a-z\d+.-]*:|\/)/i.test(link)) return match;
        const target = resolve(oldDir, decodeURIComponent(link));
        if (target === null) return match;
        const next = moved(target);
        if (next === target && oldDir.join("/") === newDir.join("/")) {
          return match;
        }
        const fragment = hash < 0 ? "" : dest.slice(hash);
        return `${lead}${relativeTo(newDir, next)}${fragment}`;
      },
    );
    if (content !== files[path]) writeFile(path, content);
  }
}

// Folders exist only through the files in them, so an emptied sub-page
// folder disappears on its own (Rust removes it explicitly).
function hasFolder(path: string): boolean {
  return Object.keys(files).some((p) => p.startsWith(`${path}/`));
}

/** Mirrors name_taken: a page's file or its folder exists, or its name is a hidden folder's. */
function nameTaken(id: string): boolean {
  return `${id}.md` in files || hasFolder(id) || isHiddenDir(leafOf(id));
}

/** Moves a file, or every file under a folder, keeping modified times. */
function moveFiles(from: string, to: string) {
  for (const path of Object.keys(files)) {
    const next = relocate(path, from, to);
    if (next === null) continue;
    files[next] = files[path];
    modified.set(next, modified.get(path) ?? seededAt);
    delete files[path];
  }
}

// settings::follow_moves: pinned ids and ranks follow their pages, and a page
// that changed parent loses its rank. A settings file that does not parse is
// left alone, as Rust logs and goes on.
function followPins(moves: Move[]) {
  const follow = (id: string) => {
    const path = moves
      .map(([from, to]) => relocate(`${id}.md`, from, to))
      .find((p) => p !== null);
    return path ? path.slice(0, -3) : id;
  };
  const followRank = ([id, rank]: [string, number]): [string, number][] => {
    const moved = follow(id);
    const parent = parentOf(id);
    const kept = parent
      ? follow(parent) === parentOf(moved)
      : parentOf(moved) === "";
    return kept ? [[moved, rank]] : [];
  };
  try {
    updateSettings((settings) => ({
      ...settings,
      pinnedPageIds: settings.pinnedPageIds?.map(follow) ?? null,
      pageOrder: settings.pageOrder
        ? Object.fromEntries(
            Object.entries(settings.pageOrder).flatMap(followRank),
          )
        : null,
    }));
  } catch {
    // Pins stay as they were
  }
}

// Mirrors move_page: keeps the leaf name, takes the sub-page folder along,
// follows pins, rewrites links.
function movePage(args: Args): Promise<string> | string {
  const id = str(args, "id");
  const target = str(args, "parentId");
  const leaf = id.split("/").pop() ?? id;
  const newId = target ? `${target}/${leaf}` : leaf;
  if (!(`${id}.md` in files) && !isBarePage(id)) {
    return Promise.reject("Page not found. It may have been moved or deleted.");
  }
  if (newId === id) return id;
  if (target === id || target.startsWith(`${id}/`)) {
    return Promise.reject(
      "A page can't move into its own sub-pages. Pick a different destination.",
    );
  }
  const subPages = hasFolder(id);
  if (`${newId}.md` in files || (subPages && hasFolder(newId))) {
    return Promise.reject(
      "A page with that name is already there. Rename this page, then move it again.",
    );
  }
  createBarePageFile(id);
  const moves: Move[] = [[`${id}.md`, `${newId}.md`]];
  if (subPages) moves.push([id, newId]);
  moves.forEach(([from, to]) => moveFiles(from, to));
  followPins(moves);
  relink(moves);
  if (!fake.moveLag) return newId;
  // The real watcher reports the rename at once, while relinking still runs
  return emit("file-change", { changedIds: [id, newId] }).then(
    () => new Promise((done) => setTimeout(() => done(newId), fake.moveLag)),
  );
}

// Mirrors save_page: the file is named after the H1 and renamed, with its
// sub-page folder, when it changes.
function savePage(args: Args): Page {
  const id = optStr(args, "id");
  const content = str(args, "content");
  const leaf = sanitizeFilename(extractTitle(content));
  const prefix = id && parentOf(id) ? `${parentOf(id)}/` : "";
  const subPages = id !== null && hasFolder(id);
  let newId = `${prefix}${leaf}`;
  for (let n = 1; newId !== id && nameTaken(newId); n += 1) {
    newId = `${prefix}${leaf}-${n}`;
  }
  writeFile(`${newId}.md`, content);
  if (id && id !== newId) {
    delete files[`${id}.md`];
    const moves: Move[] = [[`${id}.md`, `${newId}.md`]];
    if (subPages) {
      moveFiles(id, newId);
      moves.push([id, newId]);
    }
    followPins(moves);
    relink(moves);
  }
  // The watcher reports the app's own saves too. Only the git fake's specs
  // wait for that report, so the others keep the timing they were written for.
  if (window.aetherFakeConflicts) {
    void emit("file-change", { changedIds: [newId] });
  }
  return page(newId);
}

// Mirrors create_page with the default "Untitled" name template, which leaves
// the title empty for the editor to show as a placeholder.
function createPage(args: Args): Page {
  const folder = optStr(args, "parentId");
  const hidden = folder?.split("/").find(isHiddenDir);
  if (hidden) {
    // Commands reject with a string, as Tauri does for Err(String)
    throw `The sidebar hides pages in a folder named "${hidden}". Rename the page first.`;
  }
  const base = folder ? `${folder}/Untitled` : "Untitled";
  let id = base;
  for (let n = 1; nameTaken(id); n += 1) id = `${base}-${n}`;
  writeFile(`${id}.md`, "");
  return page(id);
}

// Mirrors delete_page: a page takes its sub-page folder, and their pins and
// ranks, with it.
function deletePage(args: Args): null {
  const id = str(args, "id");
  delete files[`${id}.md`];
  for (const path of Object.keys(files)) {
    if (path.startsWith(`${id}/`)) delete files[path];
  }
  try {
    updateSettings((settings) => ({
      ...settings,
      pinnedPageIds:
        settings.pinnedPageIds?.filter((pin) => !isInside(pin, id)) ?? null,
      pageOrder: settings.pageOrder
        ? Object.fromEntries(
            Object.entries(settings.pageOrder).filter(
              ([pageId]) => !isInside(pageId, id),
            ),
          )
        : null,
    }));
  } catch {
    // As settings::forget_deleted's failure: logged, and the delete stands
  }
  return null;
}

// Mirrors duplicate_page: a copy next to the page, named like a save, with
// " (Copy)" after an H1 title. Sub-pages are not copied.
function duplicatePage(args: Args): Promise<PageMetadata> | PageMetadata {
  const id = str(args, "id");
  if (!(`${id}.md` in files) && !isBarePage(id)) {
    return Promise.reject("Page not found. It may have been moved or deleted.");
  }
  const content = page(id).content;
  const body = stripFrontmatter(content);
  const lines = body.split("\n");
  const at = lines.findIndex((line) => line.trim());
  if (at >= 0 && /^# \S/.test(lines[at].trim())) {
    lines[at] = `# ${extractTitle(content)} (Copy)`;
  }
  const copy =
    content.slice(0, content.length - body.length) + lines.join("\n");
  const created = createPage({ parentId: parentOf(id) || null });
  return metadata(savePage({ id: created.id, content: copy }).id);
}

// Mirrors sub_page_counts: what deletePage takes along besides the page.
function subPageCounts(args: Args): SubPageCounts {
  const id = str(args, "id");
  const counts = { subPages: 0, otherFiles: 0 };
  if (isHiddenDir(leafOf(id))) return counts;
  for (const path of Object.keys(files)) {
    if (!path.startsWith(`${id}/`)) continue;
    if (isPageFile(path)) counts.subPages += 1;
    else counts.otherFiles += 1;
  }
  return counts;
}

// Case-insensitive substring match over each line, title line included (the
// Rust phrase matching has its own tests). `preview` is the first matching line.
function searchPages(args: Args): SearchResult[] {
  const query = str(args, "query").trim().toLowerCase();
  return Object.keys(files)
    .filter(isPageFile)
    .flatMap((path) => {
      const lines = stripFrontmatter(files[path]).split("\n");
      const line = lines.find((l) => l.toLowerCase().includes(query));
      if (line === undefined) return [];
      const meta = metadata(path.slice(0, -3));
      return [{ ...meta, preview: line.trim(), score: 1 }];
    });
}

// Calls waiting on a held command, run in order on release.
const held = new Map<string, (() => void)[]>();
const failing = new Map<string, string>();
// The handler `onBackButtonPress` registered, as Tauri's app plugin keeps it
let backHandler: Channel | null = null;

const fake: FakeBackend = {
  files,
  calls,
  unhandled,
  pickedFile: null,
  finishNotionImport: null,
  hold: (cmd) => {
    held.set(cmd, held.get(cmd) ?? []);
  },
  release: (cmd) => {
    const waiting = held.get(cmd) ?? [];
    held.delete(cmd);
    waiting.forEach((run) => run());
  },
  releaseLatest: (cmd) => {
    held.get(cmd)?.pop()?.();
  },
  fail: (cmd, message) => {
    failing.set(cmd, message);
  },
  recover: (cmd) => {
    failing.delete(cmd);
  },
  emit: emitEvent,
  // 2026-03-15 12:00 UTC: the same calendar day in every time zone.
  pageCreated: 1773576000,
  moveLag: 0,
  writeExternally: (path, content) => {
    writeFile(path, content);
    return path === SETTINGS_PATH
      ? emit("settings-changed", null)
      : emit("file-change", { changedIds: [path.replace(/\.md$/, "")] });
  },
  gitToken: null,
  gitAuthor: null,
  pressBack: () => {
    if (!backHandler) return false;
    // OnBackButtonPressPayload; the webview has no history of its own
    backHandler.onmessage({ canGoBack: false });
    return true;
  },
};

// Mirrors paths::scan: page files, then bare pages.
function pageIds(): string[] {
  const folders = new Set<string>();
  for (const path of Object.keys(files)) {
    const dirs = parentDir(path);
    const hidden = dirs.findIndex(isHiddenDir);
    const visible = hidden < 0 ? dirs : dirs.slice(0, hidden);
    visible.forEach((_, i) => folders.add(visible.slice(0, i + 1).join("/")));
  }
  return [
    ...Object.keys(files)
      .filter(isPageFile)
      .map((path) => path.slice(0, -3)),
    ...[...folders].filter(isBarePage),
  ];
}

const context = {
  files,
  writeFile,
  createBarePageFile,
  readSettings,
  settingsForUpdate,
  pageIds,
};

const handlers: Record<string, Handler> = {
  get_workspace: () => workspace,
  set_workspace: (args) => {
    workspace = str(args, "path");
  },
  list_pages: () => pageIds().map(metadata),
  read_page: (args) => {
    const id = str(args, "id");
    if (!(`${id}.md` in files) && !isBarePage(id)) {
      return Promise.reject(
        "Page not found. It may have been moved or deleted.",
      );
    }
    return page(id);
  },
  // Mirrors pages::on_disk: the page's file, or a bare page's folder.
  page_path: (args) => {
    const id = str(args, "id");
    if (`${id}.md` in files) return `${WORKSPACE_ROOT}/${id}.md`;
    if (isBarePage(id)) return `${WORKSPACE_ROOT}/${id}`;
    return Promise.reject("Page not found. It may have been moved or deleted.");
  },
  get_page_info: (args): Promise<never> | PageInfo => {
    const id = str(args, "id");
    if (!(`${id}.md` in files) && !isBarePage(id)) {
      return Promise.reject(
        "Page not found. It may have been moved or deleted.",
      );
    }
    return { created: fake.pageCreated };
  },
  save_page: savePage,
  search_pages: searchPages,
  create_page: createPage,
  delete_page: deletePage,
  sub_page_counts: subPageCounts,
  move_page: movePage,
  // With no workspace, Rust's Settings::default().
  get_settings: () =>
    workspace === null ? structuredClone(DEFAULT_SETTINGS) : readSettings(),
  patch_settings: patchSettings,
  set_page_pinned: setPagePinned,
  set_page_order: setPageOrder,
  duplicate_page: duplicatePage,
  git_is_available: () => false,
  // Mirrors git_is_enabled: the setting, else whether the workspace is a repo (it is not).
  git_is_enabled: () => readSettings().gitEnabled ?? false,
  // git::GitStatus::default(): the workspace is not a repository.
  git_get_status: (): GitStatus => ({
    isRepo: false,
    hasRemote: false,
    hasUpstream: false,
    remoteUrl: null,
    changedCount: 0,
    aheadCount: 0,
    behindCount: 0,
    currentBranch: null,
  }),
  // GitContext fetches every 60 s while the workspace has a remote, which
  // only the merge and vault fakes give it. git::fetch's success, GitResult.
  git_fetch: (): GitResult => ({
    message: "Fetched successfully",
    error: null,
  }),
  set_title_bar_theme: () => null,
  // Settings page. Template tags are not expanded.
  get_default_ignored_patterns: () => DEFAULT_IGNORED_DIRS,
  rebuild_search_index: () => null,
  preview_page_name: (args) => sanitizeFilename(str(args, "template")),
  copy_to_clipboard: () => null,
  // Mirrors open_url_safe's scheme allowlist.
  open_url_safe: (args) => {
    const url = str(args, "url");
    if (/^(https?|mailto):/i.test(url)) return null;
    const scheme = url.split(":")[0];
    return Promise.reject(
      `URL scheme '${scheme}' is not allowed. Only http, https, and mailto are permitted.`,
    );
  },
  copy_image_to_assets: copyImageToAssets,
  save_clipboard_image: saveClipboardImage,
  copy_file_to_assets: copyFileToAssets,
  get_asset_size: getAssetSize,
  open_asset: openAsset,
  "plugin:dialog|open": () => fake.pickedFile,
  // The user accepts the suggested file name on the Desktop.
  "plugin:dialog|save": (args) =>
    `/Users/me/Desktop/${str(asArgs(args.options), "defaultPath")}`,
  // Writes outside the workspace (exports); the call log is the record.
  write_file: () => null,
  export_page_zip: () => null,
  export_workspace_zip: () => null,
  import_zip: () => 3,
  // Pending until the test calls finishNotionImport; the test emits progress.
  import_notion: () =>
    new Promise((finish) => {
      fake.finishNotionImport = (imported, summary) => {
        for (const [path, content] of Object.entries(imported)) {
          writeFile(path, content);
        }
        finish(summary);
      };
    }),
  // read_asset_base64 without its image-only check: any file in the workspace,
  // by its relative path.
  read_asset_base64: (args) => {
    const path = str(args, "path");
    return path in files
      ? btoa(files[path])
      : Promise.reject(`Could not read ${path}`);
  },
  "plugin:updater|check": () => null,
  // The downloaded bytes' resource id, which install takes back
  "plugin:updater|download": () => 2,
  "plugin:updater|install": () => null,
  // The relaunch after an update; the call log is the record.
  "plugin:process|restart": () => null,
  // The phone's update check compares GitHub's latest release with this
  "plugin:app|version": () => "1.0.1",
  // Cmd+W on the last tab; the call log is the record.
  "plugin:window|close": () => null,
  // Android's mobile setup. The clone lands in the folder every open shows,
  // holding the seeded files; the app opens it with set_workspace.
  git_clone_workspace: (args) => {
    str(args, "url");
    fake.gitToken = str(args, "token");
    fake.gitAuthor = {
      name: str(args, "authorName"),
      email: str(args, "authorEmail"),
    };
    return WORKSPACE_ROOT;
  },
  git_has_token: () => fake.gitToken !== null,
  git_set_token: (args) => {
    fake.gitToken = str(args, "token");
    return null;
  },
  git_remove_token: () => {
    fake.gitToken = null;
    return null;
  },
  git_get_author: () => fake.gitAuthor,
  git_set_author: (args) => {
    fake.gitAuthor = { name: str(args, "name"), email: str(args, "email") };
    return null;
  },
  // Rust refuses while changes are unpushed; a test makes it refuse with app.fail.
  remove_workspace: () => {
    workspace = null;
    return null;
  },
  "plugin:app|register_listener": (args) => {
    if (args.event === "back-button" && args.handler instanceof Channel) {
      backHandler = args.handler;
    }
    return null;
  },
  "plugin:app|remove_listener": (args) => {
    if (args.channelId === backHandler?.id) backHandler = null;
    return null;
  },
  ...vaultHandlers(context),
  ...mergeHandlers(context),
  ...integrationsHandlers(),
};

// The commands that run with no workspace open. The rest reject, as
// require_workspace does.
const WORKSPACE_FREE = new Set([
  "get_workspace",
  "set_workspace",
  "git_clone_workspace",
  "get_settings",
  "git_is_available",
  "set_title_bar_theme",
  "get_default_ignored_patterns",
  "preview_page_name",
  "copy_to_clipboard",
  "open_url_safe",
  "write_file",
  "ai_check_claude_cli",
  "ai_check_codex_cli",
  "ai_check_opencode_cli",
  "ai_check_ollama_cli",
]);

mockWindows("main");
mockConvertFileSrc(window.aetherFakeWindowsUrls ? "windows" : "macos");
mockIPC(
  (cmd, payload) => {
    const args = asArgs(payload);
    calls.push({ cmd, args: structuredClone(args) });
    const handler = handlers[cmd];
    if (!handler) {
      unhandled.push(cmd);
      throw new Error(`[fake-backend] unhandled command: ${cmd}`);
    }
    if (
      workspace === null &&
      !WORKSPACE_FREE.has(cmd) &&
      !cmd.startsWith("plugin:")
    ) {
      return Promise.reject("Open a workspace first.");
    }
    const failure = failing.get(cmd);
    if (failure !== undefined) return Promise.reject(failure);
    const waiting = held.get(cmd);
    if (!waiting) return handler(args);
    return new Promise((done) => {
      waiting.push(() => done(handler(args)));
    });
  },
  { shouldMockEvents: true },
);

window.aetherFake = fake;
