import { createHash } from "node:crypto";

/**
 * Background jobs (issue #92). Every processor is created stopped
 * (`autorun: false`) and started by `startJobs()` in the process that runs
 * them: the Worker always; the API only with JOBS_IN_API (by default, out
 * of production - `pnpm dev` without a Worker).
 */
export const JOB_WORKER_OPTIONS = { autorun: false } as const;

export const LOOKUPS_QUEUE = "lookups";
/** Recorded takes turned into Opus (issue #127). */
export const RECORDINGS_QUEUE = "recordings";
/** Recordings split into stems at our Demucs API (issue #63). */
export const STEM_SEPARATION_QUEUE = "stem-separation";
/** PDFs made into sheet music at a Sonic server (issue #1062). */
export const SHEET_CONVERSION_QUEUE = "sheet-conversion";
/** A songbook's charts made from its sheet music (issue #1099). */
export const SHEET_CHARTS_QUEUE = "sheet-charts";
/** Teams' event dates given their sets ahead of time (issue #235). */
export const TEAM_EVENTS_QUEUE = "team-events";
/** Notifications sent by email (issue #236), and later by push. */
export const NOTIFICATIONS_QUEUE = "notifications";
/** Live sessions nobody changed for a while, ended (issue #247). */
export const LIVE_SESSIONS_QUEUE = "live-sessions";
/** The server's backups (issue #119): the nightly one, and "Back up now". */
export const BACKUPS_QUEUE = "backups";
/** People's, teams' and organisations' archives, made and imported (issue #351). */
export const ARCHIVES_QUEUE = "archives";
/** Imported songs looked up at the metadata providers, their empty fields filled (issue #352): one at a time. */
export const SONG_INFO_QUEUE = "song-info";
/** Files moved to and from organisations' own buckets (issue #206). */
export const OWN_STORAGE_QUEUE = "own-storage";
/** Audio files' waveforms worked out (issue #388): new ones soon after they're stored, the rest a few at a time. */
export const WAVEFORMS_QUEUE = "waveforms";
/** Emails about people's registrations for events, and the reminders before their dates (issue #593). */
export const REGISTRATIONS_QUEUE = "registrations";
/** PDFs and pictures of charts read for a device that couldn't (issue #124): their text, or OCR. */
export const CHART_READING_QUEUE = "chart-reading";
/** Stored files nothing uses, looked for and deleted when an admin says so (issue #794). */
export const UNUSED_FILES_QUEUE = "unused-files";
/** PDFs made into decks' slides (Oneverse Slides, issue #646). */
export const DECKS_QUEUE = "decks";
/** Small pictures of what's in Media, and its sounds' shapes (issue #910). */
export const MEDIA_QUEUE = "media";

/**
 * A short hash of this process's SETTINGS_ENCRYPTION_KEY, or null without
 * one (issue #95): in its heartbeat, so Admin can tell a Worker that can't
 * decrypt the saved secrets. Never the key itself.
 */
export function settingsKeyCheck(): string | null {
  const key = process.env.SETTINGS_ENCRYPTION_KEY;
  return key ? createHash("sha256").update(`songverse-settings-key-check\n${key}`).digest("hex").slice(0, 12) : null;
}
/** The admin's backfills, on their own queue (issue #93): a new song's lookups never wait behind one. */
export const BACKFILLS_QUEUE = "backfills";

/** Whether this API process runs jobs itself: JOBS_IN_API, else only out of production. */
export function jobsInApi(): boolean {
  const said = process.env.JOBS_IN_API?.trim().toLowerCase();
  if (said) return ["true", "1", "yes", "on"].includes(said);
  return process.env.NODE_ENV !== "production";
}

/** Where a process that runs jobs says it's alive, refreshed every 15 seconds, gone after a minute. */
export const HEARTBEAT_KEY = (role: "worker" | "api") => `songverse:jobs:${role}`;
