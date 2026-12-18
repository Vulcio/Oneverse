import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("@oneverse/db", () => ({ prisma: {}, Prisma: {} }));

const { clientHostAllowed, effectiveAgentSettings } = await import("./agent-settings.js");

const row = (fields: Partial<{ enabled: boolean | null; allowedClientHosts: unknown; dynamicRegistration: boolean | null }>) => ({ enabled: null, allowedClientHosts: null, dynamicRegistration: null, ...fields });

describe("effectiveAgentSettings (issue #751)", () => {
  it("lets every app in by default", () => {
    expect(effectiveAgentSettings(null, {})).toEqual({ enabled: true, allowedClientHosts: [], dynamicRegistration: true });
  });

  it("takes the env vars, then the database row over them", () => {
    const env = { AGENTS_ENABLED: "false", AGENT_CLIENT_HOSTS: " claude.ai, ChatGPT.com ", AGENT_DYNAMIC_REGISTRATION: "0" };
    expect(effectiveAgentSettings(null, env)).toEqual({ enabled: false, allowedClientHosts: ["claude.ai", "chatgpt.com"], dynamicRegistration: false });
    expect(effectiveAgentSettings(row({ enabled: true, allowedClientHosts: [] }), env)).toEqual({ enabled: true, allowedClientHosts: [], dynamicRegistration: false });
  });

  it("never lets apps register themselves while only some hosts are allowed", () => {
    expect(effectiveAgentSettings(row({ allowedClientHosts: ["claude.ai"], dynamicRegistration: true }), {}).dynamicRegistration).toBe(false);
  });
});

describe("clientHostAllowed (issue #751)", () => {
  const settings = (allowedClientHosts: string[], enabled = true) => ({ enabled, allowedClientHosts, dynamicRegistration: false });

  it("allows any host when none are listed, and none when agents are off", () => {
    expect(clientHostAllowed(settings([]), "https://claude.ai/oauth/mcp.json")).toBe(true);
    expect(clientHostAllowed(settings([], false), "https://claude.ai/oauth/mcp.json")).toBe(false);
  });

  it("allows a listed host and its subdomains, nothing that only looks like it", () => {
    expect(clientHostAllowed(settings(["claude.ai"]), "https://claude.ai/oauth/mcp.json")).toBe(true);
    expect(clientHostAllowed(settings(["claude.ai"]), "https://app.claude.ai/mcp.json")).toBe(true);
    expect(clientHostAllowed(settings(["claude.ai"]), "https://claude.ai.evil.example/mcp.json")).toBe(false);
    expect(clientHostAllowed(settings(["claude.ai"]), "https://notclaude.ai/mcp.json")).toBe(false);
    expect(clientHostAllowed(settings(["claude.ai"]), "not an address")).toBe(false);
  });
});
