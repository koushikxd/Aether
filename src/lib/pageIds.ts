export function parentOf(id: string): string {
  const slash = id.lastIndexOf("/");
  return slash < 0 ? "" : id.slice(0, slash);
}

export function leafOf(id: string): string {
  return id.slice(id.lastIndexOf("/") + 1);
}

export function isInside(id: string, page: string): boolean {
  return id === page || id.startsWith(`${page}/`);
}

export function outermostIds(ids: Iterable<string>): string[] {
  const all = [...ids];
  return all.filter((id) => !all.some((other) => id.startsWith(`${other}/`)));
}

export function pagesToMove(ids: readonly string[], target: string): string[] {
  if (ids.some((id) => isInside(target, id))) return [];
  return ids.filter((id) => parentOf(id) !== target);
}

export function parentTrail(id: string): string {
  return parentOf(id).split("/").join(" / ");
}

export function placeIfAmbiguous(
  page: { id: string; title: string },
  pages: readonly { id: string; title: string }[],
): string | undefined {
  if (
    !pages.some((other) => other.id !== page.id && other.title === page.title)
  ) {
    return undefined;
  }
  return parentTrail(page.id) || "Top level";
}
