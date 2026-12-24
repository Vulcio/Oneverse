export type OwnershipScope = "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";

/** Who shared a song with you (issue #77), and whether to edit. */
export interface SharedBy {
  id: string;
  displayName: string;
  canEdit: boolean;
  /** Shared with one of the viewer's teams (issue #331), rather than with them: which. */
  team?: { id: string; name: string };
  /** Shared with one of the viewer's organisations (issue #350), to view: which. */
  organization?: { id: string; name: string };
}

/** Someone in Songverse (People, issue #77). */
export interface Person {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface PeopleOverview {
  people: (Person & { connectionId: string })[];
  /** Asking to connect with you. */
  incoming: { id: string; createdAt: string; from: Person }[];
  /** You asked, and they haven't said yes yet: by the address you typed, or the teammate you picked (their address stays theirs, issue #661). */
  outgoing: { id: string; createdAt: string; email: string | null; person: Person | null }[];
  /** People from your teams you're not connected to. */
  suggestions: Person[];
}

export interface SongShare {
  user: Person;
  canEdit: boolean;
}

/** A team a song is shared with (issue #331): everyone in it views it; to edit, its admins edit it. */
export interface SongTeamShare {
  team: { id: string; name: string };
  canEdit: boolean;
}

/** An organisation a song is shared with (issue #350): everyone in it views it. */
export interface SongOrganizationShare {
  organization: { id: string; name: string };
}

/** Moving a song to a team (issue #331): done, or offered to the team's admins. */
export interface SongMoveResult {
  moved: boolean;
}

/** Someone, a team or an organisation something is shared with: a songbook (issue #211), a set (issue #921). */
export interface ShareByName {
  canEdit: boolean;
  user: Person | null;
  team: { id: string; name: string } | null;
  /** Shared with a whole organisation, to view (issue #620). Left out by an older API. */
  organization?: { id: string; name: string } | null;
}

/** Who to share something with by name, or to stop sharing it with. */
export type ShareTarget = { userId: string } | { teamId: string } | { organizationId: string };
