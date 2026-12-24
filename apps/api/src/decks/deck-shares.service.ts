import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { slidesUrl } from "../common/utils/web-apps.js";
import { hasFeature } from "../features/features.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PeopleService, shareTargetColumn, type ShareTarget } from "../people/people.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { DecksService } from "./decks.service.js";

/**
 * A deck shared by name (issue #921), as a set is: with a person, a team or an
 * organisation, to view or to edit. Who manages the deck shares it; what each
 * may then do is DecksService's.
 */
@Injectable()
export class DeckSharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly decks: DecksService,
    private readonly people: PeopleService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(user: AuthenticatedUser, deckId: string) {
    await this.decks.owned(user, deckId);
    return this.prisma.client.deckShare.findMany({
      where: { deckId },
      orderBy: { createdAt: "asc" },
      select: { canEdit: true, user: { select: { id: true, displayName: true, avatarUrl: true } }, team: { select: { id: true, name: true } }, organization: { select: { id: true, name: true } } },
    });
  }

  /** Shares it, or changes what they may do; a person is told when it's shared, and when they can edit it now. */
  async share(user: AuthenticatedUser, deckId: string, to: ShareTarget, canEdit: boolean) {
    const deck = await this.decks.owned(user, deckId);
    if (to.id === { user: deck.ownerUserId, team: deck.ownerTeamId, organization: deck.ownerOrganizationId }[to.kind]) throw new BadRequestException("It's already theirs");
    await this.people.assertMayShareWith(user, to, canEdit);
    if (to.kind === "user") {
      const other = await this.prisma.client.user.findUniqueOrThrow({ where: { id: to.id }, select: { isGlobalAdmin: true } });
      if (!(await hasFeature(this.prisma.client, other, "slides"))) throw new BadRequestException("Oneverse Slides isn't open to them yet");
    }
    const where = to.kind === "user" ? { deckId_userId: { deckId, userId: to.id } } : to.kind === "team" ? { deckId_teamId: { deckId, teamId: to.id } } : { deckId_organizationId: { deckId, organizationId: to.id } };
    const before = await this.prisma.client.deckShare.findUnique({ where, select: { canEdit: true } });
    await this.prisma.client.deckShare.upsert({ where, create: { deckId, ...shareTargetColumn(to), canEdit, sharedById: user.id }, update: { canEdit } });
    if (to.kind === "user" && (!before || (canEdit && !before.canEdit))) await this.tellShared(user, deck, to.id, canEdit);
    return this.list(user, deckId);
  }

  async unshare(user: AuthenticatedUser, deckId: string, to: ShareTarget) {
    await this.decks.owned(user, deckId);
    await this.prisma.client.deckShare.deleteMany({ where: { deckId, ...shareTargetColumn(to) } });
    return this.list(user, deckId);
  }

  /** Given back by who it's shared with; through a team or an organisation, it stays. */
  async leave(user: AuthenticatedUser, deckId: string): Promise<void> {
    const { count } = await this.prisma.client.deckShare.deleteMany({ where: { deckId, userId: user.id } });
    if (count === 0) throw new NotFoundException("This presentation isn't shared with you by name");
  }

  private async tellShared(user: AuthenticatedUser, deck: { id: string; name: string }, userId: string, canEdit: boolean) {
    const by = await this.prisma.client.user.findUnique({ where: { id: user.id }, select: { displayName: true } });
    const slides = slidesUrl();
    await this.notifications.notify([{ userId, kind: "DECK_SHARED", data: { by: by?.displayName ?? "", deck: deck.name, canEdit }, url: slides && `${slides}/decks/${deck.id}`, app: "slides" }]);
  }
}
