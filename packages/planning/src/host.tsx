import type { ApiClient } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";

/**
 * What the app showing the planning screens gives them (issue #241):
 * Songverse's web app, Planiverse's. Its API client, where its pages are,
 * and its sets - only Songverse has those.
 */
export interface PlanningHost {
  api: ApiClient;
  links: {
    /** Where one goes after leaving a team, */
    home: string;
    /** and after deleting one. */
    teams: string;
    organizations: string;
    team: (teamId: string) => string;
    organization: (organizationId: string) => string;
    organizationEvents: (organizationId: string) => string;
    /** One date's page (issue #575): the same path, /events/:eventId/:date, in every app. */
    eventDate: (eventId: string, date: string) => string;
    /** A series' page (issue #612): the same path, /series/:id, in every app with a date's page. */
    series: (seriesId: string) => string;
    /** The Notifications page (issue #149). */
    notifications: string;
    /** The Notifications settings card (issue #568): how each kind reaches one, and one's devices. */
    notificationSettings: string;
    /**
     * Where a notification's path goes from here (issue #241): the same in
     * both apps, but a song's, a set's or People are Songverse's.
     */
    notification: (url: string) => string;
    /**
     * Plan's Calendar section (issue #551) open on a calendar - "me",
     * "team:<id>" or "organization:<id>" - where the app has it.
     */
    calendar?: (of: string) => string;
    /**
     * Where a team's or an organisation's events and event types are made
     * and changed, when not here (issue #551): Plan's Calendar, from
     * Songverse when Plan is deployed. Null or left out: here. Answers,
     * line-ups and sets stay here either way.
     */
    manageEvents?: (of: string) => string | null;
    /**
     * Where a team is run, when not here (issue #633): Plan's team page, from
     * Oneverse when Plan is deployed. Null or left out: here. Seeing it,
     * its members and its dates, joining and leaving stay here either way.
     */
    manageTeam?: (teamId: string) => string | null;
    /** Where a new team is made, when not here (issue #633): Plan's Teams. */
    newTeam?: string | null;
  };
  /**
   * My calendar shows only the dates of the teams that use Songverse
   * (issue #551): Songverse's, where a group that only plans is Plan's.
   */
  songverseTeamsOnly?: boolean;
  /** Plan (issue #622): a team that doesn't use Plan isn't shown - its dates, its calendar, its page. */
  planTeamsOnly?: boolean;
  /**
   * A date's set: where it opens, and whether one can be made here. Null in
   * an app without sets. `songverse`, where the running order (issue #521)
   * links to play it - left out on a server without Songverse.
   */
  sets: { href: (setlistId: string) => string; canMake: boolean; songverse?: (setlistId: string) => string } | null;
  /**
   * Library > Requests (issue #644): where a song is made for a request (the
   * new-song form, filled in from it) and where a song opens. Left out in an
   * app without songs of its own: Songverse's addresses, from Oneverse.
   */
  songRequests?: { newSong: (requestId: string) => string; song: (songVersionId: string) => string };
  /** Oneverse Slides' address (issue #803), where decks and quizzes are made; null or left out on a server without it. */
  slides?: string | null;
  /** False where the app can't get notifications on the device (no service worker: Oneverse's home); the bell then only links to the settings (issue #568). */
  devicePush?: boolean;
  /** Told when one's notifications change (issue #27): the bell reads its count again at once. Without it, the bell asks every minute. */
  watchNotifications?: (onChange: () => void) => () => void;
  /** Told when a set changes in any app (issue #521): the running order reads it again. Returns how to stop. */
  watchSet?: (setlistId: string, onChange: () => void) => () => void;
}

const HostContext = createContext<PlanningHost | null>(null);

export function PlanningProvider({ host, children }: { host: PlanningHost; children: ReactNode }) {
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>;
}

export function usePlanning(): PlanningHost {
  const host = useContext(HostContext);
  if (!host) throw new Error("The planning screens need a PlanningProvider");
  return host;
}

/** A link the host gave: in the app, or to another one (a set in Songverse, from Planiverse). */
export function HostLink({ href, ...props }: { href: string } & Omit<ComponentProps<"a">, "href">) {
  if (/^https?:\/\//.test(href)) return <a href={href} {...props} />;
  const [to, hash] = href.split("#");
  return <Link to={to} hash={hash} {...props} />;
}
