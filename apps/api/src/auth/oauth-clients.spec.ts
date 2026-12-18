import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("@oneverse/db", () => ({ prisma: {} }));

const { isAppRedirectUri, isLoopbackRedirectUri, mcpResource } = await import("./oauth-clients.js");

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

describe("isLoopbackRedirectUri (issue #751)", () => {
  it("lets an agent's callback on the person's own computer through, on any port", () => {
    expect(isLoopbackRedirectUri(new URL("http://localhost:33418/callback"))).toBe(true);
    expect(isLoopbackRedirectUri(new URL("http://127.0.0.1:7999/oauth/callback"))).toBe(true);
    expect(isLoopbackRedirectUri(new URL("http://[::1]:8080/callback"))).toBe(true);
  });

  it("refuses any other host, and a user or password", () => {
    expect(isLoopbackRedirectUri(new URL("http://evil.example/callback"))).toBe(false);
    expect(isLoopbackRedirectUri(new URL("http://localhost.evil.example/callback"))).toBe(false);
    expect(isLoopbackRedirectUri(new URL("http://192.168.1.20/callback"))).toBe(false);
    expect(isLoopbackRedirectUri(new URL("http://user:pw@localhost:3000/callback"))).toBe(false);
  });
});

describe("mcpResource (issue #751)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is the API's address and /mcp", () => {
    vi.stubEnv("AUTH_URL", "https://api.oneverse.top/");
    expect(mcpResource()).toBe("https://api.oneverse.top/mcp");
  });
});
