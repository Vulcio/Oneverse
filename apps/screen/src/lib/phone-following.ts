import { ApiError, SYNC_PATH, type PhoneContent, type PhoneLinkOpened, type PhonePlace, type SyncClientMessage, type SyncServerMessage } from "@oneverse/core";
import { getApiUrl } from "@oneverse/app/public-env";
import { useEffect, useState } from "react";
import { apiClient } from "#/lib/api-client";

/** A ping keeps the phone counted among those following; an answer says the connection is alive. */
const PING_MS = 15_000;
const SILENT_MS = 40_000;

export type PhoneFollowing =
  | { status: "loading" }
  /** Nothing is shared with this code; or too many phones are, or are opening it, at once. */
  | { status: "missing" | "full" | "busy" }
  | { status: "following"; set: PhoneLinkOpened["set"]; content: PhoneContent; at: PhonePlace; online: boolean };

/**
 * What a phone following a set shows (issue #818): its code opened once, then
 * heard on /sync. What was last shown stays while it reconnects - by itself,
 * and at once when the phone is picked up again.
 */
export function usePhoneFollowing(code: string): PhoneFollowing {
  const [state, setState] = useState<PhoneFollowing>({ status: "loading" });
  useEffect(() => {
    let stopped = false;
    let opened: PhoneLinkOpened | null = null;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    let heardAt = 0;

    const offline = () => setState((now) => (now.status === "following" ? { ...now, online: false } : now));
    // Spread out: a room's phones all lose the server at the same moment.
    const again = () => {
      clearTimeout(retry);
      if (!stopped) retry = setTimeout(() => void connect(), Math.min(10_000, 500 * 2 ** attempts++) * (0.5 + Math.random()));
    };
    const stop = () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(ping);
      socket?.close();
    };
    const send = (message: SyncClientMessage) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message));

    const connect = async () => {
      clearTimeout(retry);
      try {
        opened ??= await apiClient.openPhoneLink(code);
      } catch (error) {
        if (stopped) return;
        if (error instanceof ApiError && error.status === 404) {
          setState({ status: "missing" });
          return stop();
        }
        if (error instanceof ApiError && error.status === 429) setState({ status: "busy" });
        return again();
      }
      if (stopped) return;
      const { set, token } = opened;
      const mine = new WebSocket(`${getApiUrl().replace(/^http/, "ws")}${SYNC_PATH}`);
      socket = mine;
      heardAt = Date.now();
      mine.onopen = () => send({ type: "phone-watch", token });
      mine.onmessage = (event) => {
        heardAt = Date.now();
        const message = JSON.parse(String(event.data)) as SyncServerMessage;
        if (message.type === "error" && message.code === "full") {
          setState({ status: "full" });
          return stop();
        }
        if (message.type !== "phone") return;
        attempts = 0;
        setState((now) => ({ status: "following", set, content: message.content ?? (now.status === "following" ? now.content : { kind: "waiting" }), at: message.at, online: true }));
        if (message.content?.kind === "ended") stop();
      };
      mine.onclose = () => {
        if (stopped || socket !== mine) return;
        offline();
        again();
      };
    };

    const ping = setInterval(() => {
      if (socket?.readyState !== WebSocket.OPEN) return;
      // A connection the network dropped without a word.
      if (Date.now() - heardAt > SILENT_MS) return socket.close();
      send({ type: "ping", id: 0, sent: Date.now() });
    }, PING_MS);
    // Picked up again, or back in reach: now, not at the next try.
    const wake = () => {
      if (stopped || document.visibilityState !== "visible") return;
      if (socket && socket.readyState <= WebSocket.OPEN && Date.now() - heardAt < SILENT_MS) return;
      const old = socket;
      socket = null;
      old?.close();
      void connect();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    void connect();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [code]);
  return state;
}
