/**
 * Page changes that PagesContext announces to the tabs. Each is emitted
 * before the selection changes, so listeners see it first.
 */
export type PageEvent =
  /** A page was just created and is about to be selected. */
  | { type: "created"; id: string }
  /** Pages were renamed or moved: maps an old id to its new id. */
  | { type: "moved"; newIdOf: (id: string) => string }
  /** Pages were deleted: matches every deleted id. */
  | { type: "deleted"; isDeleted: (id: string) => boolean };

const listeners = new Set<(event: PageEvent) => void>();

export function emitPageEvent(event: PageEvent) {
  listeners.forEach((listener) => listener(event));
}

/** Returns the unsubscribe function. */
export function onPageEvent(listener: (event: PageEvent) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
