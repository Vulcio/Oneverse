import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ApiError, createApiClient } from "../api-client/index.js";
import { accountEndpoints } from "../api-client/endpoints/account.js";
import { adminEndpoints } from "../api-client/endpoints/admin.js";
import { decksEndpoints } from "../api-client/endpoints/decks.js";
import { quizzesEndpoints } from "../api-client/endpoints/quizzes.js";
import { mediaEndpoints } from "../api-client/endpoints/media.js";
import type { EndpointContext } from "../api-client/endpoints/context.js";
import { organizationsEndpoints } from "../api-client/endpoints/organizations.js";
import { planningEndpoints } from "../api-client/endpoints/planning.js";
import { screensEndpoints } from "../api-client/endpoints/screens.js";
import { setsEndpoints } from "../api-client/endpoints/sets.js";
import { songbooksEndpoints } from "../api-client/endpoints/songbooks.js";
import { songRequestsEndpoints } from "../api-client/endpoints/song-requests.js";
import { songsEndpoints } from "../api-client/endpoints/songs.js";
import { sungEndpoints } from "../api-client/endpoints/sung.js";

const GROUPS = { accountEndpoints, adminEndpoints, decksEndpoints, mediaEndpoints, quizzesEndpoints, organizationsEndpoints, planningEndpoints, screensEndpoints, setsEndpoints, songbooksEndpoints, songRequestsEndpoints, songsEndpoints, sungEndpoints };

function fetchAnswering(status: number, body: string, headers: Record<string, string> = {}) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status, headers }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createApiClient", () => {
  it("is made of endpoint groups that never name the same method twice", () => {
    // A group spread after another would silently replace its method of the same name.
    const context = {} as EndpointContext;
    const seen = new Map<string, string>();
    for (const [group, make] of Object.entries(GROUPS)) {
      for (const name of Object.keys(make(context))) {
        expect(seen.get(name), `${name} in ${group}`).toBeUndefined();
        seen.set(name, group);
      }
    }
    const client = createApiClient({ baseUrl: "https://api.test", getToken: async () => null });
    expect(Object.keys(client).sort()).toEqual([...seen.keys()].sort());
  });

  it("sends the token, reads JSON and calls onChange after a change", async () => {
    const fetch = fetchAnswering(200, JSON.stringify({ id: "t1" }));
    const onChange = vi.fn();
    const client = createApiClient({ baseUrl: "https://api.test", getToken: async () => "token", onChange });
    await expect(client.updateTeam("t1", { name: "Band" })).resolves.toEqual({ id: "t1" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.test/teams/t1");
    expect(init?.method).toBe("PATCH");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer token");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("builds a team's or an organisation's address the same way for each", async () => {
    const fetch = fetchAnswering(200, "");
    const client = createApiClient({ baseUrl: "https://api.test", getToken: async () => null });
    await client.getSonicServer({ organizationId: "o1" });
    expect(fetch.mock.calls[0]![0]).toBe("https://api.test/organizations/o1/sonic-server");
  });

  it("throws an ApiError, and says so on a 401", async () => {
    fetchAnswering(401, JSON.stringify({ message: ["Signed out"], code: "SIGNED_OUT" }));
    const onUnauthorized = vi.fn();
    const client = createApiClient({ baseUrl: "https://api.test", getToken: async () => null, onUnauthorized });
    const error = await client.getMe().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe("Signed out");
    expect((error as ApiError).code).toBe("SIGNED_OUT");
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });
});
