import { useEffect, useLayoutEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import type { BackendEvents } from "../types/events";

export function useTauriEvent<E extends keyof BackendEvents>(
  event: E,
  handler: (payload: BackendEvents[E]) => void,
  onListening?: () => void,
) {
  const handlerRef = useRef(handler);
  const onListeningRef = useRef(onListening);
  useLayoutEffect(() => {
    handlerRef.current = handler;
    onListeningRef.current = onListening;
  });

  useEffect(() => {
    let mounted = true;
    const stop = listen<BackendEvents[E]>(event, ({ payload }) => {
      if (mounted) handlerRef.current(payload);
    });
    void stop.then(() => {
      if (mounted) onListeningRef.current?.();
    });
    return () => {
      mounted = false;
      void stop.then((unlisten) => unlisten());
    };
  }, [event]);
}
