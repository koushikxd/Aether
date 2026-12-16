import { convertFileSrc } from "@tauri-apps/api/core";
import type { JSONContent } from "@tiptap/core";
import IMAGE_EXTENSIONS from "../../src-tauri/src/image_extensions.json" with { type: "json" };

export interface PageLocation {
  workspace: string;
  pageId: string;
}

const ASSET_URL = /^(?:asset:\/\/localhost|https?:\/\/asset\.localhost)\/(.+)$/;
const NOT_RELATIVE = /^(?:[a-z][a-z\d+.-]*:|[/\\#])/i;
const HEADING_LINK_URL = /\]\(file:\/\/\/([^\s()#]+\.md)#([^\s()]+)\)/g;
const UNSAFE_IN_LINK = /[\s%<>()#?]/g;

function segments(path: string): string[] {
  return path.split(/[\\/]/).filter(Boolean);
}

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

function inWorkspace(
  encoded: string | undefined,
  workspace: string,
): string[] | null {
  const absolute = encoded && decode(encoded);
  const file = absolute ? normalize(segments(absolute)) : null;
  const root = segments(workspace);
  if (!file || file.length <= root.length) return null;
  return root.every((part, i) => part === file[i])
    ? file.slice(root.length)
    : null;
}

function fromAssetUrl(src: string, workspace: string): string[] | null {
  return inWorkspace(ASSET_URL.exec(src)?.[1], workspace);
}

function fromRelative(src: string, pageId: string): string[] | null {
  const decoded = NOT_RELATIVE.test(src) ? null : decode(src);
  if (!decoded) return null;
  const path = normalize([...pageDir(pageId), ...segments(decoded)]);
  return path?.length ? path : null;
}

export function pagePath(src: string, location: PageLocation): string | null {
  return (
    (
      fromAssetUrl(src, location.workspace) ??
      fromRelative(src, location.pageId)
    )?.join("/") ?? null
  );
}

function pageFile(href: string): string | null {
  const [path] = href.split("#");
  return !NOT_RELATIVE.test(path) && path.endsWith(".md") ? path : null;
}

export function isPageHref(href: string): boolean {
  return pageFile(href) !== null;
}

export function linkedPageId(href: string, pageId: string): string | null {
  const file = pageFile(href);
  const path = file && fromRelative(file, pageId)?.join("/");
  return path?.endsWith(".md") ? path.slice(0, -3) : null;
}

export function linkedHeading(href: string): string | null {
  const at = href.indexOf("#");
  return at === -1 ? null : decode(href.slice(at + 1)) || null;
}

export function assetUrl(workspace: string, path: string): string {
  const sep = workspace.includes("\\") ? "\\" : "/";
  const root = workspace.replace(/[\\/]+$/, "");
  return convertFileSrc([root, ...segments(path)].join(sep));
}

function encodePath(path: string[]): string {
  return path
    .join("/")
    .replace(UNSAFE_IN_LINK, (c) =>
      c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c),
    );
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
  return encodePath([
    ...dir.slice(shared).map(() => ".."),
    ...path.slice(shared),
  ]);
}

export function relativeLink(fromPath: string, toPath: string): string {
  return relativeTo(fromPath, segments(toPath));
}

export function pageHref(fromId: string, toId: string): string {
  return relativeLink(fromId, `${toId}.md`);
}

export function headingLinkUrl(
  { workspace, pageId }: PageLocation,
  slug: string,
): string {
  return `file:///${encodePath(segments(`${workspace}/${pageId}.md`))}#${slug}`;
}

export function withRelativeHeadingLinks(
  markdown: string,
  { workspace, pageId }: PageLocation,
): string {
  return markdown.replace(HEADING_LINK_URL, (link, encoded: string, slug) => {
    const path = inWorkspace(encoded, workspace);
    if (!path) return link;
    const isOwn = path.join("/") === `${pageId}.md`;
    return `](${isOwn ? "" : relativeTo(pageId, path)}#${slug})`;
  });
}

export { IMAGE_EXTENSIONS };

export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.includes(path.split(".").pop()?.toLowerCase() ?? "");
}

export function assetFilePath(src: string): string | null {
  const encoded = ASSET_URL.exec(src)?.[1];
  return encoded ? decode(encoded) : null;
}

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

export function isFileAsset(href: string, location: PageLocation): boolean {
  const path = pagePath(href, location)?.split("/");
  return path?.length === 2 && path[0] === "assets" && !isImagePath(path[1]);
}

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
    !link?.attrs?.title &&
    isFileAsset(href, location)
  ) {
    return { type: "fileCard", attrs: { href, name: only.text } };
  }
  return node.content
    ? {
        ...node,
        content: node.content.map((child) => withFileCards(child, location)),
      }
    : node;
}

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
