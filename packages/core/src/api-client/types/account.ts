import type { AccountThemeValue, AppModeValue, CapoDisplayModeValue, ChordDiagramsValue, ChordNotationValue, LiveViewValue, TechRoleValue } from "../../constants/index.js";
import type { FeatureKey } from "../../features/index.js";
import type { DisplaySettings } from "./charts.js";

export interface TransferLink {
  transferUrl: string;
  expiresAt: string;
}

export interface TransferPreview {
  fromDisplayName: string;
  expiresAt: string;
  songCount: number;
  arrangementCount: number;
  songbookCount: number;
  tagCount: number;
  setCount: number;
  storageBytes: number;
}

/** One of Oneverse's apps (issue #552): its hub, Plan, Songverse, the screens' console and Slides (issue #646). */
export type AppKey = "oneverse" | "plan" | "songverse" | "screen" | "slides";

/**
 * An app someone can open (issue #552): deployed (its address set on the
 * API), and allowed by their roles. The hub's tiles and every app's
 * switcher read the same list, in this order: Oneverse, Plan, Songverse,
 * Screen, Slides.
 */
export interface AppLink {
  app: AppKey;
  /** Its address, without a trailing slash. */
  url: string;
  /** Songverse not theirs yet (issue #622): its page offers to turn it on. Left out of the switcher. */
  turnOn?: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  /** The name in two parts (issue #540): what was set, else displayName split at its first space. */
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  locale: string;
  /** Light or dark in every app (issue #540); null follows each device. */
  theme: AccountThemeValue | null;
  isGlobalAdmin: boolean;
  /** From their roles, or their teams' (issue #160). */
  isReviewer: boolean;
  canSeparateStems: boolean;
  /** May upload audio files (issue #183): a role's, or a global admin. */
  canUploadAudio: boolean;
  /** Their roles' names, their own and their teams'. */
  roles: string[];
  permissions: string[];
  /** Built-in instruments' keys, then the ids of those an admin added (issue #166). */
  instruments: string[];
  techRoles: TechRoleValue[];
  /** Ask them what they play or do (issue #109): nothing said yet, and not skipped lately. Left out by an older API. */
  askProfile?: boolean;
  /** Signed up asking for an organisation, not approved yet (issue #533): only where it stands is open to them. */
  awaitingApproval?: boolean;
  /**
   * Songverse (issue #622): whether they have it and how - everyone on a
   * server without organisations, a global admin, a team that uses it, or
   * their own turned on (`personal`). Left out by an older API: they have it.
   */
  songverse?: { has: boolean; from: "everyone" | "admin" | "team" | "personal" | null; personal: boolean };
  /** Features not ready for everyone that are open to them (Admin > Features): all of them for a global admin. */
  features?: FeatureKey[];
  /** With a capo: chords as they sound, or the shapes a guitarist plays. */
  capoDisplayMode: CapoDisplayModeValue;
  /** Chord names in letters or solfège. */
  chordNotation: ChordNotationValue;
  /** How songs read in Live unless chosen for a song (issue #155). */
  liveView: LiveViewValue;
  /** Chord diagrams beside every chart (issue #207). */
  chordDiagrams: ChordDiagramsValue;
  /** Chords coloured by family (issue #9). */
  chordColors: boolean;
  /** Chord diagrams mirrored for a left-handed player, and each instrument's tuning (issue #207). */
  leftHanded: boolean;
  /** Calendars' first day of the week (issue #235): 0 Sunday, 1 Monday, 6 Saturday; null from the language. */
  weekStartsOn: 0 | 1 | 6 | null;
  guitarTuning: string;
  ukuleleTuning: string;
  /** Piano diagrams' options (issue #207 phase 4). */
  pianoSmooth: boolean;
  pianoHands: string;
  pianoNoteNames: string;
  /** What the Display panel changed for each mode (issue #209): over the account's settings above. */
  displaySettings?: Partial<Record<AppModeValue, DisplaySettings>>;
}

/** An outside app - an AI agent - someone let act for them (issue #751), on the account page. */
export interface ConnectedApp {
  clientId: string;
  name: string;
  /** Where it comes from: its metadata document's host (claude.ai), else its own address's. */
  host: string | null;
  /** Its host is proven (a metadata document at that address), not only said by the app. */
  verified: boolean;
  scopes: string[];
  connectedAt: string;
  lastUsedAt: string | null;
}

export interface AuthPublicConfig {
  hasGoogleAuth: boolean;
  /** Only invited people can create an account (issue #198). */
  signupInviteOnly: boolean;
  /** Anyone else may sign up by asking for an organisation, approved by a global admin (issue #533). */
  signupOrganizationRequests?: boolean;
  /** Addresses are suggested as they're typed (issue #533). */
  addressSuggestions?: boolean;
}

/** An invitation to create an account (issue #198), as Admin > Users lists it. */
export interface SignupInvitationSummary {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  invitedBy: { id: string; displayName: string } | null;
  /** The web app's page for it, to copy and send by other means. */
  link: string;
}

/** What an invitation's page shows before signing up. */
export interface SignupInvitationPreview {
  email: string;
  status: "pending" | "expired" | "accepted";
}

/** An address the lookup suggests as it's typed (issue #533): France's national base, or OpenStreetMap through Photon. */
export interface AddressSuggestion {
  label: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  source: "ban" | "photon";
}

/** What's running (issue #164): GET /health's answer, and Admin's. */
export interface ServerVersionInfo {
  /** The release's version (`0.9.0`), or the one being prepared as `0.9.0-dev` for a build that isn't a release. */
  version: string;
  /** The commit it was built from, when the build was told. */
  commit: string | null;
  /** The database's latest migration. */
  migration: string | null;
}
