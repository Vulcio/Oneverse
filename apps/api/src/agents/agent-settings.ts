import { Prisma, prisma } from "@oneverse/db";
import type { SaveAgentSettingsRequest } from "@oneverse/core";
import { requestMemo } from "../common/request-memo.js";

const SINGLETON_ID = "singleton";
const ENV = { enabled: "AGENTS_ENABLED", allowedClientHosts: "AGENT_CLIENT_HOSTS", dynamicRegistration: "AGENT_DYNAMIC_REGISTRATION" } as const;

export type AgentSettingSource = "database" | "env" | "default";
interface Setting<T> {
  value: T;
  source: AgentSettingSource;
  env: string;
}

/** What agents (Claude, ChatGPT, Codex... through the MCP endpoint, issue #751) may do on this server now. */
export interface EffectiveAgentSettings {
  enabled: boolean;
  /** Hosts whose Client ID Metadata Documents may sign in; empty for any. */
  allowedClientHosts: string[];
  /** Apps without a metadata document may register themselves; never while only some hosts are allowed. */
  dynamicRegistration: boolean;
}

type Row = { enabled: boolean | null; allowedClientHosts: unknown; dynamicRegistration: boolean | null } | null;

const flag = (raw: string | undefined) => (raw === "true" || raw === "1" ? true : raw === "false" || raw === "0" ? false : null);
const hosts = (raw: string | undefined) =>
  raw === undefined
    ? null
    : raw
        .split(",")
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean);

/** Admin > Agents' row, then the env vars, then on for every app. */
function resolve(row: Row, env: NodeJS.ProcessEnv = process.env) {
  const boolean = (stored: boolean | null | undefined, name: string, fallback: boolean): Setting<boolean> => {
    if (stored !== null && stored !== undefined) return { value: stored, source: "database", env: name };
    const parsed = flag(env[name]?.trim());
    if (parsed !== null) return { value: parsed, source: "env", env: name };
    return { value: fallback, source: "default", env: name };
  };
  const storedHosts = Array.isArray(row?.allowedClientHosts) ? (row.allowedClientHosts as unknown[]).filter((host): host is string => typeof host === "string") : null;
  const envHosts = hosts(env[ENV.allowedClientHosts]);
  const allowedClientHosts: Setting<string[]> = storedHosts
    ? { value: storedHosts, source: "database", env: ENV.allowedClientHosts }
    : envHosts
      ? { value: envHosts, source: "env", env: ENV.allowedClientHosts }
      : { value: [], source: "default", env: ENV.allowedClientHosts };
  return {
    enabled: boolean(row?.enabled, ENV.enabled, true),
    allowedClientHosts,
    dynamicRegistration: boolean(row?.dynamicRegistration, ENV.dynamicRegistration, true),
  };
}

export function effectiveAgentSettings(row: Row, env: NodeJS.ProcessEnv = process.env): EffectiveAgentSettings {
  const settings = resolve(row, env);
  const allowedClientHosts = settings.allowedClientHosts.value;
  // A self-registered app says who it is without proof: not while only some apps are allowed.
  return { enabled: settings.enabled.value, allowedClientHosts, dynamicRegistration: settings.dynamicRegistration.value && allowedClientHosts.length === 0 };
}

const row = () => prisma.agentSettings.findUnique({ where: { id: SINGLETON_ID } });

/**
 * Agents' settings, fresh on each use (CLAUDE.md): the API's instances share
 * no memory, and an admin's save must hold on all of them at once.
 */
export async function getEffectiveAgentSettings(): Promise<EffectiveAgentSettings> {
  return effectiveAgentSettings(await requestMemo("agentSettings", row));
}

/** Whether an app's Client ID Metadata Document address is on a host Admin > Agents allows. */
export function clientHostAllowed(settings: EffectiveAgentSettings, clientIdUrl: string): boolean {
  if (!settings.enabled) return false;
  if (settings.allowedClientHosts.length === 0) return true;
  let host: string;
  try {
    host = new URL(clientIdUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  return settings.allowedClientHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/** For Admin > Agents: each setting, and where it comes from. */
export async function getAgentSettingsSummary() {
  const settings = resolve(await row());
  const sources = [settings.enabled, settings.allowedClientHosts, settings.dynamicRegistration].map((one) => one.source);
  const source = sources.includes("database") ? "database" : sources.includes("env") ? "env" : "none";
  return { source, settings } as const;
}

/** Left out keeps its value; null clears it (back to the env var, then the default). An empty list of hosts is any host. */
export async function saveAgentSettings(input: SaveAgentSettingsRequest): Promise<void> {
  const data: Prisma.AgentSettingsUpdateInput = {};
  if (input.enabled !== undefined) data.enabled = input.enabled;
  if (input.dynamicRegistration !== undefined) data.dynamicRegistration = input.dynamicRegistration;
  if (input.allowedClientHosts !== undefined) data.allowedClientHosts = input.allowedClientHosts === null ? Prisma.DbNull : [...new Set(input.allowedClientHosts)];
  await prisma.agentSettings.upsert({ where: { id: SINGLETON_ID }, create: { id: SINGLETON_ID, ...(data as Prisma.AgentSettingsCreateInput) }, update: data });
}

/** Back to the environment variables. */
export async function clearAgentSettings(): Promise<void> {
  await prisma.agentSettings.deleteMany({ where: { id: SINGLETON_ID } });
}
