import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { PlanningHost } from "./host";

/** An address with one more search parameter. */
function withParam(href: string, name: string, value: string): string {
  return `${href}${href.includes("?") ? "&" : "?"}${name}=${encodeURIComponent(value)}`;
}

/**
 * Where an event is changed, its editor open (issue #599): a team's or an
 * organisation's calendar, in Plan's Calendar where the app has it or sends
 * events there (`manageEvents`). For a date's page, which leads to its series.
 */
export function editEventHref(links: PlanningHost["links"], event: { id: string; teamId: string; organizationId: string | null }): string {
  const of = event.organizationId ? `organization:${event.organizationId}` : `team:${event.teamId}`;
  const there = links.manageEvents?.(of) ?? (links.calendar ? withParam(links.calendar(of), "tab", "events") : event.organizationId ? links.organizationEvents(event.organizationId) : links.team(event.teamId));
  return withParam(there, "edit", event.id);
}

/**
 * Opens the event that `?edit=` names (issue #599), once its calendar has
 * it: what `editEventHref` leads to. Only where the events are changed.
 */
export function useEditFromLink<T extends { id: string }>(events: readonly T[], open: (event: T) => void, allowed: boolean) {
  const asked = useRouterState({
    select: (state) => {
      const value = (state.location.search as Record<string, unknown>).edit;
      return typeof value === "string" || typeof value === "number" ? String(value) : null;
    },
  });
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!asked || !allowed || opened.current === asked) return;
    const event = events.find((one) => one.id === asked);
    if (!event) return;
    opened.current = asked;
    open(event);
  }, [asked, allowed, events]);
}
