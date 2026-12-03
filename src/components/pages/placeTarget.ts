import type { DragEndEvent, DragMoveEvent } from "@dnd-kit/core";
import { getEventCoordinates } from "@dnd-kit/utilities";
import { isInside } from "../../lib/pageIds";
import type { PlaceSide } from "../../lib/pageTree";

/** The share of a row's height, at its top and at its bottom, that places a drop next to the row instead of inside it. */
const EDGE = 0.25;

/**
 * The tree row a page dropped now goes next to, and on which side: the
 * pointer is near that row's top or bottom edge. Null when the drop goes
 * inside the row under the pointer instead, or there is none. An `edge` of
 * 0.5 leaves no inside: every drop goes next to a row.
 */
export function placeTarget(
  event: DragMoveEvent | DragEndEvent,
  edge = EDGE,
): { id: string; side: PlaceSide } | null {
  const { over, active, activatorEvent, delta } = event;
  const id: unknown = over?.data.current?.placeId;
  const dragged: unknown = active.data.current?.id;
  if (!over || typeof id !== "string" || typeof dragged !== "string") {
    return null;
  }
  // A page cannot go among its own sub-pages
  if (isInside(id, dragged)) return null;
  // A mouse or a finger
  const start = activatorEvent && getEventCoordinates(activatorEvent);
  if (!start) return null;
  const y = start.y + delta.y;
  const { top, height } = over.rect;
  if (y < top + height * edge) return { id, side: "before" };
  if (y >= top + height * (1 - edge)) return { id, side: "after" };
  return null;
}
