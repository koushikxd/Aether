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

const unmoved = (id: string) => id;

export function followMoves() {
  let follow = unmoved;
  const stop = onPageEvent((event) => {
    if (event.type !== "moved") return;
    const before = follow;
    follow = (id) => event.newIdOf(before(id));
  });
  return { newIdOf: (id: string) => follow(id), stop };
}
