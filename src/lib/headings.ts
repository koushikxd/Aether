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
