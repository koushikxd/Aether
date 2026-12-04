export type PageEvent =
  | { type: "created"; id: string }
  | { type: "moved"; newIdOf: (id: string) => string }
  | { type: "deleted"; isDeleted: (id: string) => boolean };

const listeners = new Set<(event: PageEvent) => void>();

export function emitPageEvent(event: PageEvent) {
  listeners.forEach((listener) => listener(event));
}

export function onPageEvent(listener: (event: PageEvent) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
