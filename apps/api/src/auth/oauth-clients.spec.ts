import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("@oneverse/db", () => ({ prisma: {} }));

const { isAppRedirectUri } = await import("./oauth-clients.js");

describe("isAppRedirectUri (issue #615)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lets the apps' own http: callbacks through", () => {
    vi.stubEnv("WEB_URL", "http://localhost:3000");
    vi.stubEnv("PLANIVERSE_URL", "http://192.168.1.20:3002");
    expect(isAppRedirectUri(new URL("http://localhost:3000/auth/callback"))).toBe(true);
    expect(isAppRedirectUri(new URL("http://192.168.1.20:3002/auth/callback"))).toBe(true);
  });

  it("refuses any other address", () => {
    vi.stubEnv("WEB_URL", "http://localhost:3000");
    vi.stubEnv("PLANIVERSE_URL", "");
    expect(isAppRedirectUri(new URL("http://localhost:3000/elsewhere"))).toBe(false);
    expect(isAppRedirectUri(new URL("http://localhost:3001/auth/callback"))).toBe(false);
    expect(isAppRedirectUri(new URL("http://evil.example/auth/callback"))).toBe(false);
    expect(isAppRedirectUri(new URL("http://user:pw@localhost:3000/auth/callback"))).toBe(false);
  });
});
