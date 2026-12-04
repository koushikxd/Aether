import type { DragEndEvent, DragMoveEvent } from "@dnd-kit/core";
import { getEventCoordinates } from "@dnd-kit/utilities";
import { isInside } from "../../lib/pageIds";
import type { PlaceSide } from "../../lib/pageTree";

const EDGE = 0.25;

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
  if (isInside(id, dragged)) return null;
  const start = activatorEvent && getEventCoordinates(activatorEvent);
  if (!start) return null;
  const y = start.y + delta.y;
  const { top, height } = over.rect;
  if (y < top + height * edge) return { id, side: "before" };
  if (y >= top + height * (1 - edge)) return { id, side: "after" };
  return null;
}
