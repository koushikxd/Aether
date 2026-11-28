// Image, attachment, and page link paths in pages. On disk a page stores paths relative to its own
// folder (`../../assets/x.png` for `a/b/Page`); the editor needs display URLs
// from convertFileSrc. Only files inside the workspace are converted.
import { convertFileSrc } from "@tauri-apps/api/core";
import type { JSONContent } from "@tiptap/core";

export interface PageLocation {
  workspace: string;
  /** Page id: path relative to the workspace, without `.md`. */
  pageId: string;
}

// convertFileSrc output: `asset://localhost/` on macOS and Linux,
// `http(s)://asset.localhost/` on Windows and Android.
const ASSET_URL = /^(?:asset:\/\/localhost|https?:\/\/asset\.localhost)\/(.+)$/;
// A URL scheme (also matches Windows drive letters), an absolute path, or an anchor.
const NOT_RELATIVE = /^(?:[a-z][a-z\d+.-]*:|[/\\#])/i;
// Characters that end or break a markdown link destination.
const UNSAFE_IN_LINK = /[\s%<>()#?]/g;

function segments(path: string): string[] {
  return path.split(/[\\/]/).filter(Boolean);
}

/** Resolves `.` and `..`; null when the path climbs above where it starts. */
function normalize(parts: string[]): string[] | null {
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else if (part !== ".") {
      out.push(part);
    }
  }
  return out;
}

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function pageDir(pageId: string): string[] {
  return segments(pageId).slice(0, -1);
}

/** Path inside the workspace that a display or legacy asset URL points to. */
function fromAssetUrl(src: string, workspace: string): string[] | null {
  const encoded = ASSET_URL.exec(src)?.[1];
  const absolute = encoded && decode(encoded);
  const file = absolute ? normalize(segments(absolute)) : null;
  const root = segments(workspace);
  if (!file || file.length <= root.length) return null;
  return root.every((part, i) => part === file[i])
    ? file.slice(root.length)
    : null;
}

/** Path inside the workspace that a src relative to page `pageId` points to. */
function fromRelative(src: string, pageId: string): string[] | null {
  const decoded = NOT_RELATIVE.test(src) ? null : decode(src);
  if (!decoded) return null;
  const path = normalize([...pageDir(pageId), ...segments(decoded)]);
  return path?.length ? path : null;
}

/**
 * Path inside the workspace (`assets/x.png`) that a display URL, legacy
 * asset URL, or path relative to the page points to.
 */
export function pagePath(src: string, location: PageLocation): string | null {
  return (
    (
      fromAssetUrl(src, location.workspace) ??
      fromRelative(src, location.pageId)
    )?.join("/") ?? null
  );
}

/** Id of the page a relative `.md` link in page `pageId` points to. */
export function linkedPageId(href: string, pageId: string): string | null {
  const path = fromRelative(href.split("#")[0], pageId)?.join("/");
  return path?.endsWith(".md") ? path.slice(0, -3) : null;
}

/** Display URL for a path inside the workspace, e.g. `assets/x.png`. */
export function assetUrl(workspace: string, path: string): string {
  const sep = workspace.includes("\\") ? "\\" : "/";
  const root = workspace.replace(/[\\/]+$/, "");
  return convertFileSrc([root, ...segments(path)].join(sep));
}

function relativeTo(pageId: string, path: string[]): string {
  const dir = pageDir(pageId);
  let shared = 0;
  while (
    shared < dir.length &&
    shared < path.length - 1 &&
    dir[shared] === path[shared]
  ) {
    shared += 1;
  }
  return [...dir.slice(shared).map(() => ".."), ...path.slice(shared)]
    .join("/")
    .replace(UNSAFE_IN_LINK, (c) =>
      c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c),
    );
}

/** Link from page `fromId` to page `toId`, as stored in markdown. */
export function pageHref(fromId: string, toId: string): string {
  return relativeTo(fromId, segments(`${toId}.md`));
}

/** Extensions the backend copies as images; other files become file cards. */
export const IMAGE_EXTENSIONS = [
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
];

export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.includes(path.split(".").pop()?.toLowerCase() ?? "");
}

/** Absolute path of the file a display URL points to. */
export function assetFilePath(src: string): string | null {
  const encoded = ASSET_URL.exec(src)?.[1];
  return encoded ? decode(encoded) : null;
}

// Node attributes that hold a path into the workspace.
export const PATH_ATTRS: Record<string, string> = {
  image: "src",
  fileCard: "href",
};

export function mapAssetSrcs(
  node: JSONContent,
  map: (src: string) => string,
): JSONContent {
  const attr = node.type ? PATH_ATTRS[node.type] : undefined;
  const src: unknown = attr ? node.attrs?.[attr] : undefined;
  return {
    ...node,
    ...(attr &&
      typeof src === "string" && {
        attrs: { ...node.attrs, [attr]: map(src) },
      }),
    ...(node.content && {
      content: node.content.map((child) => mapAssetSrcs(child, map)),
    }),
  };
}

/**
 * A paragraph holding nothing but a link to a non-image file directly in
 * `assets/` becomes a file card.
 */
function withFileCards(node: JSONContent, location: PageLocation): JSONContent {
  const [only, ...rest] = node.content ?? [];
  const link = only?.marks?.length === 1 ? only.marks[0] : undefined;
  const href: unknown = link?.type === "link" ? link.attrs?.href : undefined;
  if (
    node.type === "paragraph" &&
    rest.length === 0 &&
    only?.type === "text" &&
    only.text &&
    typeof href === "string" &&
    !link?.attrs?.title
  ) {
    const path = pagePath(href, location)?.split("/");
    if (path?.length === 2 && path[0] === "assets" && !isImagePath(path[1])) {
      return { type: "fileCard", attrs: { href, name: only.text } };
    }
  }
  return node.content
    ? {
        ...node,
        content: node.content.map((child) => withFileCards(child, location)),
      }
    : node;
}

/** Markdown to editor: relative paths and legacy asset URLs become display URLs. */
export function withDisplaySrcs(
  doc: JSONContent,
  location: PageLocation | null,
): JSONContent {
  if (!location) return doc;
  return mapAssetSrcs(withFileCards(doc, location), (src) => {
    const path = pagePath(src, location);
    return path ? assetUrl(location.workspace, path) : src;
  });
}

/** Editor to markdown: display URLs become paths relative to the page. */
export function withRelativeSrcs(
  doc: JSONContent,
  location: PageLocation | null,
): JSONContent {
  if (!location) return doc;
  return mapAssetSrcs(doc, (src) => {
    const path = fromAssetUrl(src, location.workspace);
    return path ? relativeTo(location.pageId, path) : src;
  });
}
