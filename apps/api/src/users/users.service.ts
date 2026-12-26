import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { planShown } from "../access/plan-access.js";
import { songverseAccess } from "../access/songverse-access.js";
import { hasFeature, openFeatures } from "../features/features.js";
import { ConfigService } from "@nestjs/config";
import { ACCOUNT_THEMES, INSTRUMENTS, joinedName, nameParts, type AccountThemeValue, type AppLink, mergeDisplaySettings, orderInstruments, orderTechRoles, type SavedDisplaySettings } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { PrismaService } from "../prisma/prisma.service.js";
import { ImageService } from "../images/image.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { StorageService } from "../storage/storage.service.js";
import { detectAvatarImageType } from "./avatar-image.js";
import { capabilitiesOf } from "../roles/capabilities.js";
import { oneverseUrl, planiverseUrl, screenUrl, slidesUrl, songverseUrl } from "../common/utils/web-apps.js";
import { customInstrumentIds } from "../instruments/instruments.service.js";
import type { UpdateUserDto } from "./dto/update-user.dto.js";

const SELECT = {
  id: true,
  email: true,
  displayName: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
  locale: true,
  theme: true,
  displayMode: true,
  capoDisplayMode: true,
  chordNotation: true,
  liveView: true,
  chordDiagrams: true,
  chordColors: true,
  leftHanded: true,
  weekStartsOn: true,
  guitarTuning: true,
  ukuleleTuning: true,
  pianoSmooth: true,
  pianoHands: true,
  pianoNoteNames: true,
  displaySettings: true,
  voicingPreference: true,
  isGlobalAdmin: true,
  instruments: true,
  techRoles: true,
  profilePromptSkippedAt: true,
  awaitingApprovalSince: true,
} as const;

/** How long a skipped "What do you play or do?" waits before it's asked again (issue #109). */
export const PROFILE_PROMPT_AGAIN_DAYS = 30;

/**
 * Whether to ask "What do you play or do?" (issue #109): nothing said yet,
 * and not skipped lately (joining a team asks again, see TeamsService).
 */
function asksProfile(user: { instruments: string[]; techRoles: string[]; profilePromptSkippedAt: Date | null }): boolean {
  if (user.instruments.length > 0 || user.techRoles.length > 0) return false;
  return !user.profilePromptSkippedAt || Date.now() - user.profilePromptSkippedAt.getTime() > PROFILE_PROMPT_AGAIN_DAYS * 86_400_000;
}

/** Stored roles no longer on the lists are dropped, the rest shown in list order; whether to ask what they play (issue #109), not when they skipped it. */
function toProfile<T extends { displayName: string; firstName: string | null; lastName: string | null; theme: string | null; instruments: string[]; techRoles: string[]; profilePromptSkippedAt: Date | null; awaitingApprovalSince?: Date | null }>(user: T, customInstruments: readonly string[]) {
  const rest: Omit<T, "profilePromptSkippedAt" | "awaitingApprovalSince"> & { profilePromptSkippedAt?: Date | null; awaitingApprovalSince?: Date | null } = { ...user };
  delete rest.profilePromptSkippedAt;
  delete rest.awaitingApprovalSince;
  // Waiting for their organisation's approval (issue #533): a global admin never waits.
  const awaitingApproval = !!user.awaitingApprovalSince && !(user as { isGlobalAdmin?: boolean }).isGlobalAdmin;
  // The name in two parts and the theme (issue #540): a name never set in two is displayName split.
  const theme: AccountThemeValue | null = (ACCOUNT_THEMES as readonly string[]).includes(user.theme ?? "") ? (user.theme as AccountThemeValue) : null;
  return { ...(rest as Omit<T, "profilePromptSkippedAt" | "awaitingApprovalSince">), ...nameParts(user), theme, instruments: orderInstruments(user.instruments, customInstruments), techRoles: orderTechRoles(user.techRoles), askProfile: asksProfile(user), awaitingApproval };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly images: ImageService,
  ) {}

  async findMe(userId: string) {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId }, select: SELECT });
    if (!user) throw new NotFoundException("User not found");
    return this.withRoles(toProfile(user, await customInstrumentIds(this.prisma.client)));
  }

  /**
   * The apps they can open (issue #552), for the hub's tiles and every app's
   * switcher: those deployed (their address set here), Oneverse for
   * everyone; Plan for those who run something in it (planShown, issue #948);
   * Songverse with songverseAccess (issue #622), else offered to turn on; the
   * screens' console with Songverse (a set's editors present it) or a role
   * that runs screens, on any team. A global admin, all of them.
   */
  async listApps(user: { id: string; isGlobalAdmin: boolean }): Promise<AppLink[]> {
    const db = this.prisma.client;
    const [access, plan, operates] = await Promise.all([
      songverseAccess(db, user),
      planShown(db, user),
      db.roleAssignment.count({ where: { role: { canOperateScreens: true }, OR: [{ userId: user.id }, { team: { memberships: { some: { userId: user.id } } } }] } }),
    ]);
    const songverse = access.has;
    // Not for everyone yet (Admin > Features): Oneverse Slides.
    const slides = await hasFeature(db, user, "slides");
    const screen = songverse || operates > 0;
    // Songverse not theirs yet (issue #622): its tile offers to turn it on, the switcher leaves it out.
    const addresses: [AppLink["app"], string | null, boolean, boolean][] = [
      ["oneverse", oneverseUrl(), true, false],
      ["plan", planiverseUrl(), plan, false],
      ["songverse", songverseUrl(), true, !songverse],
      ["screen", screenUrl(), screen, false],
      // Oneverse Slides (issue #646): anyone it's open to makes decks of their own.
      ["slides", slidesUrl(), slides, false],
    ];
    return addresses.flatMap(([app, url, shown, turnOn]) => (url && shown ? [{ app, url, ...(turnOn && { turnOn: true }) }] : []));
  }

  /** "What do you play or do?" skipped (issue #109): asked again in a while. */
  async skipProfilePrompt(userId: string): Promise<void> {
    await this.prisma.client.user.update({ where: { id: userId }, data: { profilePromptSkippedAt: new Date() } });
  }

  /** What their roles allow them (issue #160), and which roles they have - their own and their teams'. */
  private async withRoles<T extends { id: string }>(user: T) {
    const capabilities = await capabilitiesOf(this.prisma.client, user.id);
    const roles = await this.prisma.client.role.findMany({ where: { id: { in: capabilities.roleIds } }, select: { name: true }, orderBy: { name: "asc" } });
    return {
      ...user,
      isReviewer: capabilities.canReview,
      canSeparateStems: capabilities.canSeparateStems,
      // Audio files (issue #183): a role's, or a global admin's.
      canUploadAudio: capabilities.canUploadAudio || ("isGlobalAdmin" in user && user.isGlobalAdmin === true),
      roles: roles.map((role) => role.name),
      permissions: capabilities.permissions,
      songverse: await songverseAccess(this.prisma.client, { id: user.id, isGlobalAdmin: "isGlobalAdmin" in user && user.isGlobalAdmin === true }),
      // Features not ready for everyone that are open to them (Admin > Features).
      features: await openFeatures(this.prisma.client, { isGlobalAdmin: "isGlobalAdmin" in user && user.isGlobalAdmin === true }),
    };
  }

  async updateMe(userId: string, dto: UpdateUserDto) {
    const custom = await customInstrumentIds(this.prisma.client);
    // A built-in instrument or one an admin added (issue #166); anything else is refused, by name.
    const unknown = dto.instruments?.filter((value) => !(INSTRUMENTS as readonly string[]).includes(value) && !custom.includes(value)) ?? [];
    if (unknown.length > 0) throw new BadRequestException([`instruments must be on the list: ${unknown.join(", ")} isn't`]);
    // A mode's display settings (issue #209): merged into what's kept, null back to the account's.
    const displaySettings = dto.displaySettings
      ? mergeDisplaySettings(
          ((await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId }, select: { displaySettings: true } })).displaySettings ?? {}) as SavedDisplaySettings,
          dto.displaySettings,
        )
      : undefined;
    // The name in two parts (issue #540): what isn't sent stays as it was, and others see them joined.
    let names: { firstName: string; lastName: string; displayName: string } | undefined;
    if (dto.firstName !== undefined || dto.lastName !== undefined) {
      const current = nameParts(await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true, firstName: true, lastName: true } }));
      const firstName = (dto.firstName ?? current.firstName).trim();
      const lastName = (dto.lastName ?? current.lastName).trim();
      const displayName = joinedName(firstName, lastName);
      if (!displayName) throw new BadRequestException(["firstName and lastName must not both be empty"]);
      names = { firstName, lastName, displayName };
    }
    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data: {
        ...(displaySettings && { displaySettings: displaySettings as Prisma.InputJsonValue }),
        locale: dto.locale,
        // A name in one piece (an older client) starts over: shown as it was typed, split again when read.
        ...(dto.displayName !== undefined && !names && { displayName: dto.displayName, firstName: null, lastName: null }),
        ...names,
        theme: dto.theme,
        capoDisplayMode: dto.capoDisplayMode,
        chordNotation: dto.chordNotation,
        liveView: dto.liveView,
        chordDiagrams: dto.chordDiagrams,
        chordColors: dto.chordColors,
        leftHanded: dto.leftHanded,
        weekStartsOn: dto.weekStartsOn,
        guitarTuning: dto.guitarTuning,
        ukuleleTuning: dto.ukuleleTuning,
        pianoSmooth: dto.pianoSmooth,
        pianoHands: dto.pianoHands,
        pianoNoteNames: dto.pianoNoteNames,
        instruments: dto.instruments && orderInstruments(dto.instruments, custom),
        techRoles: dto.techRoles && orderTechRoles(dto.techRoles),
        personalSongverse: dto.personalSongverse,
      },
      select: SELECT,
    });
    return this.withRoles(toProfile(user, custom));
  }

  getStorageUsage(userId: string) {
    return this.quota.getUsage(userId);
  }

  /**
   * Stored normalized (square, at most 512px, WebP, no metadata) whatever the
   * client sent. Avatars don't count toward the storage limit.
   */
  async setAvatar(userId: string, upload: Buffer) {
    const { body, contentType } = await this.images.normalizeAvatar(upload);
    const previous = await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarStorageKey: true } });
    const { hash } = await this.storage.put(body, contentType);
    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data: { avatarStorageKey: hash, avatarUrl: this.avatarUrlFor(userId, hash) },
      select: SELECT,
    });
    if (previous.avatarStorageKey && previous.avatarStorageKey !== hash) {
      await this.storage.deleteUnreferenced([previous.avatarStorageKey]);
    }
    return toProfile(user, await customInstrumentIds(this.prisma.client));
  }

  async removeAvatar(userId: string) {
    const previous = await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarStorageKey: true } });
    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data: { avatarStorageKey: null, avatarUrl: null },
      select: SELECT,
    });
    if (previous.avatarStorageKey) await this.storage.deleteUnreferenced([previous.avatarStorageKey]);
    return toProfile(user, await customInstrumentIds(this.prisma.client));
  }

  /**
   * Public, but only ever serves a user's *current* avatar: storage keys are
   * content hashes shared with attachments, so serving any key on request
   * would expose private files.
   */
  async getAvatar(userId: string, key: string, size?: number): Promise<{ body: Buffer; contentType: string }> {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: { avatarStorageKey: true, deletedAt: true },
    });
    if (!user || user.deletedAt || !user.avatarStorageKey || user.avatarStorageKey !== key) {
      throw new NotFoundException("Avatar not found");
    }
    if (size !== undefined) {
      return this.images.resize(key, () => this.storage.get(key), size);
    }
    const body = await this.storage.get(key);
    return { body, contentType: detectAvatarImageType(body) ?? "application/octet-stream" };
  }

  // Absolute, since the web app renders it from a different origin. The key
  // in the path changes with every new image, so it can be cached forever.
  private avatarUrlFor(userId: string, key: string): string {
    const apiOrigin = new URL(this.config.get<string>("AUTH_URL") ?? "http://localhost:3001").origin;
    return `${apiOrigin}/users/${userId}/avatar/${key}`;
  }
}
