import { useEffect, useLayoutEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import type { BackendEvents } from "../types/events";

export function useTauriEvent<E extends keyof BackendEvents>(
  event: E,
  handler: (payload: BackendEvents[E]) => void,
) {
  const handlerRef = useRef(handler);
  useLayoutEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    let mounted = true;
    const stop = listen<BackendEvents[E]>(event, ({ payload }) => {
      if (mounted) handlerRef.current(payload);
    });
    return () => {
      mounted = false;
      void stop.then((unlisten) => unlisten());
    };
  }, [event]);
}
