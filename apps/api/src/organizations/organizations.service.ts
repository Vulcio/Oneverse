import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { readPhone, slugify, type OrganizationLookalike, type CreateOrganizationRequest, type DeclineOrganizationRequestRequest, type RequestOrganizationRequest, type TeamRoleValue } from "@oneverse/core";
import { Prisma, type PrismaClient } from "@oneverse/db";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { filesGoneWith } from "../storage/owned-files.js";
import { StorageService } from "../storage/storage.service.js";
import type { CreateInviteLinkDto } from "../teams/dto/create-invite-link.dto.js";
import type { UpdateOrganizationDto } from "./dto/update-organization.dto.js";
import { ownServersPolicy } from "../stem-separation/sonic-servers.js";
import { getEffectiveOrganizationSettings } from "./organization-settings.js";
import { leaveTeams } from "../teams/leave-teams.js";
import { findLookalikes } from "./organization-signup.js";
import { checkAddress } from "./address-lookup.js";

type Viewer = Pick<AuthenticatedUser, "id" | "isGlobalAdmin" | "awaitingApproval">;
type Db = PrismaClient | Prisma.TransactionClient;

/** The one organisation of a single-organisation instance: the oldest. */
export function singleOrganization(db: Db) {
  return db.organization.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
}

/**
 * Someone joining a team that's part of an organisation (issue #241) is in
 * the organisation too: a team's members are always its organisation's.
 */
export async function joinTeamOrganization(db: Db, teamId: string, userIds: string[]): Promise<void> {
  const team = await db.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
  if (!team?.organizationId || userIds.length === 0) return;
  await db.organizationMembership.createMany({ data: userIds.map((userId) => ({ organizationId: team.organizationId!, userId })), skipDuplicates: true });
}

/**
 * Teams leaving their organisation's tree (issue #241): not under a group
 * any more, and their subgroups not under them.
 */
export function leaveTree(db: Db, teamIds: string[]) {
  return db.team.updateMany({ where: { OR: [{ id: { in: teamIds } }, { parentId: { in: teamIds } }] }, data: { parentId: null } });
}

/** Teams out of their organisation: on their own, as Songverse teams again (a group that only planned would be nowhere). */
async function leaveOrganization(db: Db, teamIds: string[]) {
  await leaveTree(db, teamIds);
  await db.team.updateMany({ where: { id: { in: teamIds } }, data: { organizationId: null, usesSongverse: true } });
  // Their parts of the organisation's events stay on their calendars, as their own.
  await db.teamEvent.updateMany({ where: { teamId: { in: teamIds }, organizationEventId: { not: null } }, data: { organizationEventId: null } });
}

/**
 * Organisations (issue #241, Planiverse): the teams an organisation plans
 * together, its members and admins. With the instance's mode at "none"
 * (Songverse alone) they're out of sight: every call here but Admin's is
 * refused.
 */
@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly access: AccessPolicyService,
    private readonly storage: StorageService,
  ) {}

  async mode() {
    const { mode } = await getEffectiveOrganizationSettings();
    if (mode === "NONE") throw new NotFoundException("Organisations are turned off");
    return mode;
  }

  /** With one organisation for the instance, everyone is in it: added the first time they look. */
  private async ensureSingleMember(userId: string) {
    const only = await singleOrganization(this.prisma.client);
    if (only) await this.prisma.client.organizationMembership.createMany({ data: [{ organizationId: only.id, userId }], skipDuplicates: true });
  }

  /**
   * Whether `viewer` may create one: with several, global admins (or anyone,
   * if Admin says so and doesn't review them first, issue #364); with one, a
   * global admin while there's none.
   */
  private async canCreate(viewer: Viewer) {
    const { mode, anyoneCreates, reviewRequests } = await getEffectiveOrganizationSettings();
    if (mode === "MULTI") return viewer.isGlobalAdmin || (anyoneCreates && !reviewRequests);
    if (mode === "SINGLE") return viewer.isGlobalAdmin && !(await singleOrganization(this.prisma.client));
    return false;
  }

  /** Whether `viewer` asks for one instead (issue #364): with several, anyone allowed, and each reviewed by a global admin. */
  private async canRequest(viewer: Viewer) {
    const { mode, anyoneCreates, reviewRequests } = await getEffectiveOrganizationSettings();
    return mode === "MULTI" && anyoneCreates && reviewRequests && !viewer.isGlobalAdmin;
  }

  /** The viewer's role in it; a global admin counts as one of its admins. */
  async roleOf(viewer: Viewer, organizationId: string): Promise<TeamRoleValue | null> {
    const membership = await this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId, userId: viewer.id } }, select: { role: true } });
    return membership?.role ?? (viewer.isGlobalAdmin ? "ADMIN" : null);
  }

  private async assertMember(viewer: Viewer, organizationId: string) {
    await this.mode();
    const role = await this.roleOf(viewer, organizationId);
    if (!role) throw new NotFoundException("Organisation not found");
    return role;
  }

  private async assertAdmin(viewer: Viewer, organizationId: string) {
    if ((await this.assertMember(viewer, organizationId)) !== "ADMIN") throw new ForbiddenException("Organisation admin role required");
  }

  private summary(organization: { id: string; name: string; slug: string; description: string | null; color: string | null; bible: boolean; _count: { memberships: number; teams: number } }, role: TeamRoleValue) {
    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      description: organization.description,
      color: organization.color,
      currentUserRole: role,
      memberCount: organization._count.memberships,
      teamCount: organization._count.teams,
      bible: organization.bible,
    };
  }

  // Hidden teams (issue #664) aren't counted: the count is shown to everyone in it.
  private static readonly counts = { _count: { select: { memberships: true, teams: { where: { joining: { not: "HIDDEN" as const } } } } } } as const;

  async mine(viewer: Viewer) {
    const { mode } = await getEffectiveOrganizationSettings();
    if (mode === "NONE") return { mode, canCreate: false, organizations: [] };
    if (mode === "SINGLE") await this.ensureSingleMember(viewer.id);
    const memberships = await this.prisma.client.organizationMembership.findMany({
      where: { userId: viewer.id },
      include: { organization: { include: OrganizationsService.counts } },
      orderBy: { organization: { name: "asc" } },
    });
    const canRequest = await this.canRequest(viewer);
    return {
      mode,
      canCreate: await this.canCreate(viewer),
      canRequest,
      organizations: memberships.map((m) => this.summary(m.organization, m.role)),
      // What they asked for and isn't made yet: waiting, or declined (the last 90 days).
      requests: await this.prisma.client.organizationRequest.findMany({
        where: { requestedById: viewer.id, OR: [{ status: "PENDING" }, { status: "DECLINED", reviewedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } }] },
        orderBy: { createdAt: "desc" },
        select: OrganizationsService.requestSelect,
      }),
    };
  }

  private static readonly requestSelect = {
    id: true,
    name: true,
    description: true,
    kind: true,
    city: true,
    street: true,
    postalCode: true,
    country: true,
    responsibleFirstName: true,
    responsibleLastName: true,
    phone: true,
    addressFound: true,
    addressFoundAs: true,
    atSignup: true,
    contactName: true,
    contactEmail: true,
    website: true,
    peopleCount: true,
    duplicateNote: true,
    looksLike: true,
    status: true,
    declineReason: true,
    reviewedAt: true,
    organizationId: true,
    createdAt: true,
  } as const;

  /** The most requests someone has waiting at once. */
  private static readonly MAX_PENDING_REQUESTS = 3;

  /** Organisations and waiting requests that look like this one (issues #364, #533): see findLookalikes. */
  private lookalikes(query: Parameters<typeof findLookalikes>[1], exceptRequestId?: string) {
    return findLookalikes(this.prisma.client, query, exceptRequestId);
  }

  /**
   * Someone asks for an organisation (issue #364): reviewed by a global
   * admin, who is told. One that looks like another is refused with those it
   * looks like (409, `looksLike`) unless `duplicateNote` says why it isn't.
   */
  async request(viewer: Viewer, dto: RequestOrganizationRequest) {
    await this.mode();
    // Signed up asking for one (issue #533): a declined or withdrawn request is sent again from the waiting page.
    if (!viewer.awaitingApproval && !(await this.canRequest(viewer))) throw new ForbiddenException("Organisations aren't requested here");
    const waiting = await this.prisma.client.organizationRequest.count({ where: { requestedById: viewer.id, status: "PENDING" } });
    if (waiting >= OrganizationsService.MAX_PENDING_REQUESTS) throw new ConflictException(`You already have ${waiting} requests waiting for review`);
    const looksLike = await this.lookalikes(dto);
    assertNotLookalike(looksLike, dto.duplicateNote);
    // For the reviewer: whether the address exists (when the lookup is on); never a reason to refuse.
    const found = await checkAddress(dto);
    const request = await this.prisma.client.organizationRequest.create({
      data: {
        requestedById: viewer.id,
        name: dto.name,
        description: dto.description ?? null,
        kind: dto.kind,
        city: dto.city,
        street: dto.street ?? null,
        postalCode: dto.postalCode ?? null,
        country: dto.country ?? null,
        responsibleFirstName: dto.responsibleFirstName ?? null,
        responsibleLastName: dto.responsibleLastName ?? null,
        phone: dto.phone ? (readPhone(dto.phone, dto.country)?.e164 ?? null) : null,
        addressFound: found?.found ?? null,
        addressFoundAs: found?.as ?? null,
        atSignup: !!viewer.awaitingApproval,
        announcedAt: new Date(),
        contactName: dto.contactName,
        contactEmail: dto.contactEmail,
        website: dto.website ?? null,
        peopleCount: dto.peopleCount ?? null,
        duplicateNote: looksLike.length > 0 ? (dto.duplicateNote ?? null) : null,
        looksLike: looksLike as unknown as Prisma.InputJsonValue,
      },
      select: OrganizationsService.requestSelect,
    });
    await this.tellAdmins(viewer.id, request.name);
    return request;
  }

  /** Global admins are told someone asked for an organisation. */
  private async tellAdmins(requestedById: string, organization: string) {
    const [by, admins] = await Promise.all([
      this.prisma.client.user.findUnique({ where: { id: requestedById }, select: { displayName: true } }),
      this.prisma.client.user.findMany({ where: { isGlobalAdmin: true }, select: { id: true } }),
    ]);
    await this.notifications.notify(admins.map((admin) => ({ userId: admin.id, kind: "ORGANIZATION_REQUESTED" as const, data: { by: by?.displayName ?? "", organization }, url: "/admin/organizations" })));
  }

  /**
   * One's own requests (issue #533), and whether the account waits for one
   * to be approved: the waiting page. A request made at sign-up is announced
   * to global admins here, the first time its account is signed in - its
   * email verified, so a mistyped address asks nobody.
   */
  async myRequests(viewer: Viewer) {
    const unannounced = await this.prisma.client.organizationRequest.findMany({ where: { requestedById: viewer.id, status: "PENDING", announcedAt: null }, select: { id: true, name: true } });
    for (const one of unannounced) {
      const { count } = await this.prisma.client.organizationRequest.updateMany({ where: { id: one.id, announcedAt: null }, data: { announcedAt: new Date() } });
      if (count > 0) await this.tellAdmins(viewer.id, one.name);
    }
    const requests = await this.prisma.client.organizationRequest.findMany({
      where: { requestedById: viewer.id, OR: [{ status: "PENDING" }, { status: "DECLINED", reviewedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } }] },
      orderBy: { createdAt: "desc" },
      select: OrganizationsService.requestSelect,
    });
    return { awaitingApproval: !!viewer.awaitingApproval, requests };
  }

  /** Who asked takes it back, while it waits. */
  async withdrawRequest(viewer: Viewer, requestId: string) {
    const { count } = await this.prisma.client.organizationRequest.deleteMany({ where: { id: requestId, requestedById: viewer.id, status: "PENDING" } });
    if (count === 0) throw new NotFoundException("Request not found");
  }

  /** Admin > Organisations: the requests waiting, oldest first, then the last ones reviewed. */
  async adminRequests() {
    const select = { ...OrganizationsService.requestSelect, requestedBy: { select: { id: true, displayName: true, email: true, emailVerified: true } }, reviewedBy: { select: { id: true, displayName: true } } } as const;
    const [pending, reviewed] = await Promise.all([
      this.prisma.client.organizationRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, select }),
      this.prisma.client.organizationRequest.findMany({ where: { status: { not: "PENDING" } }, orderBy: { reviewedAt: "desc" }, take: 20, select }),
    ]);
    // What each looks like now: one made since it was sent counts too.
    const withMatches = await Promise.all(pending.map(async (one) => ({ ...one, looksLike: await this.lookalikes(one, one.id) })));
    return { pending: withMatches, reviewed };
  }

  private async pendingRequest(requestId: string) {
    const request = await this.prisma.client.organizationRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new NotFoundException("Request not found");
    if (request.status !== "PENDING") throw new ConflictException("This request was already reviewed");
    return request;
  }

  /** Made, run by who asked, with what they told; they're told, and its page shows them its checklist. */
  async approveRequest(viewer: Viewer, requestId: string) {
    await this.mode();
    const request = await this.pendingRequest(requestId);
    const organization = await this.prisma.client.$transaction(async (tx) => {
      // Reviewed once: a second admin approving at the same moment finds it taken.
      const { count } = await tx.organizationRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "APPROVED", reviewedById: viewer.id, reviewedAt: new Date() } });
      if (count === 0) throw new ConflictException("This request was already reviewed");
      const made = await tx.organization.create({
        data: {
          name: request.name,
          slug: await this.slugFor(request.name),
          description: request.description,
          kind: request.kind,
          city: request.city,
          street: request.street,
          postalCode: request.postalCode,
          country: request.country,
          responsibleFirstName: request.responsibleFirstName,
          responsibleLastName: request.responsibleLastName,
          phone: request.phone,
          contactName: request.contactName,
          contactEmail: request.contactEmail,
          website: request.website,
          memberships: { create: { userId: request.requestedById, role: "ADMIN" } },
        },
        select: { id: true, name: true },
      });
      await tx.organizationRequest.update({ where: { id: requestId }, data: { organizationId: made.id } });
      // Signed up with it (issue #533): in now.
      if (request.atSignup) await tx.user.update({ where: { id: request.requestedById }, data: { awaitingApprovalSince: null } });
      return made;
    });
    await this.notifications.notify([{ userId: request.requestedById, kind: "ORGANIZATION_APPROVED", data: { organization: organization.name }, url: `/organizations/${organization.id}` }]);
    return { organizationId: organization.id };
  }

  /** Not made; who asked is told why. */
  async declineRequest(viewer: Viewer, requestId: string, dto: DeclineOrganizationRequestRequest) {
    const request = await this.pendingRequest(requestId);
    const { count } = await this.prisma.client.organizationRequest.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: { status: "DECLINED", declineReason: dto.reason ?? null, reviewedById: viewer.id, reviewedAt: new Date() },
    });
    if (count === 0) throw new ConflictException("This request was already reviewed");
    await this.notifications.notify([{ userId: request.requestedById, kind: "ORGANIZATION_DECLINED", data: { organization: request.name, note: dto.reason ?? "" }, url: "/organizations" }]);
  }

  /** A free slug from its name: "grace-church", then "grace-church-2"… */
  private async slugFor(name: string) {
    const base = slugify(name) || "organisation";
    const taken = new Set((await this.prisma.client.organization.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map((o) => o.slug));
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  /** A new organisation, `adminId` its first admin. */
  async createFor(adminId: string, dto: CreateOrganizationRequest) {
    const organization = await this.prisma.client.organization.create({
      data: { name: dto.name, slug: await this.slugFor(dto.name), description: dto.description ?? null, memberships: { create: { userId: adminId, role: "ADMIN" } } },
      include: OrganizationsService.counts,
    });
    return this.summary(organization, "ADMIN");
  }

  async create(viewer: Viewer, dto: CreateOrganizationRequest) {
    await this.mode();
    if (dto.adminEmail) throw new BadRequestException(["adminEmail is for Admin > Organisations only"]);
    if (!(await this.canCreate(viewer))) throw new ForbiddenException("You can't create an organisation here");
    return this.createFor(viewer.id, dto);
  }

  async findOne(viewer: Viewer, organizationId: string) {
    const role = await this.assertMember(viewer, organizationId);
    const hidden = await this.access.hiddenTeamIds(viewer, organizationId);
    const organization = await this.prisma.client.organization.findUniqueOrThrow({
      where: { id: organizationId },
      include: {
        ...OrganizationsService.counts,
        teams: {
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            color: true,
            avatarUrl: true,
            usesSongverse: true,
            usesPlan: true,
            parentId: true,
            confirmOffers: true,
            joining: true,
            positions: { select: { id: true, name: true }, orderBy: { createdAt: "asc" } },
            // One's own ask to join it, and the asks waiting (issue #664).
            joinRequests: { where: { OR: [{ userId: viewer.id }, { status: "PENDING" }] }, select: { userId: true, status: true, declineReason: true } },
            _count: { select: { memberships: true } }, memberships: { where: { userId: viewer.id }, select: { id: true, role: true } } },
        },
      },
    });
    return {
      ...this.summary(organization, role),
      kind: organization.kind,
      city: organization.city,
      street: organization.street,
      postalCode: organization.postalCode,
      country: organization.country,
      // Who answers for it, and how to reach them: for its admins and this server's, not every member (issue #661).
      ...((role === "ADMIN" || viewer.isGlobalAdmin) && {
        responsibleFirstName: organization.responsibleFirstName,
        responsibleLastName: organization.responsibleLastName,
        phone: organization.phone,
        contactName: organization.contactName,
        contactEmail: organization.contactEmail,
      }),
      website: organization.website,
      // Songs its sets may ask for (issue #621): null no limit, 0 none.
      songRequestsPerSet: organization.songRequestsPerSet,
      // What its images and videos are kept as (issue #910); null: the server's.
      mediaMaxSide: organization.mediaMaxSide,
      mediaMaxPictureMb: organization.mediaMaxPictureMb,
      mediaMaxVideoMb: organization.mediaMaxVideoMb,
      // Its admins' setup checklist (issue #364): what's done, until they put it away.
      setup: role === "ADMIN" ? await this.setup(organizationId, organization.onboardingDismissedAt) : null,
      // A hidden team (issue #664) only for its members and the organisation's admins.
      teams: organization.teams.filter((team) => !hidden.has(team.id)).map((team) => ({
        id: team.id,
        name: team.name,
        color: team.color,
        avatarUrl: team.avatarUrl,
        memberCount: team._count.memberships,
        mine: team.memberships.length > 0,
        usesSongverse: team.usesSongverse,
        usesPlan: team.usesPlan,
        parentId: team.parentId,
        confirmOffers: team.confirmOffers,
        joining: team.joining,
        myRequest: ((request) => (request ? { status: request.status, declineReason: request.declineReason } : null))(team.joinRequests.find((request) => request.userId === viewer.id)),
        // For those who run it: its admins, the organisation's, the server's.
        ...((role === "ADMIN" || viewer.isGlobalAdmin || team.memberships[0]?.role === "ADMIN") && { pendingRequests: team.joinRequests.filter((request) => request.status === "PENDING").length }),
        positions: team.positions,
      })),
    };
  }

  /** How far its admins got setting it up: people, teams, rights, its own bucket and Sonic server. */
  private async setup(organizationId: string, dismissedAt: Date | null) {
    const [settings, sonicPolicy, members, inviteLinks, teams, ownRoles, storage, sonic] = await Promise.all([
      getEffectiveOrganizationSettings(),
      ownServersPolicy(),
      this.prisma.client.organizationMembership.count({ where: { organizationId } }),
      this.prisma.client.organizationInviteLink.count({ where: { organizationId } }),
      this.prisma.client.team.count({ where: { organizationId } }),
      this.prisma.client.role.count({ where: { ownerOrganizationId: organizationId } }),
      this.prisma.client.organizationStorage.count({ where: { organizationId } }),
      this.prisma.client.sonicServer.count({ where: { organizationId } }),
    ]);
    return {
      dismissed: dismissedAt !== null,
      invited: members > 1 || inviteLinks > 0,
      teams: teams > 0,
      roles: ownRoles > 0,
      storage: storage > 0,
      sonic: sonic > 0,
      // The steps this server offers: its own bucket and Sonic server only where Admin allows them.
      storageAllowed: settings.ownStorage,
      sonicAllowed: sonicPolicy.allowed,
    };
  }

  async update(viewer: Viewer, organizationId: string, dto: UpdateOrganizationDto) {
    await this.assertAdmin(viewer, organizationId);
    if (dto.defaultSongbookId) await this.assertDefaultSongbook(organizationId, dto.defaultSongbookId);
    await this.prisma.client.organization.update({
      where: { id: organizationId },
      data: {
        ...(dto.defaultSongbookId !== undefined && { defaultSongbookId: dto.defaultSongbookId }),
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.bible !== undefined && { bible: dto.bible }),
        ...(dto.city !== undefined && { city: dto.city }),
        ...(dto.street !== undefined && { street: dto.street }),
        ...(dto.postalCode !== undefined && { postalCode: dto.postalCode }),
        ...(dto.country !== undefined && { country: dto.country || null }),
        ...(dto.responsibleFirstName !== undefined && { responsibleFirstName: dto.responsibleFirstName }),
        ...(dto.responsibleLastName !== undefined && { responsibleLastName: dto.responsibleLastName }),
        ...(dto.phone !== undefined && { phone: dto.phone ? (readPhone(dto.phone, dto.country || undefined)?.e164 ?? null) : null }),
        ...(dto.contactName !== undefined && { contactName: dto.contactName }),
        ...(dto.contactEmail !== undefined && { contactEmail: dto.contactEmail || null }),
        ...(dto.website !== undefined && { website: dto.website || null }),
        ...(dto.songRequestsPerSet !== undefined && { songRequestsPerSet: dto.songRequestsPerSet }),
        ...(dto.mediaMaxSide !== undefined && { mediaMaxSide: dto.mediaMaxSide }),
        ...(dto.mediaMaxPictureMb !== undefined && { mediaMaxPictureMb: dto.mediaMaxPictureMb }),
        ...(dto.mediaMaxVideoMb !== undefined && { mediaMaxVideoMb: dto.mediaMaxVideoMb }),
        ...(dto.onboardingDone !== undefined && { onboardingDismissedAt: dto.onboardingDone ? new Date() : null }),
      },
    });
    return this.findOne(viewer, organizationId);
  }

  /** What can be its default songbook (issue #1081): its own, read by everyone in it, its numbers not a printed book's. */
  private async assertDefaultSongbook(organizationId: string, songbookId: string): Promise<void> {
    const songbook = await this.prisma.client.songbook.findUnique({ where: { id: songbookId }, select: { ownerOrganizationId: true, readers: true, sourceCatalogId: true } });
    if (songbook?.ownerOrganizationId !== organizationId) throw new BadRequestException(["defaultSongbookId must be one of the organisation's songbooks"]);
    if (songbook.readers !== "ORGANIZATION") throw new BadRequestException(["defaultSongbookId must be a songbook everyone in the organisation reads"]);
    if (songbook.sourceCatalogId) throw new BadRequestException(["defaultSongbookId can't be a songbook started from a catalogue: its numbers are the printed book's"]);
  }

  /** Its teams stay, on their own again (onDelete: SetNull); its memberships and links go with it. */
  async remove(viewer: Viewer, organizationId: string) {
    await this.assertAdmin(viewer, organizationId);
    await this.deleteOrganization(organizationId);
  }

  async members(viewer: Viewer, organizationId: string) {
    await this.assertMember(viewer, organizationId);
    const memberships = await this.prisma.client.organizationMembership.findMany({
      where: { organizationId },
      include: { user: { select: { id: true, displayName: true, avatarUrl: true } } },
      orderBy: { joinedAt: "asc" },
    });
    return memberships.map((m) => ({ userId: m.user.id, displayName: m.user.displayName, avatarUrl: m.user.avatarUrl, role: m.role, joinedAt: m.joinedAt }));
  }

  private async assertNotLastAdmin(organizationId: string, userId: string) {
    const others = await this.prisma.client.organizationMembership.count({ where: { organizationId, role: "ADMIN", userId: { not: userId } } });
    if (others === 0) throw new ConflictException("An organisation must have at least one admin");
  }

  async setRole(viewer: Viewer, organizationId: string, userId: string, role: TeamRoleValue) {
    await this.assertAdmin(viewer, organizationId);
    const membership = await this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role === "ADMIN" && role !== "ADMIN") await this.assertNotLastAdmin(organizationId, userId);
    await this.prisma.client.organizationMembership.update({ where: { id: membership.id }, data: { role } });
    return (await this.members(viewer, organizationId)).find((member) => member.userId === userId)!;
  }

  /**
   * Out of the organisation, and so out of its teams - unless they're the
   * last admin of one of those (another admin first, or the team taken out).
   */
  private async removeMembership(organizationId: string, userId: string) {
    const membership = await this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role === "ADMIN") await this.assertNotLastAdmin(organizationId, userId);
    const teams = await this.prisma.client.teamMembership.findMany({ where: { userId, team: { organizationId } }, select: { teamId: true, role: true, team: { select: { name: true } } } });
    for (const team of teams.filter((one) => one.role === "ADMIN")) {
      const others = await this.prisma.client.teamMembership.count({ where: { teamId: team.teamId, role: "ADMIN", userId: { not: userId } } });
      if (others === 0) throw new ConflictException(`They're the only admin of ${team.team.name}: make someone else its admin first`);
    }
    await this.prisma.client.$transaction(async (tx) => {
      await leaveTeams(tx, userId, teams.map((team) => team.teamId));
      await tx.organizationMembership.delete({ where: { id: membership.id } });
    });
  }

  async removeMember(viewer: Viewer, organizationId: string, userId: string) {
    await this.assertAdmin(viewer, organizationId);
    await this.removeMembership(organizationId, userId);
  }

  async leave(viewer: Viewer, organizationId: string) {
    const { mode } = await getEffectiveOrganizationSettings();
    if (mode === "SINGLE") throw new BadRequestException(["Everyone is in this instance's organisation"]);
    await this.assertMember(viewer, organizationId);
    await this.removeMembership(organizationId, viewer.id);
  }

  async inviteLinks(viewer: Viewer, organizationId: string) {
    await this.assertAdmin(viewer, organizationId);
    return this.prisma.client.organizationInviteLink.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } });
  }

  async createInviteLink(viewer: Viewer, organizationId: string, dto: CreateInviteLinkDto) {
    await this.assertAdmin(viewer, organizationId);
    return this.prisma.client.organizationInviteLink.create({
      data: {
        organizationId,
        role: dto.role ?? "MEMBER",
        expiresAt: dto.expiresInDays ? new Date(Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000) : null,
        maxUses: dto.maxUses ?? null,
      },
    });
  }

  async revokeInviteLink(viewer: Viewer, organizationId: string, linkId: string) {
    await this.assertAdmin(viewer, organizationId);
    const { count } = await this.prisma.client.organizationInviteLink.deleteMany({ where: { id: linkId, organizationId } });
    if (count === 0) throw new NotFoundException("Invite link not found");
  }

  async join(viewer: Viewer, token: string) {
    await this.mode();
    const link = await this.prisma.client.organizationInviteLink.findUnique({ where: { token } });
    if (!link) throw new NotFoundException("Invite link not found or revoked");
    const member = () => this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId: link.organizationId, userId: viewer.id } } });
    // Already in it: the organisation, not an error, as for a team's link.
    let existing = await member();
    if (!existing) {
      if (link.expiresAt && link.expiresAt < new Date()) throw new ForbiddenException("This invite link has expired");
      try {
        await this.prisma.client.$transaction(async (tx) => {
          // Counted first, only while uses are left: people joining at once are let in one after the other (issue #789).
          const { count } = await tx.organizationInviteLink.updateMany({ where: { id: link.id, ...(link.maxUses !== null && { usedCount: { lt: link.maxUses } }) }, data: { usedCount: { increment: 1 } } });
          if (count === 0) throw new ForbiddenException("This invite link has reached its usage limit");
          await tx.organizationMembership.create({ data: { organizationId: link.organizationId, userId: viewer.id, role: link.role } });
        });
      } catch (error) {
        // The same person joining by two requests at once: the other one did.
        existing = error instanceof ForbiddenException || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") ? await member() : null;
        if (!existing) throw error;
      }
    }
    const organization = await this.prisma.client.organization.findUniqueOrThrow({ where: { id: link.organizationId }, include: OrganizationsService.counts });
    return this.summary(organization, existing?.role ?? link.role);
  }

  /** A team taken out by the organisation's admins: on its own again, its members and songs untouched. */
  async removeTeam(viewer: Viewer, organizationId: string, teamId: string) {
    await this.assertAdmin(viewer, organizationId);
    const count = await this.prisma.client.$transaction(async (tx) => {
      const count = await tx.team.count({ where: { id: teamId, organizationId } });
      if (count) await leaveOrganization(tx, [teamId]);
      return count;
    });
    if (count === 0) throw new NotFoundException("Team not found in this organisation");
  }

  /**
   * A team put in an organisation by its admins, who must be the
   * organisation's admins too; its members join the organisation. Null
   * takes it out.
   */
  async setTeamOrganization(viewer: Viewer, teamId: string, organizationId: string | null) {
    await this.mode();
    if (organizationId !== null) {
      if ((await this.roleOf(viewer, organizationId)) !== "ADMIN") throw new ForbiddenException("Only the organisation's admins can add a team to it");
      const members = await this.prisma.client.teamMembership.findMany({ where: { teamId }, select: { userId: true } });
      await this.prisma.client.$transaction(async (tx) => {
        const before = await tx.team.findUniqueOrThrow({ where: { id: teamId }, select: { organizationId: true } });
        if (before.organizationId !== organizationId) await leaveTree(tx, [teamId]);
        await tx.team.update({ where: { id: teamId }, data: { organizationId } });
        await joinTeamOrganization(tx, teamId, members.map((member) => member.userId));
      });
    } else {
      await this.prisma.client.$transaction((tx) => leaveOrganization(tx, [teamId]));
    }
  }

  // --- Admin > Organisations

  async adminList() {
    const organizations = await this.prisma.client.organization.findMany({
      orderBy: { name: "asc" },
      include: { ...OrganizationsService.counts, memberships: { where: { role: "ADMIN" }, select: { user: { select: { id: true, displayName: true, email: true } } } } },
    });
    return organizations.map((organization) => ({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      createdAt: organization.createdAt,
      memberCount: organization._count.memberships,
      teamCount: organization._count.teams,
      admins: organization.memberships.map((m) => m.user),
    }));
  }

  /** By a global admin: run by them, or by the account with `adminEmail`. With one organisation for the instance, only while there's none. */
  async adminCreate(viewer: Viewer, dto: CreateOrganizationRequest) {
    const { mode } = await getEffectiveOrganizationSettings();
    if (mode === "SINGLE" && (await singleOrganization(this.prisma.client))) throw new ConflictException("This instance already has its organisation");
    let adminId = viewer.id;
    if (dto.adminEmail) {
      const user = await this.prisma.client.user.findUnique({ where: { email: dto.adminEmail }, select: { id: true } });
      if (!user) throw new BadRequestException(["adminEmail must be someone's account"]);
      adminId = user.id;
    }
    const { id } = await this.createFor(adminId, { name: dto.name, description: dto.description });
    return (await this.adminList()).find((one) => one.id === id)!;
  }

  async adminRemove(organizationId: string) {
    if (!(await this.prisma.client.organization.findUnique({ where: { id: organizationId }, select: { id: true } }))) throw new NotFoundException("Organisation not found");
    await this.deleteOrganization(organizationId);
  }

  /** Its teams on their own again, out of its tree. */
  private async deleteOrganization(organizationId: string) {
    // Its teams' files in its own bucket (issue #206) would be lost: moved back first.
    if (await this.prisma.client.organizationStorage.count({ where: { organizationId } })) {
      throw new ConflictException("This organisation keeps its teams' files in its own storage: stop using it first, so they're moved back, then delete it");
    }
    // Its songs, songbooks (issue #620) and decks (#646) would be left with no owner.
    const [songs, songbooks, decks, quizzes, media] = await Promise.all([
      this.prisma.client.songVersion.count({ where: { ownerOrganizationId: organizationId } }),
      this.prisma.client.songbook.count({ where: { ownerOrganizationId: organizationId } }),
      this.prisma.client.deck.count({ where: { ownerOrganizationId: organizationId } }),
      this.prisma.client.quiz.count({ where: { ownerOrganizationId: organizationId } }),
      this.prisma.client.mediaFile.count({ where: { ownerOrganizationId: organizationId, deletedAt: null } }),
    ]);
    if (songs + songbooks > 0) throw new ConflictException("This organisation has songbooks and songs of its own: delete them first, then delete it");
    if (decks > 0) throw new ConflictException("This organisation has presentations of its own: delete them first, then delete it");
    if (quizzes > 0) throw new ConflictException("This organisation has quizzes of its own: delete them first, then delete it");
    if (media > 0) throw new ConflictException("This organisation has files in Media: delete them first, then delete it");
    const files = await this.prisma.client.$transaction(async (tx) => {
      const teams = await tx.team.findMany({ where: { organizationId }, select: { id: true } });
      await leaveOrganization(tx, teams.map((team) => team.id));
      // Its brands, series and archives go with it (cascading), and their files with those (issue #794).
      const gone = await filesGoneWith(tx, { organizationId });
      await tx.organization.delete({ where: { id: organizationId } });
      return gone;
    });
    await this.storage.deleteUnreferenced(files);
  }
}

/**
 * Refuses an organisation that looks like one already here or asked for
 * (issues #364, #533): nearly the same name at the same address always
 * (`ORGANIZATION_EXISTS`: ask its admins for an invitation instead), one
 * only close unless a note says why it isn't the same.
 */
export function assertNotLookalike(looksLike: OrganizationLookalike[], duplicateNote: string | undefined | null) {
  const same = looksLike.filter((one) => one.match === "same");
  if (same.length > 0) {
    throw new ConflictException({ statusCode: 409, code: "ORGANIZATION_EXISTS", message: "This organisation is already here or asked for: ask its admins to invite you", looksLike: same });
  }
  if (looksLike.length > 0 && !duplicateNote) {
    throw new ConflictException({ statusCode: 409, code: "ORGANIZATION_LOOKS_LIKE", message: "This looks like an organisation that's already here or asked for: say why it isn't the same to ask anyway", looksLike });
  }
}
