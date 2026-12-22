import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { mergeSnapshots, snapshotChanges, type SongSnapshot, SUGGESTIONS_PAGE } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SongHistoryService } from "../song-versions/song-history.service.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import type { CreateSuggestionDto } from "./suggestions.dto.js";

/** What a suggestion stores: the song as it was when it was made, and as it would leave it. */
interface SuggestedChange {
  $schema: "song-change/v1";
  base: SongSnapshot;
  proposed: SongSnapshot;
}

const SELECT = {
  id: true,
  state: true,
  createdAt: true,
  updatedAt: true,
  reviewedAt: true,
  description: true,
  reviewNotes: true,
  proposedChange: true,
  proposer: { select: { id: true, displayName: true } },
  reviewer: { select: { id: true, displayName: true } },
  songVersion: { select: { id: true, title: true, versionName: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } },
} satisfies Prisma.ChangeProposalSelect;

type Row = Prisma.ChangeProposalGetPayload<{ select: typeof SELECT }>;

const OPEN = ["OPEN", "UNDER_REVIEW"] as const;
const NOT_OPEN = "This suggestion is no longer open";

/** What answering a suggestion writes. */
const review = (user: AuthenticatedUser, state: "ACCEPTED" | "REJECTED", notes?: string) => ({ state, reviewerId: user.id, reviewedAt: new Date(), reviewNotes: notes?.trim() || null });

function readChange(json: Prisma.JsonValue): SuggestedChange {
  const change = json as unknown as SuggestedChange | null;
  if (change?.$schema !== "song-change/v1") throw new Error("Not a song-change/v1");
  return change;
}

/** A suggestion in a list: who, which song, where it stands, what it changes. */
function summary({ proposedChange, songVersion, ...row }: Row) {
  const change = readChange(proposedChange);
  const { id, title, versionName, ownerScope } = songVersion;
  return { ...row, song: { id, title, versionName, ownerScope }, changes: snapshotChanges(change.base, change.proposed) };
}

const isReviewer = (user: AuthenticatedUser) => user.isGlobalAdmin || user.isReviewer;

/**
 * Suggested changes to songs one can read and not edit (issues #74, #754):
 * the chart, details or credits, made in the song editor. A catalogue
 * song's are reviewed by the server's reviewers; any other song's by who
 * can edit it (canEditContent: its owner, its team's or organisation's
 * admins, the teams editing its organisation's songbooks, those it's
 * shared with to edit), who are told. Accepting saves it as an edit
 * credited to who suggested it, on top of whatever changed since, unless
 * the same part was changed since too.
 */
@Injectable()
export class SuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly songs: SongVersionsService,
    private readonly history: SongHistoryService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(user: AuthenticatedUser, songVersionId: string, dto: CreateSuggestionDto) {
    await this.access.assertCanSeeSong(user, songVersionId);
    const song = await this.prisma.client.songVersion.findUniqueOrThrow({
      where: { id: songVersionId },
      select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
    });
    if (song.ownerScope !== "GLOBAL" && (await this.access.canEditContent(user, song))) throw new BadRequestException("You can change this song yourself");
    const { message, ...update } = dto;
    const { before, after } = await this.songs.previewUpdate(user, songVersionId, update);
    const changes = snapshotChanges(before, after);
    if (changes.length === 0) throw new BadRequestException("That doesn't change anything");
    const change: SuggestedChange = { $schema: "song-change/v1", base: before, proposed: after };
    const row = await this.prisma.client.changeProposal.create({
      data: {
        songVersionId,
        proposerId: user.id,
        type: changes.length === 1 && changes[0] === "details" ? "METADATA_UPDATE" : "FULL_REVISION",
        title: after.details.title,
        description: message?.trim() || null,
        proposedChange: change as unknown as Prisma.InputJsonValue,
      },
      select: SELECT,
    });
    // Those who can edit it are told (issue #754); a catalogue song's reviewers find it in Review.
    if (song.ownerScope !== "GLOBAL") {
      const editors = (await this.access.contentEditorsOf(songVersionId)).filter((id) => id !== user.id);
      await this.notifications.notify(
        editors.map((userId) => ({
          userId,
          kind: "SUGGESTION_RECEIVED" as const,
          data: { by: row.proposer.displayName, song: row.songVersion.title, ...(row.description ? { note: row.description } : {}) },
          url: `/review/suggestions/${row.id}`,
        })),
        user.id,
      );
    }
    return summary(row);
  }

  /**
   * The ones `user` reviews, open ones oldest first, or closed ones newest
   * first: a reviewer's, the catalogue's; anyone's, those on songs they can
   * edit (issue #754), on one song when `songVersionId` is given. A page at
   * a time (SUGGESTIONS_PAGE), the next one asked for `after` the last
   * suggestion of the page before.
   */
  async list(user: AuthenticatedUser, state: "open" | "closed", { songVersionId, after }: { songVersionId?: string; after?: string } = {}) {
    const where = await this.reviewedBy(user);
    const last = after ? await this.prisma.client.changeProposal.findFirst({ where: { AND: [where, { id: after }] }, select: { id: true, createdAt: true } }) : null;
    if (after && !last) throw new BadRequestException(["after must be a suggestion of this list"]);
    const next = state === "open" ? "gt" : "lt";
    const rows = await this.prisma.client.changeProposal.findMany({
      where: {
        AND: [
          where,
          { state: state === "open" ? { in: [...OPEN] } : { notIn: [...OPEN] } },
          ...(songVersionId ? [{ songVersionId }] : []),
          // By date rather than by row: the last one may have been answered since.
          ...(last ? [{ OR: [{ createdAt: { [next]: last.createdAt } }, { createdAt: last.createdAt, id: { [next]: last.id } }] }] : []),
        ],
      },
      orderBy: state === "open" ? [{ createdAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
      take: SUGGESTIONS_PAGE,
      select: SELECT,
    });
    return rows.map(summary);
  }

  /** The user's own, newest first; on one song when `songVersionId` is given. */
  async mine(user: AuthenticatedUser, songVersionId?: string) {
    const rows = await this.prisma.client.changeProposal.findMany({
      where: { proposerId: user.id, ...(songVersionId && { songVersionId }) },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: SELECT,
    });
    return rows.map(summary);
  }

  /**
   * One suggestion, for who made it or a reviewer: the song as it was and
   * as it would leave it, and - while it's open - the parts changed since
   * in the same place (`conflicts`), which stop it being accepted.
   */
  async findOne(user: AuthenticatedUser, id: string) {
    const row = await this.find(user, id);
    const change = readChange(row.proposedChange);
    const open = (OPEN as readonly string[]).includes(row.state);
    const current = open ? await this.current(row.songVersion.id) : null;
    return {
      ...summary(row),
      base: change.base,
      proposed: change.proposed,
      conflicts: current ? mergeSnapshots(change.base, change.proposed, current).conflicts : [],
    };
  }

  async accept(user: AuthenticatedUser, id: string, notes?: string) {
    const row = await this.reviewable(user, id);
    const change = readChange(row.proposedChange);
    const current = await this.current(row.songVersion.id);
    const { merged, conflicts } = mergeSnapshots(change.base, change.proposed, current);
    if (conflicts.length > 0) {
      throw new ConflictException({ message: "The song was changed in the same place since this was suggested", conflicts });
    }
    // Answered and saved together (issue #789): of two answers at once, the second changes nothing.
    await this.songs.saveSnapshot(user, row.songVersion.id, merged, row.proposer.id, current, (tx) => this.answer(tx, id, review(user, "ACCEPTED", notes)));
    return this.answered(user, id);
  }

  async decline(user: AuthenticatedUser, id: string, notes?: string) {
    if (!notes?.trim()) throw new BadRequestException("Say why it's declined");
    await this.reviewable(user, id);
    await this.answer(this.prisma.client, id, review(user, "REJECTED", notes));
    return this.answered(user, id);
  }

  async withdraw(user: AuthenticatedUser, id: string) {
    const row = await this.find(user, id);
    if (row.proposer.id !== user.id) throw new ForbiddenException("Only who suggested it can withdraw it");
    if (!(OPEN as readonly string[]).includes(row.state)) throw new ConflictException(NOT_OPEN);
    await this.answer(this.prisma.client, id, { state: "WITHDRAWN" });
    return summary(await this.prisma.client.changeProposal.findUniqueOrThrow({ where: { id }, select: SELECT }));
  }

  /** Closes a suggestion that's still open: the first answer counts (issue #789). */
  private async answer(db: Prisma.TransactionClient, id: string, data: Prisma.ChangeProposalUncheckedUpdateManyInput): Promise<void> {
    const { count } = await db.changeProposal.updateMany({ where: { id, state: { in: [...OPEN] } }, data });
    if (count === 0) throw new ConflictException(NOT_OPEN);
  }

  /** Who suggested it told how it was answered (issue #149). */
  private async answered(user: AuthenticatedUser, id: string) {
    const updated = await this.prisma.client.changeProposal.findUniqueOrThrow({ where: { id }, select: SELECT });
    await this.notifications.notify(
      [
        {
          userId: updated.proposer.id,
          kind: updated.state === "ACCEPTED" ? "SUGGESTION_ACCEPTED" : "SUGGESTION_DECLINED",
          data: { by: updated.reviewer?.displayName ?? "", song: updated.songVersion.title, ...(updated.reviewNotes ? { note: updated.reviewNotes } : {}) },
          url: `/library/${updated.songVersion.id}`,
        },
      ],
      user.id,
    );
    return summary(updated);
  }

  private async current(songVersionId: string): Promise<SongSnapshot> {
    const now = await this.history.before(this.prisma.client, songVersionId);
    if (!now) throw new NotFoundException("Song version not found");
    return now.snapshot;
  }

  private async find(user: AuthenticatedUser, id: string) {
    const row = await this.prisma.client.changeProposal.findUnique({ where: { id }, select: SELECT });
    if (!row || (row.proposer.id !== user.id && !(await this.canReview(user, row.songVersion)))) throw new NotFoundException("Suggestion not found");
    return row;
  }

  /** A catalogue song's suggestions are its reviewers'; any other song's, who can edit it (issue #754). */
  private async canReview(user: AuthenticatedUser, song: Row["songVersion"]): Promise<boolean> {
    return song.ownerScope === "GLOBAL" ? isReviewer(user) : this.access.canEditContent(user, song);
  }

  /** canReview as a database filter, for lists (issue #789). */
  private async reviewedBy(user: AuthenticatedUser): Promise<Prisma.ChangeProposalWhereInput> {
    const editable = await this.access.contentEditableBy(user.id);
    return { songVersion: isReviewer(user) ? { OR: [{ ownerScope: "GLOBAL" }, editable] } : editable };
  }

  /** An open suggestion `user` may review: not their own, unless they're a global admin. */
  private async reviewable(user: AuthenticatedUser, id: string) {
    const row = await this.find(user, id);
    if (!(await this.canReview(user, row.songVersion))) throw new ForbiddenException(row.songVersion.ownerScope === "GLOBAL" ? "Reviewer role required" : "Only who can edit the song reviews its suggestions");
    if (row.proposer.id === user.id && !user.isGlobalAdmin) throw new ForbiddenException("Someone else has to review your own suggestion");
    if (!(OPEN as readonly string[]).includes(row.state)) throw new ConflictException(NOT_OPEN);
    return row;
  }
}
