import type { OperatorHost, OperatorLive, PhoneSharing } from "@oneverse/operator/host";
import { phoneSharing } from "@oneverse/operator/lib/api-host";
import { useRouteContext } from "@tanstack/react-router";
import { useMemo } from "react";
import { holdScreens, leadSync, presentScreens, sendStage, takeScreens, useSync, pointScreens, reconnectSync } from "#/lib/sync-client";
import { apiClient } from "#/lib/api-client";

/** The set shared to phones (issue #818); undefined where that isn't open to them yet (Admin > Features). */
export function usePhoneSharing(setId: string): PhoneSharing | undefined {
  const { session } = useRouteContext({ from: "/_protected" });
  const open = !!session.features?.includes("phones");
  return useMemo(() => (open ? phoneSharing(apiClient, setId) : undefined), [open, setId]);
}

const hosts = new Map<string, OperatorHost>();

/**
 * Songverse's sync client as the operator's host (issue #305), for a set:
 * the console on /sets/$id/operate, which adds what it does through the API
 * (operatorApiHost), and the present controls at the bottom of Live. One per
 * set, so it's the same between renders.
 */
export function songverseOperatorHost(setId: string): OperatorHost {
  let host = hosts.get(setId);
  if (!host) {
    host = {
      useLive: (): OperatorLive => {
        const sync = useSync();
        return { ...sync, ready: sync.setId === setId && sync.status === "on" };
      },
      present: presentScreens,
      hold: holdScreens,
      point: pointScreens,
      takeScreens,
      sendStage,
      lead: leadSync,
      reconnect: reconnectSync,
    };
    hosts.set(setId, host);
  }
  return host;
}
