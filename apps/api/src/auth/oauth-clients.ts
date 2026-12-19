import { prisma } from "@oneverse/db";
import { planiverseUrl, screenUrl, slidesUrl, songverseUrl } from "../common/utils/web-apps.js";

/**
 * Sign in with Oneverse (issue #303, docs/sign-in-with-oneverse.md): the
 * API is an OAuth 2.1 / OpenID Connect provider, and the web apps are its
 * clients. They're public clients - no secret to copy between the API's and
 * the apps' settings, PKCE required - and the API's own, so nobody is asked
 * "allow Songverse?".
 */
export const OAUTH_SCOPES = ["openid", "profile", "email", "offline_access"];

/** Reading what the person can read: what every agent needs (issue #751). */
export const AGENT_READ_SCOPE = "oneverse:read";
/** Making and changing songs and sets as the person could (issue #751, step 3); never deleting them. */
export const AGENT_WRITE_SCOPE = "oneverse:write";

/**
 * What an outside app - an AI agent connected through the MCP endpoint (issue
 * #751) - may ask for, on top of who someone is. The agent never does more
 * than the person could; each scope narrows that.
 */
export const AGENT_SCOPES = [AGENT_READ_SCOPE, AGENT_WRITE_SCOPE] as const;

/** The scopes an outside app's registration starts with: no email (#661), the agents' own. */
export const AGENT_CLIENT_SCOPES = ["openid", "profile", "offline_access", ...AGENT_SCOPES];

/**
 * The API as an OAuth resource: what an app asks a token for (`resource`),
 * and the access token's audience. The API's own address, which is also the
 * audience of the tokens BetterAuth's /token gives, so JwtAuthGuard takes both.
 */
export function apiResource(): string {
  return new URL(process.env.AUTH_URL ?? "http://localhost:3001").origin;
}

/**
 * The MCP endpoint as an OAuth resource of its own (issue #751): agents'
 * access tokens are for it alone, so one can't be used on the rest of the
 * API, and the apps' tokens aren't taken there.
 */
export function mcpResource(): string {
  return `${apiResource()}/mcp`;
}

/** Oneverse's own apps' clients: every other client is an outside app someone connected. */
export const OWN_CLIENT_IDS = ["songverse", "planiverse", "screen", "slides"] as const;

export interface OAuthAppClient {
  clientId: string;
  name: string;
  /** The app's address, where it's sent back after signing out. */
  uri: string;
  /** `<app>/auth/callback`, the only address a code is sent to. */
  redirectUri: string;
}

/** The web apps that sign in through Oneverse: Songverse, and Planiverse, the screen app's console (issue #305) and Oneverse Slides (issue #646) when they're deployed. */
export function oauthAppClients(): OAuthAppClient[] {
  const planiverse = planiverseUrl();
  const screen = screenUrl();
  const slides = slidesUrl();
  return [
    { clientId: "songverse", name: "Songverse", uri: songverseUrl() },
    ...(planiverse ? [{ clientId: "planiverse", name: "Oneverse Plan", uri: planiverse }] : []),
    ...(screen ? [{ clientId: "screen", name: "Oneverse screen", uri: screen }] : []),
    ...(slides ? [{ clientId: "slides", name: "Oneverse Slides", uri: slides }] : []),
  ].map((client) => ({ ...client, redirectUri: `${client.uri}/auth/callback` }));
}

/**
 * Whether an http: redirect address is one of the apps' own callbacks
 * (issue #615). BetterAuth refuses http: for a web client unless told
 * otherwise, localhost included; the apps' addresses come from the
 * instance's own settings (WEB_URL, PLANIVERSE_URL, SCREEN_URL, SLIDES_URL), which are
 * http: in development, in the e2e suites and on a server at home. Nothing
 * else is let through: an address with a user or password, another path, or
 * another host is still refused.
 */
export function isAppRedirectUri(url: URL): boolean {
  if (url.username || url.password) return false;
  return oauthAppClients().some((client) => client.redirectUri === url.href);
}

/**
 * Writes the apps' clients from WEB_URL, PLANIVERSE_URL, SCREEN_URL and SLIDES_URL, when the API
 * starts: an address that changed is the clients' new one at the next start.
 * A client whose app is no longer deployed is turned off, not deleted (its
 * tokens are refused).
 */
export async function registerOAuthClients(): Promise<void> {
  const clients = oauthAppClients();
  // The apps may ask for the API (and only the API: outside apps get the MCP endpoint).
  const api = apiResource();
  await prisma.oauthResource.upsert({ where: { identifier: api }, create: { identifier: api, name: "Oneverse API" }, update: {} });
  for (const client of clients) {
    const fields = {
      name: client.name,
      uri: client.uri,
      redirectUris: [client.redirectUri],
      postLogoutRedirectUris: [client.uri],
      disabled: false,
      skipConsent: true,
      enableEndSession: true,
      requirePKCE: true,
      tokenEndpointAuthMethod: "none",
      applicationType: "web",
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      scopes: OAUTH_SCOPES,
    };
    await prisma.oauthClient.upsert({ where: { clientId: client.clientId }, create: { clientId: client.clientId, ...fields }, update: fields });
    await prisma.oauthClientResource.upsert({
      where: { clientId_resourceId: { clientId: client.clientId, resourceId: api } },
      create: { clientId: client.clientId, resourceId: api },
      update: {},
    });
  }
  await prisma.oauthClient.updateMany({
    where: { clientId: { in: [...OWN_CLIENT_IDS], notIn: clients.map((client) => client.clientId) } },
    data: { disabled: true },
  });
}

/**
 * Whether an http: redirect address is on the person's own computer
 * (issue #751): a command-line agent (Claude Code, Codex) listens there for
 * the code, which never crosses the network. Any port, no user or password.
 */
export function isLoopbackRedirectUri(url: URL): boolean {
  if (url.protocol !== "http:" || url.username || url.password) return false;
  return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
}
