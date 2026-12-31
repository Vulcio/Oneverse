import "../zod-config.js";
import { accountEndpoints } from "./endpoints/account.js";
import { organizationsEndpoints } from "./endpoints/organizations.js";
import { planningEndpoints } from "./endpoints/planning.js";
import { songbooksEndpoints } from "./endpoints/songbooks.js";
import { songsEndpoints } from "./endpoints/songs.js";
import { adminEndpoints } from "./endpoints/admin.js";
import { setsEndpoints } from "./endpoints/sets.js";
import { screensEndpoints } from "./endpoints/screens.js";
import { songRequestsEndpoints } from "./endpoints/song-requests.js";
import { sungEndpoints } from "./endpoints/sung.js";
import { decksEndpoints } from "./endpoints/decks.js";
import { mediaEndpoints } from "./endpoints/media.js";
import { quizzesEndpoints } from "./endpoints/quizzes.js";
import type { EndpointContext } from "./endpoints/context.js";
import { ApiError } from "./error.js";

/** The client's answers, by area (issue #800): each file holds what its calls in endpoints/ send and get. */
export * from "./error.js";
export * from "./types/account.js";
export * from "./types/admin.js";
export * from "./types/bibles.js";
export * from "./types/charts.js";
export * from "./types/events.js";
export * from "./types/files.js";
export * from "./types/media.js";
export * from "./types/notes.js";
export * from "./types/notifications.js";
export * from "./types/offline.js";
export * from "./types/organizations.js";
export * from "./types/places.js";
export * from "./types/registrations.js";
export * from "./types/screens.js";
export * from "./types/series.js";
export * from "./types/sets.js";
export * from "./types/song-changes.js";
export * from "./types/song-requests.js";
export * from "./types/sung.js";
export * from "./types/song-sharing.js";
export * from "./types/songbooks.js";
export * from "./types/songs.js";
export * from "./types/storage.js";
export * from "./types/teams.js";

export interface ApiClientOptions {
  baseUrl: string;
  /** Resolves the current bearer token, or null when signed out. */
  getToken: () => Promise<string | null>;
  /** Called when the API answers 401, e.g. so a cached token isn't reused. */
  onUnauthorized?: () => void;
  /** Called after any request that changes something succeeds, with its path, e.g. so cached reads are refetched. */
  onChange?: (path: string) => void;
  /** The message for a request refused as one too many (429, issue #113), in the reader's language. */
  rateLimitedMessage?: () => string | undefined;
}

/**
 * Thin fetch wrapper shared by every Songverse client (web now, React
 * Native later — see spec §5 "the web frontend and the React Native app
 * share only the packages/core layer"). Each app supplies its own
 * `getToken`; this client only knows how to attach it and parse JSON.
 */
export function createApiClient({ baseUrl, getToken, onUnauthorized, onChange, rateLimitedMessage }: ApiClientOptions) {
  async function failed(response: Response): Promise<ApiError> {
    if (response.status === 401) onUnauthorized?.();
    return new ApiError(response.status, await response.text(), response.status === 429 ? rateLimitedMessage?.() : undefined);
  }

  /**
   * A read the API refused as one too many (429, issue #113) is tried again
   * once it says it may be (Retry-After), twice at most and never after
   * waiting long: the stems or a page shouldn't fail on a burst the device
   * made itself. Anything that changes something isn't retried.
   */
  async function fetchRetrying(url: string, init: RequestInit): Promise<Response> {
    const method = (init.method ?? "GET").toUpperCase();
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, init);
      const wait = Number(response.headers.get("Retry-After"));
      if (response.status !== 429 || (method !== "GET" && method !== "HEAD") || attempt >= 2 || !(wait > 0) || wait > 20) return response;
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    }
  }

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const token = await getToken();
    const headers = new Headers(init?.headers);
    headers.set("Accept", "application/json");
    // A FormData body (attachment upload) must NOT get an explicit
    // Content-Type - the browser sets one itself, including the
    // multipart boundary, only when it's left unset.
    if (init?.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);

    const response = await fetchRetrying(`${baseUrl}${path}`, { ...init, headers });
    if (!response.ok) throw await failed(response);
    if (init?.method && init.method !== "GET" && init.method !== "HEAD") onChange?.(path);
    // NestJS sends an empty body (Content-Length: 0) for a handler that
    // returns `null` or `undefined` — not the 4-byte JSON literal "null" —
    // and it does this on a plain 200, not just 204. `response.json()` on
    // an empty body throws ("Unexpected end of JSON input"), so check the
    // raw text first rather than trusting status code alone.
    const text = await response.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  const endpoints: EndpointContext = { request, baseUrl, getToken, failed, fetchRetrying };
  return {
    ...accountEndpoints(endpoints),
    ...organizationsEndpoints(endpoints),
    ...planningEndpoints(endpoints),
    ...songbooksEndpoints(endpoints),
    ...songsEndpoints(endpoints),
    ...adminEndpoints(endpoints),
    ...setsEndpoints(endpoints),
    ...screensEndpoints(endpoints),
    ...songRequestsEndpoints(endpoints),
    ...sungEndpoints(endpoints),
    ...sungEndpoints(endpoints),
    ...decksEndpoints(endpoints),
    ...mediaEndpoints(endpoints),
    ...quizzesEndpoints(endpoints),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
