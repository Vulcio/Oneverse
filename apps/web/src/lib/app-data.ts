import { sessionOnlineOrSaved, type SavedSession, type SetlistSummary, type SongbookSummary, type TeamSummary } from "@oneverse/core";
import { apiClient } from "#/lib/api-client";
import { appDataVersion } from "#/lib/app-data-version";
import { forgetOffline, getOffline, putOffline } from "#/lib/offline-db";
import { getSession, type AppSession } from "@oneverse/app/server-auth";

export interface AppData {
  session: AppSession;
  teams: TeamSummary[];
  songbooks: SongbookSummary[];
  setlists: SetlistSummary[];
  /** Set when the network is down and this is the copy kept on the device (issue #49): when it was last confirmed. */
  offline?: { savedAt: string };
}

/** The last session and sidebar lists confirmed online, as kept on the device. */
type SavedAppData = SavedSession<AppData>;

// A network that hangs (a venue's Wi-Fi) counts as down after this long.
const NETWORK_TIMEOUT_MS = 8_000;

/** How long the browser reuses the session and sidebar lists when nothing has changed. */
const FRESH_MS = 60_000;
/** Past that and up to this, they're still used at once, and read again behind: a page change doesn't wait for them. */
const USABLE_MS = 10 * 60_000;
/** Offline, how long before trying the network again (going back online retries at once). */
const OFFLINE_RETRY_MS = 15_000;

let cached: { data: AppData; at: number; version: number } | null = null;
let pending: { promise: Promise<AppData | null>; version: number } | null = null;

async function loadOnline(): Promise<AppData | null> {
  const session = await getSession();
  if (!session) return null;
  // Waiting for their organisation's approval (issue #533): nothing else is open to them; Oneverse shows where it stands.
  if (session.awaitingApproval) return { session, teams: [], songbooks: [], setlists: [] };
  const [teams, songbooks, setlists] = await Promise.all([apiClient.listTeams(), apiClient.listSongbooks(), apiClient.listSetlists()]);
  return { session, teams, songbooks, setlists };
}

/**
 * Online, from the server - and kept on the device for an offline launch.
 * The server saying there's no session (signed out here or elsewhere, the
 * account deleted) deletes the device's copy (the sign-in page does too,
 * for a page drawn on the server). Offline, the kept copy, marked
 * `offline`: signed in, read-only.
 */
async function load(): Promise<AppData | null> {
  if (typeof window === "undefined") return loadOnline();
  // The same rule as the mobile app's (@oneverse/core): see sessionOnlineOrSaved.
  const result = await sessionOnlineOrSaved<AppData>({
    online: loadOnline,
    saved: () => getOffline<SavedAppData>("session", "current"),
    forget: forgetOffline,
    timeoutMs: NETWORK_TIMEOUT_MS,
  });
  if (!result) return null;
  return result.savedAt ? { ...result.data, offline: { savedAt: result.savedAt } } : result.data;
}

/**
 * Keeps the session and sidebar lists on the device, for an offline launch.
 * Called by the signed-in layout once it's in the browser - a page drawn on
 * the server loaded them there, where there's no device to keep them on.
 */
export function keepAppDataOffline(data: AppData): void {
  if (data.offline) return;
  const saved: SavedAppData = { data, savedAt: new Date().toISOString() };
  void putOffline(data.session.userId, "session", "current", saved).catch(() => {});
}

/**
 * The signed-in user's session and the sidebar's teams, songbooks and
 * sets (null when signed out). Every page change needs them, so in the
 * browser they're kept for a minute (then read again behind the page) - until anything is changed through
 * the API (see markAppDataStale), which reloads them on the next page.
 * Server rendering always loads them fresh.
 */
export function loadAppData(): Promise<AppData | null> {
  if (typeof window === "undefined") return load();
  const version = appDataVersion;
  if (cached && cached.version === version && Date.now() - cached.at < (cached.data.offline ? OFFLINE_RETRY_MS : FRESH_MS)) {
    return Promise.resolve(cached.data);
  }
  const usable = cached && cached.version === version && !cached.data.offline && Date.now() - cached.at < USABLE_MS ? cached.data : null;
  const fresh = pending && pending.version === version ? pending.promise : loadFresh(version);
  if (!usable) return fresh;
  // Refused or failing, the next page change says so.
  fresh.catch(() => {});
  return Promise.resolve(usable);
}

function loadFresh(version: number): Promise<AppData | null> {
  const promise = load().then((data) => {
    cached = data ? { data, at: Date.now(), version } : null;
    return data;
  });
  pending = { promise, version };
  return promise.finally(() => {
    if (pending?.promise === promise) pending = null;
  });
}
