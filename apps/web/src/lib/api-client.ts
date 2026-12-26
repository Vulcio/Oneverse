import { createAppApiClient } from "@oneverse/app/api-client";
import { markAppDataStale } from "#/lib/app-data-version";

export { apiToken, forgetApiToken } from "@oneverse/app/api-client";

/**
 * Written as songs are only read: a view, a player's own way of reading a
 * song, the offline copies' check. The session and the sidebar's lists don't
 * show them, and loading those again held up every swipe to the next song
 * (issue #980).
 */
const READING_ONLY = /^\/(song-versions\/[^/]+\/views|chart-preferences|offline\/sync)(\?|$)/;

/** Shared instance for calling the NestJS API from web routes/components. */
export const apiClient = createAppApiClient({ onChange: (path) => void (READING_ONLY.test(path) || markAppDataStale()) });
