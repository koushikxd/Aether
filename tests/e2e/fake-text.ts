export function stripFrontmatter(content: string): string {
  const match = /^\s*---[\s\S]*?\n---\r?\n?/.exec(content);
  return match ? content.slice(match[0].length) : content;
}

export function extractTitle(content: string): string {
  for (const line of stripFrontmatter(content).split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("# ") && trimmed.slice(2).trim()) {
      return trimmed.slice(2).trim();
    }
    if (trimmed) return trimmed.slice(0, 50);
  }
  return "Untitled";
}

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

const LITERALS = 0xe000;

function hideEscaped(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, (_, char: string) =>
    String.fromCodePoint(LITERALS + (char.codePointAt(0) ?? 0)),
  );
}

function showEscaped(text: string): string {
  return text.replace(/[\uE000-\uE07F]/g, (char) =>
    String.fromCodePoint((char.codePointAt(0) ?? 0) - LITERALS),
  );
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripMarkdown(text: string): string {
  let result = hideEscaped(
    text.trimStart().startsWith("#")
      ? text.trimStart().replace(/^#+/, "").trimStart()
      : text,
  );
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
    .replace(/\u200B/g, "");
  return showEscaped(decodeEntities(result)).trim();
}

export function displayTitle(title: string): string {
  return stripMarkdown(title) || "Untitled";
}

export function generatePreview(content: string): string {
  for (const line of stripFrontmatter(content).split("\n").slice(1)) {
    const preview = stripMarkdown(line.trim());
    if (/[^\s\-=*_]/.test(preview)) return preview.slice(0, 100);
  }
  return "";
}

export function sanitizeFilename(title: string): string {
  const cleaned = title
    .replace(/[\u00A0\uFEFF]/g, "")
    .replace(/[/\\:*?"<>|]/g, "-")
    .trim();
  return cleaned || "Untitled";
}
