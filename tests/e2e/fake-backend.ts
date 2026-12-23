import { Channel } from "@tauri-apps/api/core";
import { emit as emitEvent } from "@tauri-apps/api/event";
import type {
  CommitAuthor,
  GitResult,
  GitStatus,
} from "../../src/services/git";
import type {
  PageVersion,
  PageVersions,
  ArchivedPage,
  Backlinks,
  RankedPage,
  SearchResult,
  FoundPage,
  SubPageCounts,
} from "../../src/services/pages";
import type { BackendEvents } from "../../src/types/events";
import type {
  BackendSettings,
  Page,
  PageInfo,
  PageMetadata,
  Settings,
} from "../../src/types/page";
import { escapeMarkdownText } from "../../src/components/editor/markdown";
import type { HeadingRename } from "../../src/types/generated/HeadingRename";
import { isInside, leafOf, parentOf } from "../../src/lib/pageIds";
import {
  IMAGE_EXTENSIONS,
  linkedHeading,
  pagePath,
  relativeLink,
} from "../../src/lib/assetPaths";
import DEFAULT_IGNORED_DIRS from "../../src-tauri/src/default_ignored_dirs.json";
import EXECUTABLE_EXTENSION_LIST from "../../src-tauri/src/executable_extensions.json";
import {
  displayTitle,
  extractTitle,
  generatePreview,
  sanitizeFilename,
  stripFrontmatter,
} from "./fake-text";
import { integrationsHandlers } from "./fake-integrations";
import { mergeHandlers } from "./fake-merge";
import { vaultHandlers } from "./fake-vault";
import {
  mockConvertFileSrc,
  mockIPC,
  mockWindows,
} from "@tauri-apps/api/mocks";

const WORKSPACE_ROOT = "/fake/workspace";

function emit<K extends keyof BackendEvents>(
  event: K,
  payload: BackendEvents[K],
): Promise<void> {
  return emitEvent(event, payload);
}

export type FakeFiles = Record<string, string>;

export interface FakeCall {
  cmd: string;
  args: Record<string, unknown>;
}

export interface FakeBackend {
  files: FakeFiles;
  calls: FakeCall[];
  unhandled: string[];
  pickedFile: string | string[] | null;
  availableUpdate: unknown;
  finishNotionImport: ((files: FakeFiles, summary: unknown) => void) | null;
  hold: (cmd: string) => void;
  release: (cmd: string) => void;
  releaseLatest: (cmd: string) => void;
  fail: (cmd: string, message: string) => void;
  recover: (cmd: string) => void;
  emit: (event: string, payload: unknown) => Promise<void>;
  pageCreated: number | null;
  holdMoveReplies: boolean;
  releaseMoveReplies: () => void;
  writeExternally: (path: string, content: string) => Promise<void>;
  gitToken: string | null;
  gitAuthor: CommitAuthor | null;
  pressBack: () => boolean;
  listPages: () => PageMetadata[];
  readSettingsFile: () => Settings | null;
  createPage: (
    parentId: string | null,
    title?: string,
  ) => { id: string; title: string } | { error: string };
}

declare global {
  interface Window {
    aetherFakeSeed?: FakeFiles;
    aetherFakeVersions?: (PageVersion & { text: string })[];
    aetherFake?: FakeBackend;
    aetherFakeWindowsUrls?: boolean;
    aetherFakeNoWorkspace?: boolean;
  }
}

type Args = Record<string, unknown>;
type Handler = (args: Args) => unknown;

const SETTINGS_PATH = ".aether/settings.json";
const CREATED_PATH = ".aether/created.tsv";
const RESERVED_DIRS = new Set([
  ".git",
  ".aether",
  ".obsidian",
  ".trash",
  "assets",
]);

function isHiddenDir(name: string): boolean {
  const ignored = settingsSnapshot().ignoredPatterns ?? DEFAULT_IGNORED_DIRS;
  return RESERVED_DIRS.has(name.toLowerCase()) || ignored.includes(name);
}
const DEFAULT_SETTINGS: Settings = {
  gitEnabled: null,
  pinnedPageIds: null,
  pinnedAt: null,
  pageOrder: null,
  defaultPageName: null,
  ignoredPatterns: null,
};

const files: FakeFiles = { ...window.aetherFakeSeed };
let workspace: string | null = window.aetherFakeNoWorkspace
  ? null
  : WORKSPACE_ROOT;
const modified = new Map<string, number>();
const calls: FakeCall[] = [];
const unhandled: string[] = [];
let clock = Math.floor(Date.now() / 1000);
const seededAt = clock;
const born = new Map<string, number>();

function writeFile(path: string, content: string) {
  if (!(path in files)) born.set(path, clock + 1);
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

function isBarePage(id: string): boolean {
  const leaf = leafOf(id);
  return (
    !(`${id}.md` in files) &&
    !leaf.startsWith(".") &&
    !isHiddenDir(leaf) &&
    hasFolder(id)
  );
}

function bareMarkdown(id: string): string {
  return `# ${leafOf(id)}\n`;
}

function metadata(id: string): PageMetadata {
  const path = `${id}.md`;
  if (isBarePage(id)) {
    const times = Object.keys(files)
      .filter((p) => p.startsWith(`${id}/`))
      .map((p) => modified.get(p) ?? seededAt);
    return {
      id,
      title: leafOf(id),
      preview: "",
      modified: Math.max(...times),
      created: createdTimes().get(id) ?? born.get(id) ?? seededAt,
    };
  }
  const content = files[path];
  return {
    id,
    title: displayTitle(extractTitle(content)),
    preview: generatePreview(content),
    modified: modified.get(path) ?? seededAt,
    created: createdTimes().get(id) ?? born.get(path) ?? seededAt,
  };
}

function createdTimes(): Map<string, number> {
  const times = new Map<string, number>();
  for (const line of (files[CREATED_PATH] ?? "").split("\n")) {
    const tab = line.indexOf("\t");
    const secs = Number(line.slice(0, tab));
    const id = line.slice(tab + 1);
    if (tab < 0 || !id || !Number.isInteger(secs)) continue;
    times.set(id, Math.min(secs, times.get(id) ?? secs));
  }
  return times;
}

function updateCreated(change: (times: Map<string, number>) => void) {
  const times = createdTimes();
  change(times);
  const entries = [...times];
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const text = entries.map(([id, secs]) => `${secs}\t${id}\n`).join("");
  if (text !== (files[CREATED_PATH] ?? "")) writeFile(CREATED_PATH, text);
}

function directFile(path: string) {
  const rel = path.slice(WORKSPACE_ROOT.length + 1);
  if (!path.startsWith(`${WORKSPACE_ROOT}/`) || !(rel in files)) {
    return Promise.reject(
      `Could not find ${path}. It may have been moved or deleted.`,
    );
  }
  const content = files[rel];
  return {
    path,
    title: extractTitle(content),
    content,
    modified: modified.get(rel) ?? seededAt,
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

function createBarePageFile(id: string) {
  if (isBarePage(id)) writeFile(`${id}.md`, bareMarkdown(id));
}

type Check = (value: unknown) => boolean;
const optional =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const isString: Check = (value) => typeof value === "string";
const isU32: Check = (value) =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 0xffffffff;
const isStringList: Check = (value) =>
  Array.isArray(value) && value.every(isString);
const isTimeMap: Check = (value) =>
  isArgs(value) && Object.values(value).every(Number.isInteger);
const SETTINGS_FIELDS: Record<keyof BackendSettings, Check> = {
  gitEnabled: optional((value) => typeof value === "boolean"),
  pinnedPageIds: optional(isStringList),
  pinnedAt: optional(isTimeMap),
  pageOrder: optional(
    (value) => isArgs(value) && Object.values(value).every(isU32),
  ),
  defaultPageName: optional(isString),
  ignoredPatterns: optional(isStringList),
};

function parseSettings(stored: unknown): Settings {
  if (!isArgs(stored)) throw "expected an object";
  for (const [key, check] of Object.entries(SETTINGS_FIELDS)) {
    if (key in stored && !check(stored[key])) {
      throw `invalid value for "${key}"`;
    }
  }
  const fields = Object.entries(stored).filter(([, value]) => value !== null);
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(fields) };
}

function settingsForUpdate(): Settings {
  const raw = files[SETTINGS_PATH];
  if (raw === undefined) return structuredClone(DEFAULT_SETTINGS);
  try {
    return parseSettings(JSON.parse(raw));
  } catch (error) {
    throw `Aether cannot read .aether/settings.json (${String(error)}). Fix or delete that file, then try again.`;
  }
}

const UNREAD = Symbol("unread");
let lastRaw: string | undefined | typeof UNREAD = UNREAD;
let lastSettings: Settings = DEFAULT_SETTINGS;

function settingsSnapshot(): Readonly<Settings> {
  const raw = files[SETTINGS_PATH];
  if (raw === lastRaw) return lastSettings;
  try {
    lastSettings = settingsForUpdate();
  } catch {
    lastSettings = structuredClone(DEFAULT_SETTINGS);
  }
  lastRaw = raw;
  return lastSettings;
}

function readSettings(): Settings {
  return structuredClone(settingsSnapshot());
}

function writeSettings(settings: Settings) {
  writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2));
}

function updateSettings(change: (settings: Settings) => Settings): Settings {
  const before = settingsForUpdate();
  const after = change(structuredClone(before));
  if (JSON.stringify(after) !== JSON.stringify(before)) writeSettings(after);
  return after;
}

function patchSettings(args: Args): Settings {
  return updateSettings((settings) => {
    try {
      return parseSettings({ ...settings, ...asArgs(args.patch) });
    } catch (error) {
      throw `Those settings are not valid: ${String(error)}`;
    }
  });
}

function setPagePinned(args: Args): Settings {
  const id = str(args, "id");
  return updateSettings((settings) => {
    let pinned = settings.pinnedPageIds ?? [];
    const pinnedAt = { ...settings.pinnedAt };
    if (args.pinned !== true) {
      pinned = pinned.filter((pin) => pin !== id);
      delete pinnedAt[id];
    } else if (!pinned.includes(id)) {
      pinned = [...pinned, id];
      pinnedAt[id] = clock += 1;
    }
    return { ...settings, pinnedPageIds: pinned, pinnedAt };
  });
}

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

const IMAGE_EXTENSION_SET = new Set(IMAGE_EXTENSIONS);
const IMAGE_SIGNATURES: [string, string][] = [
  ["\x89PNG", "png"],
  ["\xff\xd8\xff", "jpg"],
  ["GIF8", "gif"],
  ["BM", "bmp"],
  ["II*\0", "tiff"],
  ["MM\0*", "tiff"],
];

function freeAssetPath(stem: string, ext: string): string {
  let path = `assets/${stem}.${ext}`;
  for (let n = 1; path in files; n += 1) path = `assets/${stem}-${n}.${ext}`;
  return path;
}

function copyImageToAssets(args: Args): Promise<string> | string {
  const name = str(args, "sourcePath").split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  const ext = name.slice(dot + 1);
  if (dot <= 0 || !IMAGE_EXTENSION_SET.has(ext.toLowerCase())) {
    return Promise.reject("Only image files can be copied to assets");
  }
  const path = freeAssetPath(sanitizeFilename(name.slice(0, dot)), ext);
  writeFile(path, `copied from ${str(args, "sourcePath")}`);
  return path;
}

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

const EXECUTABLE_EXTENSIONS = new Set(EXECUTABLE_EXTENSION_LIST);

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

interface Retitled {
  path: string;
  shownBefore: string[];
  title: string;
}

function retitleLinks(path: string, content: string, retitled: Retitled) {
  return content.replace(
    /\[((?:\\.|[^\]\\])*)\]\(([^\s)#]+)/g,
    (match, label: string, dest: string) =>
      retitled.shownBefore.includes(displayTitle(label)) &&
      pagePath(dest, { workspace: WORKSPACE_ROOT, pageId: path }) ===
        retitled.path
        ? `[${escapeMarkdownText(retitled.title)}](${dest}`
        : match,
  );
}

function relink(moves: Move[], retitled?: Retitled): string[] {
  const changed: string[] = [];
  const moved = (path: string, back = false) =>
    moves
      .map(([from, to]) =>
        back ? relocate(path, to, from) : relocate(path, from, to),
      )
      .find((p) => p !== null) ?? path;
  for (const path of Object.keys(files).filter(isPageFile)) {
    const oldPath = moved(path, true);
    const relinked = files[path].replace(
      /(\]\(|src=")([^\s)"]+)/g,
      (match, lead: string, dest: string) => {
        const hash = dest.indexOf("#");
        const link = hash < 0 ? dest : dest.slice(0, hash);
        const target =
          link &&
          pagePath(link, { workspace: WORKSPACE_ROOT, pageId: oldPath });
        if (!target) return match;
        const next = moved(target);
        if (next === target && parentOf(oldPath) === parentOf(path)) {
          return match;
        }
        const fragment = hash < 0 ? "" : dest.slice(hash);
        return `${lead}${relativeLink(path, next)}${fragment}`;
      },
    );
    const content =
      retitled && retitled.path !== path
        ? retitleLinks(path, relinked, retitled)
        : relinked;
    if (content === files[path]) continue;
    writeFile(path, content);
    changed.push(path.slice(0, -3));
  }
  return changed;
}

function hasFolder(path: string): boolean {
  return Object.keys(files).some((p) => p.startsWith(`${path}/`));
}

function nameTaken(id: string): boolean {
  return `${id}.md` in files || hasFolder(id) || isHiddenDir(leafOf(id));
}

function moveFiles(from: string, to: string) {
  for (const path of Object.keys(files)) {
    const next = relocate(path, from, to);
    if (next === null) continue;
    files[next] = files[path];
    modified.set(next, modified.get(path) ?? seededAt);
    delete files[path];
  }
}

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
  updateCreated((times) => {
    const moved = Array.from(
      times,
      ([id, secs]) => [follow(id), secs] as const,
    );
    times.clear();
    for (const [id, secs] of moved) times.set(id, secs);
  });
  try {
    updateSettings((settings) => ({
      ...settings,
      pinnedPageIds: settings.pinnedPageIds?.map(follow) ?? null,
      pinnedAt: settings.pinnedAt
        ? Object.fromEntries(
            Object.entries(settings.pinnedAt).map(([id, at]) => [
              follow(id),
              at,
            ]),
          )
        : null,
      pageOrder: settings.pageOrder
        ? Object.fromEntries(
            Object.entries(settings.pageOrder).flatMap(followRank),
          )
        : null,
    }));
  } catch {}
}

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
  if (!fake.holdMoveReplies) return newId;
  return emit("file-change", { changedIds: [id, newId] }).then(
    () =>
      new Promise((done) => {
        heldMoveReplies.push(() => done(newId));
      }),
  );
}

function savePage(args: Args): Page {
  const id = str(args, "id");
  const content = str(args, "content");
  const leaf = sanitizeFilename(extractTitle(content));
  const prefix = parentOf(id) ? `${parentOf(id)}/` : "";
  const subPages = hasFolder(id);
  const before = titleOf(id);
  let newId = `${prefix}${leaf}`;
  for (let n = 1; newId !== id && nameTaken(newId); n += 1) {
    newId = `${prefix}${leaf}-${n}`;
  }
  writeFile(`${newId}.md`, content);
  const moves: Move[] = [];
  if (id !== newId) {
    delete files[`${id}.md`];
    moves.push([`${id}.md`, `${newId}.md`]);
    if (subPages) {
      moveFiles(id, newId);
      moves.push([id, newId]);
    }
    followPins(moves);
  }
  const title = titleOf(newId);
  const relinked = relink(
    moves,
    title === before
      ? undefined
      : { path: `${newId}.md`, shownBefore: [before, leafOf(id)], title },
  );
  void emit("file-change", {
    changedIds: [newId, ...relinked.filter((other) => other !== newId)],
  });
  return page(newId);
}

function isHeadingRename(value: unknown): value is HeadingRename {
  return typeof value === "object" && value !== null && "fromText" in value;
}

function renameHeadings(args: Args): null {
  const own = `${str(args, "id")}.md`;
  const renamed = Array.isArray(args.renamed)
    ? args.renamed.filter(isHeadingRename)
    : [];
  const changedIds: string[] = [];
  for (const path of Object.keys(files).filter(isPageFile)) {
    if (path === own && !args.ownLinks) continue;
    const relinked = files[path].replace(
      /\[((?:\\.|[^\]\\])*)\]\(([^\s)#]*)(#[^\s)]+)/g,
      (match, label: string, dest: string, hash: string) => {
        const target = dest
          ? pagePath(dest, { workspace: WORKSPACE_ROOT, pageId: path })
          : path;
        const heading = renamed.find(
          ({ from }) => target === own && from === linkedHeading(hash),
        );
        if (!heading) return match;
        const shown =
          displayTitle(label) === heading.fromText
            ? escapeMarkdownText(heading.toText)
            : label;
        return `[${shown}](${dest}#${heading.to}`;
      },
    );
    if (relinked === files[path]) continue;
    writeFile(path, relinked);
    changedIds.push(path.slice(0, -3));
  }
  void emit("file-change", { changedIds });
  return null;
}

function createPage(args: Args): Page {
  const folder = optStr(args, "parentId");
  const hidden = folder?.split("/").find(isHiddenDir);
  if (hidden) {
    throw `The sidebar hides pages in a folder named "${hidden}". Rename the page first.`;
  }
  const title = optStr(args, "title");
  const content = title === null ? "" : `# ${escapeMarkdownText(title)}\n`;
  const leaf = sanitizeFilename(extractTitle(content));
  const base = folder ? `${folder}/${leaf}` : leaf;
  let id = base;
  for (let n = 1; nameTaken(id); n += 1) id = `${base}-${n}`;
  writeFile(`${id}.md`, content);
  updateCreated((times) => times.set(id, times.get(id) ?? clock));
  return page(id);
}

interface FakeArchived extends ArchivedPage {
  files: [string, string][];
  created: [string, number][];
  settings: Settings;
}

let archive: FakeArchived[] = [];

function deletePage(args: Args): string | null {
  const id = str(args, "id");
  const inPage = (path: string) =>
    path === `${id}.md` || path.startsWith(`${id}/`);
  const deleted = Object.entries(files).filter(([path]) => inPage(path));
  const key = deleted.length ? `archived-${calls.length}` : null;
  if (key) {
    const markdown = files[`${id}.md`];
    archive.unshift({
      key,
      id,
      title:
        markdown === undefined
          ? leafOf(id)
          : displayTitle(extractTitle(markdown)),
      subPages: deleted.filter(
        ([path]) => path !== `${id}.md` && isPageFile(path),
      ).length,
      archived: Math.floor(Date.now() / 1000),
      files: deleted,
      created: [...createdTimes()].filter(([pageId]) => isInside(pageId, id)),
      settings: readSettings(),
    });
  }
  for (const [path] of deleted) delete files[path];
  updateCreated((times) => {
    for (const pageId of times.keys()) {
      if (isInside(pageId, id)) times.delete(pageId);
    }
  });
  try {
    updateSettings((settings) => ({
      ...settings,
      pinnedPageIds:
        settings.pinnedPageIds?.filter((pin) => !isInside(pin, id)) ?? null,
      pinnedAt: settings.pinnedAt
        ? Object.fromEntries(
            Object.entries(settings.pinnedAt).filter(
              ([pageId]) => !isInside(pageId, id),
            ),
          )
        : null,
      pageOrder: settings.pageOrder
        ? Object.fromEntries(
            Object.entries(settings.pageOrder).filter(
              ([pageId]) => !isInside(pageId, id),
            ),
          )
        : null,
    }));
  } catch {}
  return key;
}

function listArchivedPages(): ArchivedPage[] {
  return archive.map(({ key, id, title, subPages, archived }) => ({
    key,
    id,
    title,
    subPages,
    archived,
  }));
}

function deleteArchivedPages(args: Args): null {
  const { keys } = args;
  if (!Array.isArray(keys)) throw "keys must be a list";
  archive = archive.filter((entry) => !keys.includes(entry.key));
  return null;
}

function restoreArchivedPage(args: Args): string {
  const key = str(args, "key");
  const deleted = archive.find((entry) => entry.key === key);
  if (!deleted) throw "This page is no longer in the archive.";
  archive = archive.filter((entry) => entry !== deleted);
  const { id, settings: before } = deleted;
  let newId = id;
  for (let n = 1; nameTaken(newId); n += 1) newId = `${id}-${n}`;
  const moved = (path: string) => newId + path.slice(id.length);
  for (const [path, content] of deleted.files) writeFile(moved(path), content);
  updateCreated((times) => {
    for (const [pageId, secs] of deleted.created) {
      times.set(moved(pageId), secs);
    }
  });
  const within = <T>(map: Record<string, T> | null | undefined) =>
    Object.fromEntries(
      Object.entries(map ?? {})
        .filter(([pageId]) => isInside(pageId, id))
        .map(([pageId, value]) => [moved(pageId), value]),
    );
  updateSettings((settings) => {
    const pinnedPageIds = [...(settings.pinnedPageIds ?? [])];
    before.pinnedPageIds?.forEach((pin, at) => {
      if (isInside(pin, id)) pinnedPageIds.splice(at, 0, moved(pin));
    });
    return {
      ...settings,
      pinnedPageIds: before.pinnedPageIds && pinnedPageIds,
      pinnedAt: before.pinnedAt && {
        ...settings.pinnedAt,
        ...within(before.pinnedAt),
      },
      pageOrder: before.pageOrder && {
        ...settings.pageOrder,
        ...within(before.pageOrder),
      },
    };
  });
  return newId;
}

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

function searchPages(args: Args): SearchResult[] {
  const query = str(args, "query").trim().toLowerCase();
  return Object.keys(files)
    .filter(isPageFile)
    .flatMap((path) => {
      if (!files[path].toLowerCase().includes(query)) return [];
      const lines = stripFrontmatter(files[path]).split("\n");
      const line = lines.find((l) => l.toLowerCase().includes(query));
      if (line === undefined) return [];
      const meta = metadata(path.slice(0, -3));
      return [{ ...meta, preview: displayTitle(line.trim()), score: 1 }];
    });
}

function listBacklinks(args: Args): Backlinks {
  const id = str(args, "id");
  const title = titleOf(id).toLowerCase();
  const linksHere = (line: string, pageId: string) =>
    [...line.matchAll(/(!?)\[[^\]]*\]\(([^\s)#]+)/g)].some(
      ([, image, dest]) =>
        !image &&
        pagePath(dest, { workspace: WORKSPACE_ROOT, pageId }) === `${id}.md`,
    ) ||
    [...line.matchAll(/\[\[(.+?)\]\]/g)].some(
      ([, named]) => named.toLowerCase() === title,
    );
  const pages = Object.keys(files)
    .filter((path) => isPageFile(path) && path !== `${id}.md`)
    .flatMap((path) => {
      if (!/\]\(|\[\[/.test(files[path])) return [];
      const from = path.slice(0, -3);
      const line = files[path].split("\n").find((l) => linksHere(l, from));
      if (line === undefined) return [];
      const shown = displayTitle(line).replace(/\[\[|\]\]/g, "");
      return [{ id: from, title: titleOf(from), line: shown }];
    });
  pages.sort((a, b) => a.title.localeCompare(b.title));
  return { total: pages.length, pages: pages.slice(0, 200) };
}

const history = {
  opens: new Map<string, number>(),
  picks: new Map<string, Map<string, number>>(),
};

function titleMatch(title: string, query: string): number {
  const lower = title.toLowerCase();
  if (lower.startsWith(query)) return 3;
  if (lower.includes(query)) return 2;
  const inOrder = (word: string) => {
    let at = 0;
    for (const char of word) {
      at = lower.indexOf(char, at) + 1;
      if (at === 0) return false;
    }
    return true;
  };
  return query.split(/\s+/).every(inOrder) ? 1 : 0;
}

function picksFor(query: string, id: string): number {
  let picks = 0;
  for (const [typed, picked] of history.picks) {
    if (typed.startsWith(query)) picks += picked.get(id) ?? 0;
  }
  return picks;
}

function titleOf(id: string): string {
  const content = files[`${id}.md`];
  return content === undefined
    ? leafOf(id)
    : displayTitle(extractTitle(content));
}

function rankPages(args: Args): RankedPage[] {
  const query = str(args, "query").trim().toLowerCase();
  const pins = readSettings().pinnedPageIds ?? [];
  const scored = pageIds().flatMap((id) => {
    const title = titleOf(id);
    const opens = history.opens.get(id) ?? 0;
    const match = query ? titleMatch(title, query) : opens > 0 ? 1 : 0;
    if (match === 0) return [];
    const pinned = query && pins.includes(id) ? 1 : 0;
    const key = [query ? picksFor(query, id) : 0, pinned, match, opens];
    return [{ id, title, key }];
  });
  scored.sort(
    (a, b) =>
      b.key[0] - a.key[0] ||
      b.key[1] - a.key[1] ||
      b.key[2] - a.key[2] ||
      b.key[3] - a.key[3] ||
      a.title.length - b.title.length,
  );
  return scored.slice(0, Number(args.limit)).map(({ id, title }) => ({
    id,
    title,
    preview: metadata(id).preview,
  }));
}

function findPages(args: Args): FoundPage[] {
  const query = str(args, "query").trim().toLowerCase();
  const byTitle = rankPages(args).map(({ id, title }) => ({
    id,
    title,
    snippet: null,
    modified: metadata(id).modified,
  }));
  const named = byTitle.filter(
    ({ id, title }) =>
      picksFor(query, id) > 0 ||
      query.split(/\s+/).every((word) => title.toLowerCase().includes(word)),
  );
  const byText = searchPages(args).map((hit) => ({
    id: hit.id,
    title: hit.title,
    snippet: hit.preview,
    modified: hit.modified,
  }));
  const seen = new Set<string>();
  return [...named, ...byText, ...byTitle]
    .filter(({ id }) => !seen.has(id) && seen.add(id))
    .slice(0, Number(args.limit));
}

function recordPageOpen(args: Args): null {
  const id = str(args, "id");
  history.opens.set(id, (history.opens.get(id) ?? 0) + 1);
  const query = optStr(args, "query")?.trim().toLowerCase();
  if (query) {
    const picked = history.picks.get(query) ?? new Map<string, number>();
    picked.set(id, (picked.get(id) ?? 0) + 1);
    history.picks.set(query, picked);
  }
  return null;
}

const held = new Map<string, (() => void)[]>();
const heldMoveReplies: (() => void)[] = [];
const failing = new Map<string, string>();
let backHandler: Channel | null = null;

const listPages = () => pageIds().map(metadata);

const fake: FakeBackend = {
  listPages,
  createPage: (parentId, newTitle) => {
    try {
      const { id, title } = createPage({ parentId, title: newTitle });
      return { id, title };
    } catch (error) {
      return { error: String(error) };
    }
  },
  readSettingsFile: () => {
    try {
      return settingsForUpdate();
    } catch {
      return null;
    }
  },
  files,
  calls,
  unhandled,
  pickedFile: null,
  availableUpdate: null,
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
  pageCreated: 1773576000,
  holdMoveReplies: false,
  releaseMoveReplies: () => {
    fake.holdMoveReplies = false;
    heldMoveReplies.splice(0).forEach((reply) => reply());
  },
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
    backHandler.onmessage({ canGoBack: false });
    return true;
  },
};

function pageIds(): string[] {
  const folders = new Set<string>();
  for (const path of Object.keys(files)) {
    const dirs = path.split("/").slice(0, -1);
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
  main_window_ready: () => ({ workspace, page: null }),
  take_workspace_problems: () => [],
  set_workspace: (args) => {
    workspace = str(args, "path");
  },
  list_pages: listPages,
  read_page: (args) => {
    const id = str(args, "id");
    if (!(`${id}.md` in files) && !isBarePage(id)) {
      return Promise.reject(
        "Page not found. It may have been moved or deleted.",
      );
    }
    return page(id);
  },
  read_file_direct: (args) => directFile(str(args, "path")),
  save_file_direct: (args) => {
    const path = str(args, "path");
    writeFile(path.slice(WORKSPACE_ROOT.length + 1), str(args, "content"));
    return directFile(path);
  },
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
  list_backlinks: listBacklinks,
  list_page_versions: (args): PageVersions => {
    const current = files[`${str(args, "id")}.md`];
    const committed = window.aetherFakeVersions ?? [];
    return {
      currentCommitted: committed.some(({ text }) => text === current),
      versions: committed
        .filter(({ text }) => text !== current)
        .map(({ commit, file, title, committed: at }) => ({
          commit,
          file,
          title,
          committed: at,
        })),
    };
  },
  read_page_version: (args) =>
    window.aetherFakeVersions?.find(
      ({ commit }) => commit === str(args, "commit"),
    )?.text,
  save_page: savePage,
  rename_headings: renameHeadings,
  search_pages: searchPages,
  find_pages: findPages,
  rank_pages: rankPages,
  record_page_open: recordPageOpen,
  clear_search_history: () => {
    history.opens.clear();
    history.picks.clear();
    return null;
  },
  create_page: createPage,
  delete_page: deletePage,
  list_archived_pages: listArchivedPages,
  restore_archived_page: restoreArchivedPage,
  delete_archived_pages: deleteArchivedPages,
  clean_archive: () => null,
  sub_page_counts: subPageCounts,
  move_page: movePage,
  get_settings: () =>
    workspace === null ? structuredClone(DEFAULT_SETTINGS) : readSettings(),
  patch_settings: patchSettings,
  set_page_pinned: setPagePinned,
  set_page_order: setPageOrder,
  duplicate_page: duplicatePage,
  git_is_available: () => false,
  git_is_enabled: () => readSettings().gitEnabled ?? false,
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
  git_fetch: (): GitResult => ({
    success: true,
    message: "Fetched successfully",
    error: null,
  }),
  set_title_bar_theme: () => null,
  get_default_ignored_patterns: () => DEFAULT_IGNORED_DIRS,
  rebuild_search_index: () => null,
  preview_page_name: (args) => sanitizeFilename(str(args, "template")),
  copy_to_clipboard: () => null,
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
  "plugin:dialog|save": (args) =>
    `/Users/me/Desktop/${str(asArgs(args.options), "defaultPath")}`,
  write_file: () => null,
  export_page_zip: () => null,
  export_workspace_zip: () => null,
  import_zip: () => 3,
  import_notion: () =>
    new Promise((finish) => {
      fake.finishNotionImport = (imported, summary) => {
        for (const [path, content] of Object.entries(imported)) {
          writeFile(path, content);
        }
        finish(summary);
      };
    }),
  read_asset_base64: (args) => {
    const path = str(args, "path");
    return path in files
      ? btoa(files[path])
      : Promise.reject(`Could not read ${path}`);
  },
  "plugin:updater|check": () => fake.availableUpdate,
  "plugin:updater|download": () => 2,
  "plugin:updater|install": () => null,
  "plugin:process|restart": () => null,
  "plugin:app|version": () => "1.0.1",
  "plugin:window|close": () => null,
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
  ...integrationsHandlers(context),
};

const WORKSPACE_FREE = new Set([
  "get_workspace",
  "main_window_ready",
  "take_workspace_problems",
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
  "ai_check",
  "read_file_direct",
  "save_file_direct",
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
