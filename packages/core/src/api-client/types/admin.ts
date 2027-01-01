import type { SaveAuthConfigSchema, SaveStorageConfigSchema, UpdateUserByAdminSchema } from "../../requests/index.js";
import type { MetadataCapability, MetadataProviderKey } from "../../schemas/metadata.js";
import type { SongProviderHook } from "../../song-provider/index.js";
import type { z } from "zod";
import type { ServerVersionInfo } from "./account.js";
import type { CustomInstrument } from "./charts.js";
import type { StorageConfigSource } from "./storage.js";

export interface AdminCommandResult {
  ok: boolean;
  command: string;
  stdout: string;
  stderr: string;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  isGlobalAdmin: boolean;
  /** From their roles, or their teams'. */
  isReviewer: boolean;
  /** Their own roles (issue #160). */
  roles: { id: string; name: string }[];
  /** The roles their teams give them. */
  teamRoles: { id: string; name: string; teamName: string }[];
  createdAt: string;
  bannedAt: string | null;
  banReason: string | null;
  /** Set while the account awaits a content transfer. */
  deletedAt: string | null;
  transferExpiresAt: string | null;
  usedBytes: number;
  /** Null means unlimited (global admins). */
  limitBytes: number | null;
  teamCount: number;
  songCount: number;
  /** How they sign in (issue #640): Google sign-in with an account's address joins that account. */
  signInMethods: ("password" | "google" | "passkey")[];
}

export type UpdateUserByAdminInput = z.input<typeof UpdateUserByAdminSchema>;

/** Admin > Stem separation (issue #63). */
export interface StemSeparationSummary {
  source: "database" | "env" | "none";
  apiUrl: string | null;
  hasDatabaseKey: boolean;
  hasKey: boolean;
  fastModel: string;
  hqModel: string;
  hqEnabled: boolean;
  monthlyLimit: number | null;
  signedCallbacks: boolean;
  /** Whether the instance has its own server: optional, teams and organisations may run theirs (issue #300). */
  configured: boolean;
  /** Teams and organisations may connect their own Sonic servers, and on private or local addresses. */
  ownServers: boolean;
  ownServersPrivate: boolean;
  /** What the server is used for (issue #1091), each on its own. */
  stemsEnabled: boolean;
  sheetsEnabled: boolean;
}

export type StemSeparationTest =
  | {
      ok: true;
      health: Record<string, unknown>;
      models: { models: string[]; default: string; hq_default: string; devices: string[]; default_device: string };
      /** Its API's version (Sonic 1.6 and later say it), and whether it finds beats and bars (1.5 and later); null when it doesn't say. */
      version: string | null;
      beats: boolean | null;
      /** Whether it names the chords it hears (1.7 and later, when its own admin turned that on); null when it doesn't say. */
      chords: boolean | null;
      /** Its sheet music converter's version (issue #1062); null without one. */
      converter: string | null;
    }
  | { ok: false; error: string };

/** A team's or an organisation's own Sonic server (issue #300), as its admins see it: never its key. */
export interface SonicServerSummary {
  /** Whether Admin lets teams and organisations connect their own, and on private or local addresses. */
  allowed: boolean;
  allowPrivate: boolean;
  server: { apiUrl: string; hasKey: boolean; fastModel: string | null; hqModel: string | null; hqEnabled: boolean; monthlyLimit: number | null; stemsEnabled: boolean; sheetsEnabled: boolean; updatedAt: string } | null;
}

/** Admin > Songverse Sonic's list of the servers teams and organisations connected. */
export interface ConnectedSonicServer {
  id: string;
  owner: { kind: "team" | "organization"; id: string; name: string };
  apiUrl: string;
  separations: number;
  updatedAt: string;
}

export type SonicServerOwnerRef = { teamId: string } | { organizationId: string };

/** Admin > Instruments: who plays it. */
export interface AdminCustomInstrument extends CustomInstrument {
  userCount: number;
}

/** Admin > Roles (issue #160): what a role allows, and how many have it. */
export interface AdminRole {
  id: string;
  name: string;
  description: string;
  /** "REVIEWER" | "STEM_SEPARATION" | "SHEET_CONVERSION"…: can't be deleted. */
  builtIn: string | null;
  canReview: boolean;
  canSeparateStems: boolean;
  /** Makes sheet music from the PDFs of the songs they can edit (issue #1091). */
  canConvertSheets: boolean;
  /** Lossless audio uploads keep their original, as FLAC (issue #182). */
  canKeepLosslessAudio: boolean;
  /** Uploads audio files (issue #183); recording in Songverse needs no role. */
  canUploadAudio: boolean;
  /** Controls what's presented on the screens of the sets they can open (issue #305). */
  canOperateScreens: boolean;
  /** Moves the screens of the sets they can open to the next or previous song or section (issue #322). */
  canCue: boolean;
  /** Changes what the screens of the sets they can open draw - their layers and overlays - without presenting (issue #322). */
  canRoute: boolean;
  /** Pairs, changes and disconnects the screens of their teams and organisations, without being their admin (issue #322). */
  canManageScreens: boolean;
  /** Manages the registrations of their teams' and organisations' events, without being their admin (issue #593). */
  canManageRegistrations: boolean;
  /** Makes, gives away and deletes their organisations' sets, and names the teams that change them (issue #1037). */
  canManageOrganizationSets: boolean;
  /** Connects an organisation's own bucket for its teams' files, as its admin (issue #206). */
  canUseOwnStorage: boolean;
  /** A team's or an organisation's admins give it to their own members, on their team or organisation only (issue #270). */
  teamAssignable: boolean;
  /** Null: Admin > Songverse Sonic's. */
  stemSeparationMonthlyLimit: number | null;
  /** A storage tier (MB). */
  storageLimitMb: number | null;
  permissions: string[];
  userCount: number;
  teamCount: number;
}

/** Admin > Teams (issue #160). */
export interface AdminTeamSummary {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  avatarUrl: string | null;
  createdAt: string;
  memberCount: number;
  songCount: number;
  roles: { id: string; name: string }[];
  /** Its pool: what's on its songs, and its limit. */
  usedBytes: number;
  limitBytes: number;
}

/** Admin > Security (issue #113): each setting's value, and whether it comes from the database, its env var or the default. */
/** Admin > Collaboration (issue #27). */
export interface CollaborationSettingsSummary {
  source: "database" | "env" | "none";
  settings: { liveCoEditing: SecuritySetting<boolean> };
}

/** Admin > Error reporting (issue #469): each setting, and whether it comes from the database, its env var or the default; `on` once a DSN is set. */
export interface ErrorReportingSummary {
  source: "database" | "env" | "none";
  on: boolean;
  settings: { dsn: SecuritySetting<string | null>; browsers: SecuritySetting<boolean>; environment: SecuritySetting<string> };
}

/** A Song provider plugin's server (issue #157), as Admin > Plugins shows it: its key is never sent back. */
export interface SongProviderSourceSummary {
  id: string;
  name: string;
  apiUrl: string;
  hasApiKey: boolean;
  allowPrivate: boolean;
  hooks: SongProviderHook[];
  provides: SongProviderHook[];
  enabled: boolean;
  lastError: string | null;
  checkedAt: string | null;
}

/** A plugin in Admin > Plugins (issue #157): for 1.0, the built-in ones. */
export interface PluginSummary {
  id: string;
  version: string;
  label: string;
  description: string;
  provides: string[];
  docsPath: string;
  builtIn: true;
  enabled: boolean;
  source: "database" | "env" | "default";
  sources?: SongProviderSourceSummary[];
}

export interface PluginsSummary {
  plugins: PluginSummary[];
  /** Whether SETTINGS_ENCRYPTION_KEY is set: without it, servers' keys can't be saved. */
  encryptionKey: boolean;
}

/** Admin > Backups (issue #119): where the server's backups go, when, and the last runs. */
export interface BackupSummary {
  destination: {
    kind: "s3" | "dir" | "none";
    source: "database" | "env" | "none";
    endpoint: string | null;
    region: string | null;
    bucket: string | null;
    prefix: string;
    accessKeyIdMasked: string | null;
    /** BACKUP_DIR, a folder on the Worker (env only). */
    dir: string | null;
  };
  /** What's saved in the database, to fill the form; the secret only as whether there is one. */
  saved: { endpoint: string | null; region: string | null; bucket: string | null; prefix: string | null; accessKeyIdMasked: string | null; hasDatabaseSecret: boolean };
  hasDatabaseConfig: boolean;
  settings: {
    enabled: SecuritySetting<boolean>;
    hourUtc: SecuritySetting<number>;
    keepDaily: SecuritySetting<number>;
    keepWeekly: SecuritySetting<number>;
    keepMonthly: SecuritySetting<number>;
    fileRetentionDays: SecuritySetting<number>;
  };
  runs: BackupRun[];
}

export interface BackupRun {
  id: string;
  trigger: "schedule" | "manual";
  status: "running" | "ok" | "failed";
  startedAt: string;
  finishedAt: string | null;
  databaseKey: string | null;
  databaseBytes: number | null;
  filesCopied: number;
  filesBytes: number;
  filesKept: number;
  filesMissing: number;
  filesRemoved: number;
  dumpsRemoved: number;
  error: string | null;
}

export interface SecuritySettingsSummary {
  source: "database" | "env" | "none";
  settings: {
    rateLimitEnabled: SecuritySetting<boolean>;
    rateLimitPerMinute: SecuritySetting<number>;
    rateLimitAnonymousPerMinute: SecuritySetting<number>;
    rateLimitHeavyPerMinute: SecuritySetting<number>;
    rateLimitQuizJoinsPerMinute: SecuritySetting<number>;
    trustedProxies: SecuritySetting<number>;
    apiDocsPublic: SecuritySetting<boolean>;
    contentSecurityPolicy: SecuritySetting<"ENFORCE" | "REPORT_ONLY" | "OFF">;
    signupInviteOnly: SecuritySetting<boolean>;
    signupOrganizationRequests: SecuritySetting<boolean>;
  };
}

/** Admin > Agents (issue #751): AI agents through the MCP endpoint. */
export interface AgentSettingsSummary {
  source: "database" | "env" | "none";
  settings: { enabled: SecuritySetting<boolean>; allowedClientHosts: SecuritySetting<string[]>; dynamicRegistration: SecuritySetting<boolean> };
}

export interface SecuritySetting<T> {
  value: T;
  source: "database" | "env" | "default";
  /** Its environment variable. */
  env: string;
}

export interface AdminStorageStats {
  driver: "s3" | "local";
  source: StorageConfigSource;
  attachmentCount: number;
  totalBytes: number;
  byType: Record<string, number>;
}

/** Stored files nothing uses (Admin > Storage, issue #794): being looked for, found and waiting for the admin, being deleted, deleted - or what stopped. */
export interface UnusedFilesReport {
  id: string;
  state: "looking" | "ready" | "deleting" | "deleted" | "failed" | "stopped";
  askedAt: string;
  changedAt: string;
  /** Made about the storage used before another was chosen: it can only be made again. */
  otherStorage: boolean;
  /** Every file of Oneverse's there. */
  checkedFiles: number;
  checkedBytes: number;
  /** Those nothing uses. */
  files: number;
  bytes: number;
  oldest: string | null;
  newest: string | null;
  largest: { key: string; bytes: number; storedAt: string }[];
  deletedFiles: number;
  deletedBytes: number;
}

export interface StorageConfigSummary {
  source: StorageConfigSource;
  driver: "s3" | "local";
  hasDatabaseConfig: boolean;
  accountId: string | null;
  accessKeyIdMasked: string | null;
  bucket: string | null;
  endpoint: string | null;
}

export type SaveStorageConfigInput = z.input<typeof SaveStorageConfigSchema>;

export type AuthConfigSource = "database" | "env" | "none";

export interface AuthConfigSummary {
  emailSource: AuthConfigSource;
  emailFrom: string;
  emailProvider: "resend" | "smtp";
  emailConfigured: boolean;
  hasDatabaseResendKey: boolean;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecure: boolean | null;
  smtpUser: string | null;
  hasDatabaseSmtpPassword: boolean;
  googleSource: AuthConfigSource;
  googleClientId: string | null;
  hasDatabaseGoogleSecret: boolean;
}

export type SaveAuthConfigInput = z.input<typeof SaveAuthConfigSchema>;

export interface ArtistSettings {
  enabled: boolean;
  source: "database" | "env" | "default";
}

export interface MetadataSettings {
  /** Every provider, in the order they're asked (issue #89). */
  providers: {
    key: MetadataProviderKey;
    name: string;
    /** What it's asked for. */
    capabilities: Record<MetadataCapability, boolean>;
    /** What it can do. */
    supports: MetadataCapability[];
    /** What it can do with the keys it has now. */
    ready: Record<MetadataCapability, boolean>;
  }[];
  source: "database" | "env" | "default";
  /** The Apple Music API's MusicKit key (issue #87): never the private key, only whether the database has one. */
  appleMusic: {
    source: "database" | "env" | "tokenUrl" | "none";
    teamId: string | null;
    keyId: string | null;
    hasDatabasePrivateKey: boolean;
    /** A developer token address, used while there's no key (a stopgap). */
    tokenUrl: string | null;
    tokenUrlSource: "database" | "env" | "none";
    /** The storefront searched (kept with Song artwork's settings). */
    country: string;
  };
  /** Spotify's developer app (issue #89): never the secret, only whether the database has one. */
  spotify: { source: "database" | "env" | "none"; clientId: string | null; hasDatabaseSecret: boolean; market: string; marketSource: "database" | "env" | "default" };
  musicbrainz: { contact: string; source: "database" | "env" | "default" };
  /** The YouTube Data API's key (issue #169), for the song links' YouTube search: never the key, only whether the database has one. */
  youtube: { source: "database" | "env" | "none"; hasDatabaseKey: boolean };
}

/** Background jobs (issue #92), for Admin > Metadata. */
export interface JobsHeartbeat {
  at: string;
  host: string;
  /** Its SETTINGS_ENCRYPTION_KEY against the API's (issue #95); null from a Worker too old to say. */
  settingsKey: "missing" | "different" | "same" | null;
  /** Its ffmpeg's version, "" without one (recorded takes stay WAV, issue #127); null from a process too old to say. */
  ffmpeg: string | null;
  /** Its version (issue #164); null from a process too old to say. */
  version: string | null;
}

export interface JobsStatus {
  /** This API's version, and the database's latest migration (issue #164). */
  server: ServerVersionInfo;
  /** The Worker's last heartbeat (every 15 seconds; gone after a minute), or null. */
  worker: JobsHeartbeat | null;
  /** An API process that runs jobs itself (JOBS_IN_API), or null. */
  api: JobsHeartbeat | null;
  thisApiRunsJobs: boolean;
  queues: { name: string; waiting: number; active: number; delayed: number; failed: number; completed: number }[];
  /** The last jobs done, newest first. */
  recent: JobSummary[];
  /** The jobs that failed, with why (issue #93). */
  failed: JobSummary[];
  /** Failed jobs counted but whose details are gone. */
  failedWithoutDetails: number;
}

export interface JobSummary {
  id: string | null;
  queue: string;
  name: string;
  state: "completed" | "failed";
  finishedAt: string | null;
  result: unknown;
  error: string | null;
  subject: string | null;
}

export interface ArtworkSettings {
  enabled: boolean;
  country: string;
  source: "database" | "default";
}
