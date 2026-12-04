import { createHandle } from "../../lib/handle";
import type { PlaceSide } from "../../lib/pageTree";

export const pageList = createHandle<{
  step: (delta: 1 | -1) => void;
  focus: () => void;
  blur: () => void;
  hasFocus: () => boolean;
  contains: (node: Node) => boolean;
  expand: (id: string) => void;
  place: (ids: string[], target: string, side: PlaceSide) => Promise<boolean>;
}>();
