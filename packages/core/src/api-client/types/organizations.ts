import type { OrganizationKind, OrganizationMode, OrganizationSize, TeamJoining } from "../../requests/organizations.js";
import type { SongbookReaders } from "../../requests/songbooks.js";
import type { SecuritySetting } from "./admin.js";
import type { TeamPosition, TeamRole } from "./teams.js";

/** An organisation (issue #241) one is in. */
export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string | null;
  currentUserRole: TeamRole;
  memberCount: number;
  teamCount: number;
  /** A Bible in its teams' members' sidebar (issue #310), turned on by its admins. */
  bible?: boolean;
}

/** GET /organizations: the instance's mode, whether one may create one, and one's own. */
export interface MyOrganizations {
  mode: OrganizationMode;
  canCreate: boolean;
  /** Ask for one instead (issue #364): a global admin reviews it. */
  canRequest?: boolean;
  organizations: OrganizationSummary[];
  /** What one asked for and isn't made yet: waiting, or declined lately. */
  requests?: OrganizationRequestView[];
}

/** An organisation asked for (issue #364). */
export interface OrganizationRequestView {
  id: string;
  name: string;
  description: string | null;
  kind: OrganizationKind;
  city: string;
  /** Its address and the person responsible (issue #533); older requests have none. */
  street: string | null;
  postalCode: string | null;
  country: string | null;
  responsibleFirstName: string | null;
  responsibleLastName: string | null;
  /** Sent with the account, at sign-up: its approval lets them in (issue #533). */
  atSignup: boolean;
  /** A phone number, E.164 ("+33612345678"). */
  phone: string | null;
  /** Whether the address lookup found the address when it was sent, and as what ("8 Quai des Chartrons 33000 Bordeaux · BAN"); null: not looked up. */
  addressFound: boolean | null;
  addressFoundAs: string | null;
  contactName: string;
  contactEmail: string;
  website: string | null;
  peopleCount: OrganizationSize | null;
  duplicateNote: string | null;
  /** The organisations and waiting requests it looks like. */
  looksLike: OrganizationLookalike[];
  status: "PENDING" | "APPROVED" | "DECLINED";
  declineReason: string | null;
  reviewedAt: string | null;
  organizationId: string | null;
  createdAt: string;
}

export interface OrganizationLookalike {
  source: "organization" | "request";
  id: string;
  name: string;
  city: string | null;
  /** "same": nearly the same name at the same address, refused (issue #533); "close": sent only with a note. */
  match?: "same" | "close";
}

/** GET /organizations/requests/mine (issue #533): one's own requests, and whether one waits for one to be approved. */
export interface MyOrganizationRequests {
  awaitingApproval: boolean;
  requests: OrganizationRequestView[];
}

/** Admin > Organisations: the requests waiting, and the last ones reviewed. */
export interface AdminOrganizationRequests {
  pending: AdminOrganizationRequest[];
  reviewed: AdminOrganizationRequest[];
}

export interface AdminOrganizationRequest extends OrganizationRequestView {
  requestedBy: { id: string; displayName: string; email: string; emailVerified?: boolean };
  reviewedBy: { id: string; displayName: string } | null;
}

/** An organisation's admins' setup checklist (issue #364): what's done. */
export interface OrganizationSetup {
  dismissed: boolean;
  invited: boolean;
  teams: boolean;
  roles: boolean;
  storage: boolean;
  sonic: boolean;
  /** Whether this server lets organisations use their own bucket, and their own Sonic server. */
  storageAllowed: boolean;
  sonicAllowed: boolean;
}

/** A team of an organisation, as its members see it. */
export interface OrganizationTeam {
  id: string;
  name: string;
  color: string | null;
  avatarUrl: string | null;
  memberCount: number;
  /** Whether one is in it. */
  mine: boolean;
  usesSongverse: boolean;
  /** Shown in Plan (issue #622). */
  usesPlan?: boolean;
  /** The group it's under, if any. */
  parentId: string | null;
  /** Its members' offers wait for an admin to confirm them (issue #559). */
  confirmOffers?: boolean;
  /** How the organisation's members join it (issue #664); a HIDDEN one is listed only to its members and the organisation's admins. */
  joining?: TeamJoining;
  /** One's own ask to join it, if any (issue #664): waiting, or declined (with why). */
  myRequest?: { status: "PENDING" | "DECLINED"; declineReason: string | null } | null;
  /** Asks waiting for its admins: for those who run it only. */
  pendingRequests?: number;
  /** Its own positions, parts an event can ask it for. */
  positions: TeamPosition[];
}

/** Someone asking to join a team (issue #664), as its admins see them. */
/** An organisation's songbooks as its page shows them (issue #665). */
export interface OrganizationSongbookAccess {
  /** The viewer is one of its admins: they say who reads each, and answer the asks. */
  manages: boolean;
  /** The one songs made for the organisation go in (issue #1081). */
  defaultSongbookId: string | null;
  songbooks: {
    id: string;
    name: string;
    /** Started from a catalogue: its numbers are the printed book's, so it can't be the default. */
    fromCatalog: boolean;
    readers: SongbookReaders;
    /** The teams of it the viewer runs: what each has of it, and its ask. */
    teams: {
      teamId: string;
      teamName: string;
      usesSongverse: boolean;
      has: "edit" | "read" | null;
      request: { canEdit: boolean; status: "PENDING" | "DECLINED"; declineReason: string | null } | null;
    }[];
    /** The asks waiting, for its admins. */
    requests: {
      id: string;
      canEdit: boolean;
      message: string | null;
      status: "PENDING";
      declineReason: null;
      createdAt: string;
      team: { id: string; name: string };
      askedBy: { id: string; displayName: string } | null;
    }[];
  }[];
}

export interface OrganizationDetail extends OrganizationSummary {
  teams: OrganizationTeam[];
  kind?: string | null;
  city?: string | null;
  /** Its admins and this server's only (issue #661). */
  contactName?: string | null;
  contactEmail?: string | null;
  website?: string | null;
  /** Songs a set of its teams may ask for (issue #621): null no limit, 0 none. */
  songRequestsPerSet?: number | null;
  /** What its and its teams' images and videos are kept as (issue #910); null: the server's. */
  mediaMaxSide?: number | null;
  mediaMaxPictureMb?: number | null;
  mediaMaxVideoMb?: number | null;
  /** Its admins' checklist; null for its members. */
  setup?: OrganizationSetup | null;
}

/** Other people are shown by name and picture, never their address (issue #661). */
export interface OrganizationMember {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: TeamRole;
  joinedAt: string;
}

/** Admin > Organisations (issue #241): the mode and who may create one, where each comes from, and every organisation. */
export interface AdminOrganizations {
  source: "database" | "env" | "none";
  settings: {
    mode: SecuritySetting<OrganizationMode>;
    anyoneCreates: SecuritySetting<boolean>;
    /** Organisations may keep their teams' files in their own bucket (issue #206). */
    ownStorage: SecuritySetting<boolean>;
    /** With anyone allowed, each is asked for and reviewed first (issue #364). */
    reviewRequests: SecuritySetting<boolean>;
    /** Addresses suggested as they're typed, and looked up when a request is sent (issue #533). */
    addressLookup?: SecuritySetting<boolean>;
    /** The Photon server asked for addresses outside France. */
    photonUrl?: SecuritySetting<string>;
    /** French addresses from the Base Adresse Nationale (IGN's Géoplateforme). */
    addressLookupFrance?: SecuritySetting<boolean>;
  };
  /** Planiverse's address (PLANIVERSE_URL, set where it's deployed), or null: not deployed. */
  planiverseUrl: string | null;
  organizations: AdminOrganization[];
}

export interface AdminOrganization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  memberCount: number;
  teamCount: number;
  admins: { id: string; displayName: string; email: string }[];
}
