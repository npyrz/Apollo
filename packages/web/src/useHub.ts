import type { HubState } from "@apollo-hub/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, HubError } from "./api.js";

export interface HubView {
  state: HubState | null;
  online: boolean;
  reload: () => Promise<void>;
}

/** Keeps this screen in step with the hub, through sleep and lost signal. */
export function useHub(onSignedOut: () => void): HubView {
  const [state, setState] = useState<HubState | null>(null);
  const [online, setOnline] = useState(true);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    // Replies can arrive out of order. Only the newest request may win.
    const mine = ++latest.current;
    try {
      const next = await call<HubState>("GET", "/state");
      if (mine === latest.current) {
        setState(next);
        setOnline(true);
      }
    } catch (e) {
      if (e instanceof HubError && e.status === 401) onSignedOut();
      else if (mine === latest.current) setOnline(false);
    }
  }, [onSignedOut]);

  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      source = new EventSource("/api/events");
      // Fetching after the line is open means no change can fall in between.
      source.onopen = () => void reload();
      source.onmessage = () => void reload();
      source.onerror = () => {
        void reload();
        // The browser retries a dropped line itself, but not a refused one.
        if (source.readyState === EventSource.CLOSED)
          retry = setTimeout(connect, 3000);
      };
    };
    // Phones cut the line when the screen goes off and don't always say so.
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(retry);
      source.close();
      connect();
    };

    void reload();
    connect();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      clearTimeout(retry);
      source.close();
    };
  }, [reload]);

  return { state, online, reload };
}
