import { Injectable, NotFoundException } from "@nestjs/common";
import type { ConnectedApp } from "@oneverse/core";
import { PrismaService } from "../prisma/prisma.service.js";
import { OWN_CLIENT_IDS } from "../auth/oauth-clients.js";

/** Where an app comes from, as the consent page says it: its metadata document's host, else its own address's. */
export function appHost(client: { clientId: string; uri: string | null; redirectUris: string[] }): string | null {
  for (const address of [client.clientId, client.uri, client.redirectUris[0]]) {
    if (!address) continue;
    try {
      const url = new URL(address);
      if (url.protocol === "https:" || url.protocol === "http:") return url.hostname;
    } catch {
      // not an address: a registered client's id
    }
  }
  return null;
}

/**
 * The outside apps - AI agents (issue #751) - someone allowed to act for them:
 * what each may do, since when, and when it last got a token. Removing one
 * takes back the consent and every token it holds, and the MCP endpoint stops
 * taking its access tokens at once (it checks the consent on each request).
 */
@Injectable()
export class ConnectedAppsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<ConnectedApp[]> {
    const consents = await this.prisma.client.oauthConsent.findMany({
      where: { userId, clientId: { notIn: [...OWN_CLIENT_IDS] } },
      select: { clientId: true, scopes: true, createdAt: true, client: { select: { clientId: true, name: true, uri: true, icon: true, redirectUris: true, clientDiscoveryId: true } } },
      orderBy: { createdAt: "desc" },
    });
    const lastTokens = await this.prisma.client.oauthRefreshToken.groupBy({ by: ["clientId"], where: { userId, clientId: { in: consents.map((one) => one.clientId) } }, _max: { createdAt: true } });
    const lastUsed = new Map(lastTokens.map((one) => [one.clientId, one._max.createdAt]));
    return consents.map(({ clientId, scopes, createdAt, client }) => ({
      clientId,
      name: client.name ?? appHost(client) ?? clientId,
      host: appHost(client),
      // Proven by its metadata document's address, or only said by the app when it registered.
      verified: !!client.clientDiscoveryId,
      scopes,
      connectedAt: (createdAt ?? new Date(0)).toISOString(),
      lastUsedAt: lastUsed.get(clientId)?.toISOString() ?? null,
    }));
  }

  async remove(userId: string, clientId: string): Promise<void> {
    if ((OWN_CLIENT_IDS as readonly string[]).includes(clientId)) throw new NotFoundException("No such connected app");
    const db = this.prisma.client;
    const [consents] = await db.$transaction([
      db.oauthConsent.deleteMany({ where: { userId, clientId } }),
      db.oauthRefreshToken.updateMany({ where: { userId, clientId, revoked: null }, data: { revoked: new Date() } }),
      db.oauthAccessToken.deleteMany({ where: { userId, clientId } }),
    ]);
    if (consents.count === 0) throw new NotFoundException("No such connected app");
  }

  /** Whether the person still lets this app act for them: the MCP endpoint asks on each request. */
  async allowed(userId: string, clientId: string): Promise<boolean> {
    return (await this.prisma.client.oauthConsent.count({ where: { userId, clientId } })) > 0;
  }
}
