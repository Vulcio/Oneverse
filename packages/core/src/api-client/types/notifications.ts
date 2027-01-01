import type { AnnouncementTexts, BackgroundTaskKind, NotificationData, NotificationKind, NotificationPreferences, QuietHours } from "../../notifications/index.js";
import type { AnnouncementAudience } from "../../requests/announcements.js";
import type { SecuritySetting } from "./admin.js";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  data: NotificationData;
  /** Where it leads in the web app. */
  url: string | null;
  read: boolean;
  createdAt: string;
}

/** A background task one started that's still going (issue #1098). */
export interface BackgroundTask {
  id: string;
  kind: BackgroundTaskKind;
  /** What it's about: a song's title, a songbook's name, a file's. */
  subject: string;
  /** Where it's followed, as a notification's: a path of Songverse's, or a whole address. */
  url: string | null;
  /** "refining": what it makes can be used already, a finer version is coming. */
  step: "waiting" | "working" | "refining";
  /** How far, when it's counted. */
  done: number | null;
  total: number | null;
  startedAt: string;
}

export interface MyBackgroundTasks {
  running: BackgroundTask[];
  /** Notifications of those over that no page has said in a toast yet, oldest first. */
  over: AppNotification[];
}

export interface NotificationPage {
  items: AppNotification[];
  /** Older ones to load. */
  more: boolean;
  unread: number;
}

/** How each kind of notification reaches someone, and whether this server emails at all (Admin > Notifications). */
export interface MyNotificationPreferences {
  kinds: NotificationPreferences;
  quiet: QuietHours | null;
  emailAvailable: boolean;
  /** The server's VAPID public key, to turn a device on; null: push isn't set up. */
  pushKey: string | null;
  /** Admin of a team or an organisation (issue #540): "Teams you run" is shown. Left out by an older API. */
  runsTeams?: boolean;
  /** A server admin: asks for an organisation reach them. */
  serverAdmin?: boolean;
}

/** A device someone turned notifications on for (issue #236). */
export interface PushDevice {
  id: string;
  endpoint: string;
  label: string | null;
  createdAt: string;
  lastPushedAt: string | null;
  /** Why the last push to it failed, if it did (issue #237): cleared by one that works. */
  lastError: string | null;
  lastErrorAt: string | null;
}

/** An announcement (issue #536): a draft, or sent (and to how many people). */
export interface Announcement {
  id: string;
  texts: AnnouncementTexts;
  audience: AnnouncementAudience;
  organizationId: string | null;
  organizationName: string | null;
  /** The team whose admins wrote it, for its members. */
  teamId: string | null;
  teamName: string | null;
  /** TEAMS: which teams' members (a team since deleted has no name), and the groups under them too. */
  teams: { id: string; name: string | null }[];
  withSubgroups: boolean;
  /** The release it was drafted for, when a release drafted it. */
  release: string | null;
  createdBy: { id: string; displayName: string } | null;
  sentAt: string | null;
  /** Sent: how many it went to; a draft: how many it would go to now. */
  recipients: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationServerSettingsSummary {
  source: "database" | "env" | "none";
  settings: { emailEnabled: SecuritySetting<boolean> };
  push: {
    source: "database" | "env" | "none";
    ready: boolean;
    publicKey: string | null;
    hasDatabasePrivateKey: boolean;
    /** Set up, but not usable by the API (a saved key it can't decrypt). */
    error: string | null;
    subject: string | null;
    subjectEnv: string | null;
  };
}
