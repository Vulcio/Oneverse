import type { ApiError } from "../index.js";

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
