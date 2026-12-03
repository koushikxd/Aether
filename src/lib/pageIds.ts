// A page id is its path in the workspace without `.md`, and a page's
// sub-pages live in the folder named after it: `Page/Child` is under `Page`.

/** The parent page's id, or "" for a top-level page. */
export function parentOf(id: string): string {
  const slash = id.lastIndexOf("/");
  return slash < 0 ? "" : id.slice(0, slash);
}

/** The last part of the id: the file name without `.md`. */
export function leafOf(id: string): string {
  return id.slice(id.lastIndexOf("/") + 1);
}

/** Whether `id` is `page` itself or one of its sub-pages, at any depth. */
export function isInside(id: string, page: string): boolean {
  return id === page || id.startsWith(`${page}/`);
}

/** `ids` without those inside another of them: deleting a page takes its sub-pages. */
export function outermostIds(ids: Iterable<string>): string[] {
  const all = [...ids];
  return all.filter((id) => !all.some((other) => id.startsWith(`${other}/`)));
}

/**
 * The pages of `ids` that moving them into `target` ("" for the top level)
 * moves: none when the target is one of them or inside one, since a page
 * cannot go into its own sub-pages, and not those already there.
 */
export function pagesToMove(ids: readonly string[], target: string): string[] {
  if (ids.some((id) => isInside(target, id))) return [];
  return ids.filter((id) => parentOf(id) !== target);
}

/** The parent pages of `id` as a path to show, "Projects / Aether", or "" at the top level. */
export function parentTrail(id: string): string {
  return parentOf(id).split("/").join(" / ");
}

/**
 * Where `page` is, to tell it from other pages with its title: its parent
 * pages, or "Top level". Undefined when no other page in `pages` shares its title.
 */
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
