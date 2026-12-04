import { useEffect } from "react";
import { isAndroid } from "../../lib/platform";
import { onSystemBack } from "../../services/system";
import { useLatest } from "../editor/useLatest";

export function useSystemBack(handler: (() => void) | null) {
  const handlerRef = useLatest(handler);
  const active = isAndroid && handler !== null;

  useEffect(() => {
    if (!active) return undefined;
    let unregister: (() => Promise<void>) | null = null;
    let stopped = false;
    const logFailure = (error: unknown) =>
      console.error("Could not handle the system Back button", error);
    onSystemBack(() => handlerRef.current?.()).then((stop) => {
      if (stopped) stop().catch(logFailure);
      else unregister = stop;
    }, logFailure);
    return () => {
      stopped = true;
      unregister?.().catch(logFailure);
    };
  }, [active, handlerRef]);
}
