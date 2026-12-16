import type { HeadingRename } from "../types/generated/HeadingRename";

const NOT_IN_SLUG = /[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu;

export function headingSlugs(texts: string[]): string[] {
  const repeats = new Map<string, number>();
  return texts.map((text) => {
    const base = text
      .trim()
      .toLowerCase()
      .replace(NOT_IN_SLUG, "")
      .replace(/ /g, "-");
    if (!base) return "";
    let slug = base;
    while (repeats.has(slug)) {
      const repeat = (repeats.get(base) ?? 0) + 1;
      repeats.set(base, repeat);
      slug = `${base}-${repeat}`;
    }
    repeats.set(slug, 0);
    return slug;
  });
}

function keptHeadings(before: string[], after: string[]): [number, number][] {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  const old = before.slice(start, before.length - end);
  const now = after.slice(start, after.length - end);
  const wereRenamed =
    old.length === now.length &&
    (old.length === 1 || !old.some((text) => now.includes(text)));
  const shift = after.length - before.length;
  return before.flatMap((_, i): [number, number][] => {
    if (i < start) return [[i, i]];
    if (i >= before.length - end) return [[i, i + shift]];
    return wereRenamed ? [[i, i]] : [];
  });
}

export function renamedHeadings(
  before: string[],
  after: string[],
): HeadingRename[] | null {
  const oldSlugs = headingSlugs(before);
  const newSlugs = headingSlugs(after);
  const renamed: HeadingRename[] = [];
  for (const [i, j] of keptHeadings(before, after)) {
    const from = oldSlugs[i];
    const to = newSlugs[j];
    if (!from || (from === to && before[i] === after[j])) continue;
    if (!to) return null;
    renamed.push({ from, to, fromText: before[i], toText: after[j] });
  }
  return renamed;
}
