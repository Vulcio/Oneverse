import { HttpException, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import { createMcpHandler, McpServer, type McpHttpHandler } from "@modelcontextprotocol/server";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";
import { PrismaService } from "../prisma/prisma.service.js";
import { AGENT_READ_SCOPE, AGENT_SCOPES, apiResource, mcpResource } from "../auth/oauth-clients.js";
import { userForToken } from "../common/guards/jwt-auth.guard.js";
import { sendWebResponse, toWebRequest } from "../common/web-fetch.js";
import { serverVersion } from "../common/version.js";
import { getEffectiveAgentSettings } from "../agents/agent-settings.js";
import { ConnectedAppsService, appHost } from "../agents/connected-apps.service.js";
import { asAgent } from "../agents/agent-context.js";
import { countRequests, tooManyRequests } from "../security/rate-limit.js";
import { getEffectiveSecuritySettings } from "../security/security-settings.js";
import { openFeatures } from "../features/features.js";
import { McpTools, type AgentCaller } from "./mcp-tools.js";
import { registerPrompts } from "./mcp-prompts.js";

const INSTRUCTIONS = `Oneverse is where a church or band keeps its songs (Songverse), plans its events and who plays (Oneverse Plan) and makes its slides (Oneverse Slides). You act for one person, with exactly their rights. Words: a "song" is one version of a song with its chart; a "set" is the ordered list of songs and items for a service or a rehearsal; an "event date" is one date of a team's calendar, with a line-up of people in parts; an organisation's event is one event for several of its groups (teams), each with its own line-up. Start with whoami to know their teams and organisations. Search before assuming a song isn't there. Every answer has a url the person can open. If the person allowed it, you can also make and change things (never delete them): songs and sets, their answers and places on their calendar, the events and line-ups of teams they run, the events and groups of organisations they're an admin of, the songs teams they run sang in the past (record_plays, from a spreadsheet: its batches can be taken back), and slide decks, laid out, illustrated and animated. When making slides, read the check each answer gives and put right what it finds. Search before creating a song, give the revision get_song or get_deck returned when changing one, ask the person before changing what someone else made, and ask before answering for them or putting someone on a line-up when they didn't say so.`;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** How many messages a request carries: each one of a batch counts. */
async function messagesIn(request: Request): Promise<number> {
  const body: unknown = await request.clone().json().catch(() => null);
  return Array.isArray(body) ? Math.max(1, body.length) : 1;
}

/**
 * The MCP endpoint (issue #751): AI agents - Claude, ChatGPT, Codex - connect
 * here as the person who signed in through Oneverse. Each request's token is
 * checked (for this resource, its scopes), then the person is looked up as the
 * API's guard does, and a server with their tools answers that one request:
 * nothing is kept between requests, so any of the API's instances answers.
 */
@Injectable()
export class McpService implements OnModuleDestroy {
  private readonly handler: McpHttpHandler;
  private readonly protectedHandler: (request: Request) => Promise<Response>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: McpTools,
    private readonly connectedApps: ConnectedAppsService,
  ) {
    this.handler = createMcpHandler(
      ({ authInfo }) => {
        const server = new McpServer({ name: "oneverse", title: "Oneverse", version: serverVersion().version }, { instructions: INSTRUCTIONS });
        const caller = authInfo?.extra?.caller as AgentCaller | undefined;
        if (caller) {
          this.tools.register(server, caller);
          registerPrompts(server, caller);
        }
        return server;
      },
      // 2025-era clients (most of them today) too, answered statelessly.
      { legacy: "stateless", responseMode: "json" },
    );
    const port = process.env.PORT ?? "3001";
    this.protectedHandler = createMcpProtectedRequestHandler(
      {
        // The tokens' issuer is the API's address (the jwt plugin's, see better-auth.ts).
        issuer: process.env.AUTH_URL ? new URL(process.env.AUTH_URL).origin : apiResource(),
        audience: mcpResource(),
        // Over loopback, as JwtVerifierService does.
        jwksUrl: `http://localhost:${port}/api/auth/jwks`,
        jwtVerifyOptions: { requiredClaims: ["azp"] },
        requiredScopes: [AGENT_READ_SCOPE],
        // What an app connecting asks the person for: MCP clients take it from the 401 (issue #1019),
        // which says only what's required unless told, so none would ask to make changes.
        challengeScopes: AGENT_SCOPES,
      },
      (request, claims) => this.answer(request, claims),
    );
  }

  async handle(req: ExpressRequest, res: ExpressResponse): Promise<void> {
    if (!(await getEffectiveAgentSettings()).enabled) {
      await sendWebResponse(res, json(403, { error: "agents_off", error_description: "This Oneverse server doesn't let AI agents connect. Ask its admin (Admin > Agents)." }));
      return;
    }
    await sendWebResponse(res, await this.protectedHandler(toWebRequest(req, apiResource())));
  }

  private async answer(request: Request, claims: { sub?: string; azp?: unknown; scope?: unknown; exp?: number }): Promise<Response> {
    if (!claims.sub) return json(401, { error: "invalid_token", error_description: "The token names nobody" });
    let caller: AgentCaller;
    const scopes = typeof claims.scope === "string" ? claims.scope.split(" ") : [];
    try {
      const user = await userForToken(this.prisma.client, claims.sub);
      caller = { user, clientId: String(claims.azp), scopes, features: await openFeatures(this.prisma.client, user) };
    } catch (error) {
      if (error instanceof HttpException) return json(error.getStatus(), { error: "access_denied", error_description: error.message });
      throw error;
    }
    // The person's limit (Admin > Security), counted apart from their own requests: a busy agent never stops them using the apps.
    const limits = await getEffectiveSecuritySettings();
    const retryAfter = limits.rateLimitEnabled ? await countRequests("agents", `user:${caller.user.id}`, limits.rateLimitPerMinute, await messagesIn(request)) : null;
    if (retryAfter !== null) {
      const refused = json(429, { error: "too_many_requests", error_description: tooManyRequests(retryAfter) });
      refused.headers.set("Retry-After", String(retryAfter));
      return refused;
    }
    // Removed from their Connected apps: its tokens stop working now, not when they expire.
    if (!(await this.connectedApps.allowed(caller.user.id, caller.clientId))) return json(401, { error: "invalid_token", error_description: "This app was removed from the person's connected apps" });
    // What it saves is marked as done through it (a song's history: "Brice via Claude").
    const app = await this.prisma.client.oauthClient.findUnique({ where: { clientId: caller.clientId }, select: { name: true } });
    const agent = { clientId: caller.clientId, name: app?.name?.trim() || appHost({ clientId: caller.clientId, uri: null, redirectUris: [] }) || "an AI app" };
    return asAgent(agent, () => this.handler.fetch(request, { authInfo: { token: "", clientId: caller.clientId, scopes, expiresAt: claims.exp, resource: new URL(mcpResource()), extra: { caller } } }));
  }

  async onModuleDestroy(): Promise<void> {
    await this.handler.close();
  }
}
