import type { ApiError } from "../error.js";
import type { ShareTarget } from "../types/song-sharing.js";

/** What every group of endpoints is built on: the client's one way to call the API, and the raw fetch for a download. */
export interface EndpointContext {
  baseUrl: string;
  /** JSON in and out, with the token, retried on a 429 for a read; throws an ApiError. */
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  getToken: () => Promise<string | null>;
  /** The ApiError for a response that isn't ok (and the 401 callback). */
  failed: (response: Response) => Promise<ApiError>;
  fetchRetrying: (url: string, init: RequestInit) => Promise<Response>;
}

/** Where who something is shared with goes, after its `/shares/`. */
export const shareTargetPath = (to: ShareTarget) => ("userId" in to ? `users/${to.userId}` : "teamId" in to ? `teams/${to.teamId}` : `organizations/${to.organizationId}`);
