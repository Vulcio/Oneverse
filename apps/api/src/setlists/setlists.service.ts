import { createHash } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@oneverse/db";
import { hasFeature } from "../features/features.js";
import { type AddSetMediaFromMediaRequest, type MediaCollectionChanges, artistsAndWriters, deckQuizIds, deckTemplateLook, quizAsks, readQuizDocument, setItemQuizDocument, type SetItemQuiz, type SavedDisplaySettings, type SetItemDeck, type SetItemPassage, type SetItemTemplate, type SetlistItemScreenTemplate, type SetMediaUpload, chartEdgeChords, PAST_SET_DAYS, addDays, localDate, readAutoNext, readItemPassage, readItemRequest, readItemScreenTemplate, readItemText, readItemTimer, readSetMedia, screenBuiltInTemplate, isPastDate, readArrangementDocument, readDeckDocument, readSongDocument, segmentsAfterReorder, SET_SEGMENTS_MAX, deckFromText, DECK_LIMITS, renderChart, transposeKey, type SetTransitionValue, type SongSung, type SongNotes, type RecentPlays } from "@oneverse/core";
import type { UploadedDiskFile } from "../common/uploads.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { EventFilesService } from "../team-events/event-files.service.js";
import { signedUpFor, signupKey } from "../team-events/signups.js";
import { songbookReferencesOf } from "../songbooks/songbook-references.js";
import type {
  AddSetlistItemDto,
  AddSetSegmentDto,
  UpdateSetSegmentDto,
  AnswerSongRequestDto,
  CreateSetlistDto,
  UpdateSetlistDto,
  UpdateSetlistItemDto,
} from "./dto/setlist.dto.js";
import { NotesService } from "../notes/notes.service.js";
import { songImageUrl } from "../artwork/song-image-url.js";
import { SungService } from "../plays/sung.service.js";
import { SetlistAccessService, sharedWithUser, SONG_SELECT, type EditablePart, type SetRow, type SongRow } from "./setlist-access.service.js";
import { SongOwnershipService } from "./song-ownership.service.js";
import { ArrangementsService } from "../arrangements/arrangements.service.js";
import { setOrder } from "../common/utils/set-order.js";
import { songSearchWhere } from "../song-versions/song-search.js";
import { BiblesService, type PassageUse } from "../scriptures/bibles.service.js";
import { DeckCalendarsService } from "../decks/deck-calendars.service.js";
import { DecksService } from "../decks/decks.service.js";
import { QuizRunsService } from "../quizzes/quiz-runs.service.js";
import { QuizzesService } from "../quizzes/quizzes.service.js";
import { templateLayout } from "../screens/screen-templates.js";
import { announceSetChanged } from "./set-announce.js";
import { closeGaps } from "./unplanned-items.js";
import { SetMediaService, setMediaOwner } from "./set-media.service.js";
import { SongRequests } from "./song-requests.js";
import { SongRequestLibraryService } from "./song-request-library.service.js";
import { DECK_BRAND_SELECT, presentDeckBrand } from "../decks/deck-brand.js";
import { DECK_FILE_SELECT, DECK_SHOWN_KINDS, presentDeckFiles } from "../decks/deck-files.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** An item with its song: a song item (issue #305). */
function hasSong<T extends { songVersion: SongRow | null }>(item: T): item is T & { songVersion: SongRow } {
  return item.songVersion !== null;
}

/** A song item's song id (issue #305: other kinds have none). */
const songIdsOf = (items: { songVersionId: string | null }[]) => [...new Set(items.flatMap((item) => (item.songVersionId ? [item.songVersionId] : [])))];
const CANDIDATE_LIMIT = 20;

export interface SongRef {
  id: string;
  title: string;
  /** Tells this version apart from the song's others, e.g. "Acoustic". */
  versionName: string | null;
  workId: string;
  /** The song's own key as written on it, if any. */
  key: string | null;
  ownerScope: "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";
  teamName: string | null;
  /** Its artists' names, in order. */
  artists: string[];
  /** From the song's chart (issue #199: what a set's songs show on their right). */
  tempo: number | null;
  timeSignature: { numerator: number; denominator: number } | null;
  durationSeconds: number | null;
}

const ITEM_INCLUDE = {
  songVersion: { select: SONG_SELECT },
  sharedBy: { select: { id: true, displayName: true } },
  requestedBy: { select: { id: true, displayName: true } },
  arrangement: { select: { id: true, name: true, documentJson: true, setlistItemId: true } },
  setArrangement: { select: { id: true, name: true } },
  // A deck of slides (issue #646): anyone who can open the set sees it, as it plays.
  deck: { select: { id: true, name: true, document: true, files: { select: DECK_FILE_SELECT, where: { kind: { in: DECK_SHOWN_KINDS } } }, brand: DECK_BRAND_SELECT, setMedia: true } },
  // A quiz on its own (issue #709): the same, drawn as a Quiz slide.
  quiz: { select: { id: true, name: true, document: true } },
} as const;

/**
 * Sets (a.k.a. setlists): an ordered list of song versions for a service or
 * gig, owned by a user or a team, optionally shared with guests by link.
 * Who can see and change what is decided by SetlistAccessService.
 *
 * What can be added to a set is limited to songs its whole audience can
 * open - for a team set, approved global songs, that team's own songs and
 * those shared with it; for a personal set, anything its owner can see.
 * Someone adding one of their own personal songs to a team's set shares it
 * with the team or moves it to the team as it's added (issue #331). Moving a personal set to
 * a team keeps its owner's other songs in it, shared read-only (see
 * `moveTo()`), until the owner hands them to the team or removes them.
 */
@Injectable()
export class SetlistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sets: SetlistAccessService,
    private readonly arrangements: ArrangementsService,
    private readonly policy: AccessPolicyService,
    private readonly notes: NotesService,
    private readonly bibles: BiblesService,
    private readonly ownership: SongOwnershipService,
    private readonly songRequests: SongRequests,
    private readonly requestLibrary: SongRequestLibraryService,
    private readonly decks: DecksService,
    private readonly media: SetMediaService,
    private readonly eventFiles: EventFilesService,
    private readonly quizzes: QuizzesService,
    private readonly quizRunsService: QuizRunsService,
    private readonly calendars: DeckCalendarsService,
    private readonly sung: SungService,
  ) {}

  async list(user: AuthenticatedUser) {
    const memberships = await this.prisma.client.teamMembership.findMany({
      where: { userId: user.id },
      select: { teamId: true, role: true },
    });
    const memberTeamIds = memberships.map((m) => m.teamId);
    const organizationsRun = await this.sets.organizationsWhoseSetsTheyManage(user);
    const rows = await this.prisma.client.setlist.findMany({
      where: {
        OR: [
          { ownerUserId: user.id },
          { ownerTeamId: { in: memberTeamIds } },
          // An organisation's set (issue #1037): in the lists of the teams that change it, and of who manages its sets.
          { editorTeams: { some: { teamId: { in: memberTeamIds } } } },
          { ownerOrganizationId: { in: organizationsRun } },
          // An organisation's date: one set for all its groups (issue #578).
          { eventDates: { some: { event: { teamId: { in: memberTeamIds } } } } },
          // One of its segments is given to a team of theirs (issue #887).
          { segments: { some: { teamId: { in: memberTeamIds } } } },
          { guests: { some: { userId: user.id } } },
          // Shared with them, a team or an organisation of theirs (issue #921).
          { shares: { some: sharedWithUser(user.id) } },
        ],
      },
      include: {
        ownerTeam: { select: { name: true } },
        ownerOrganization: { select: { name: true } },
        eventDates: { select: { id: true, eventId: true, date: true, event: { select: { teamId: true, timeZone: true } } } },
        ownerUser: { select: { displayName: true } },
        guests: { where: { userId: user.id }, select: { id: true } },
        shares: { where: { userId: user.id }, select: { id: true } },
        _count: { select: { items: true } },
      },
    });
    const memberTeams = new Set(memberTeamIds);
    // An event's set (issue #235): whether the viewer signed up for its date, and whether it's over -
    // the date of one of their teams, when the set is several teams'.
    const dateOf = (set: (typeof rows)[number]) => set.eventDates.find((date) => memberTeams.has(date.event.teamId)) ?? set.eventDates[0];
    const eventDates = rows.flatMap((set) => set.eventDates);
    // On its line-up, or joined it (signedUpFor).
    const people = await signedUpFor(this.prisma.client, eventDates.map((date) => ({ eventId: date.eventId, date: date.date.toISOString().slice(0, 10) })));
    // Let in by a set's share link, or by name (issue #921; not a whole team's share): theirs to follow too, unless they're its guest and declined their place.
    const declined = new Set((await this.prisma.client.teamEventAssignment.findMany({ where: { userId: user.id, status: "DECLINED", OR: eventDates.map((date) => ({ eventId: date.eventId, date: date.date })) }, select: { eventId: true, date: true } })).map((row) => signupKey(row.eventId, row.date.toISOString().slice(0, 10))));
    const now = new Date();
    // Who edits it (issues #520, #578): its owner, its team's admins, and the people of the date's editing teams.
    const access = await this.sets.accessAll(user, rows);
    // Its songs alone, for the sidebar's count: not its texts, passages, requests or decks.
    const songCounts = new Map(
      (
        await this.prisma.client.setlistItem.groupBy({ by: ["setlistId"], where: { setlistId: { in: rows.map((set) => set.id) }, kind: "SONG" }, _count: { _all: true } })
      ).map((group) => [group.setlistId, group._count._all]),
    );

    return sortForDisplay(rows).map((set) => {
      const date = dateOf(set);
      const isGuest = set.ownerUserId !== user.id && !(set.ownerTeamId && memberTeams.has(set.ownerTeamId)) && !set.ownerOrganizationId && !set.eventDates.some((d) => memberTeams.has(d.event.teamId)) && access.get(set.id)?.isGuest !== false;
      return {
        ...summarize(set),
        itemCount: set._count.items,
        songCount: songCounts.get(set.id) ?? 0,
        canEdit: access.get(set.id)?.canEdit ?? false,
        // What its menu in a list offers (issue #942), as findOne says it.
        canManage: access.get(set.id)?.canManage ?? false,
        isGuest,
        canLeave: isGuest && set.guests.length + set.shares.length > 0,
        ...(date && {
          signedUp: set.eventDates.some((d) => {
            const key = signupKey(d.eventId, d.date.toISOString().slice(0, 10));
            return !!people.get(key)?.includes(user.id) || (isGuest && set.guests.length + set.shares.length > 0 && !declined.has(key));
          }),
        }),
        // Over (issue #642): an event's date in its team's time zone, a set made by hand on its own date (UTC);
        // archived PAST_SET_DAYS after it.
        ...pastness(date ? date.date.toISOString().slice(0, 10) : set.eventDate ? set.eventDate.toISOString().slice(0, 10) : null, now, date?.event.timeZone ?? "UTC"),
      };
    });
  }

  /**
   * The sets a song could go in (issue #330, a song's Add to set): those the
   * user can change whose date isn't over, soonest first, then undated ones -
   * each saying whether the song is in it already and whether it may go in it
   * (a team set takes the team's songs, approved global ones, songs shared
   * with the team, and the user's own, shared with it as they're added, #331).
   */
  async forSong(user: AuthenticatedUser, songVersionId: string) {
    const visible = await this.prisma.client.songVersion.count({ where: { AND: [{ id: songVersionId }, await this.policy.songsVisibleTo(user)] } });
    if (visible === 0) throw new NotFoundException("Song not found");
    const today = formatDate(new Date(startOfTodayUtc()));
    const sets = (await this.list(user)).filter((set) => set.canEdit && !set.past && (set.eventDate === null || set.eventDate >= today));
    const owners = new Map(
      (await this.prisma.client.setlist.findMany({ where: { id: { in: sets.map((set) => set.id) } }, select: { id: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } })).map((set) => [set.id, set]),
    );
    const rights = await this.sets.accessAll(user, [...owners.values()]);
    const holding = new Set(
      (await this.prisma.client.setlistItem.findMany({ where: { setlistId: { in: sets.map((set) => set.id) }, songVersionId }, select: { setlistId: true } })).map((item) => item.setlistId),
    );
    // A team set: how often the song was played in the team's sets lately (issue #335).
    const { workId } = await this.prisma.client.songVersion.findUniqueOrThrow({ where: { id: songVersionId }, select: { workId: true } });
    // And over its whole record, an organisation's set too (issue #1077): once for each team or organisation.
    const sung = new Map<string, SongSung | undefined>();
    for (const set of owners.values()) {
      const key = set.ownerOrganizationId ?? set.ownerTeamId;
      if (key && !sung.has(key)) sung.set(key, (await this.sung.countsFor(this.sung.ownerOf(set), [workId]))?.(workId));
    }
    const sungIn = (setId: string) => sung.get(owners.get(setId)?.ownerOrganizationId ?? owners.get(setId)?.ownerTeamId ?? "");
    const plays = new Map<string, RecentPlays>();
    for (const teamId of new Set(sets.flatMap((set) => (set.teamId ? [set.teamId] : [])))) plays.set(teamId, (await this.recentPlays(teamId, [workId]))(workId));
    return Promise.all(
      sets.map(async (set) => ({
        ...set,
        ...(set.teamId && { recentPlays: plays.get(set.teamId) ?? null }),
        ...(sungIn(set.id) && { sung: sungIn(set.id) }),
        hasSong: holding.has(set.id),
        canAddSong: (await this.prisma.client.songVersion.count({ where: { AND: [{ id: songVersionId }, await this.sets.pickableWhere(user, { set: owners.get(set.id)!, segments: null, byShare: rights.get(set.id)?.byShare })] } })) > 0,
      })),
    );
  }

  /**
   * How often songs were played in a team's sets lately (issue #335), by
   * their work (any version counts): the team's sets dated in its last
   * `repeatWeeks` weeks, before today, but `exceptSetId`.
   */
  private async recentPlays(teamId: string, workIds: string[], exceptSetId?: string): Promise<(workId: string) => RecentPlays> {
    const team = await this.prisma.client.team.findUniqueOrThrow({ where: { id: teamId }, select: { repeatWeeks: true, repeatLimit: true } });
    const today = startOfTodayUtc();
    const rows = workIds.length
      ? await this.prisma.client.setlistItem.findMany({
          where: {
            songVersion: { workId: { in: workIds } },
            setlist: { OR: [{ ownerTeamId: teamId }, { editorTeams: { some: { teamId } } }], eventDate: { gte: new Date(today - team.repeatWeeks * 7 * DAY_MS), lt: new Date(today) }, ...(exceptSetId && { id: { not: exceptSetId } }) },
          },
          select: { setlistId: true, setlist: { select: { eventDate: true } }, songVersion: { select: { workId: true } } },
        })
      : [];
    const byWork = new Map<string, { sets: Set<string>; last: Date | null }>();
    for (const row of rows) {
      const work = byWork.get(row.songVersion!.workId) ?? { sets: new Set<string>(), last: null };
      work.sets.add(row.setlistId);
      if (row.setlist.eventDate && (!work.last || row.setlist.eventDate > work.last)) work.last = row.setlist.eventDate;
      byWork.set(row.songVersion!.workId, work);
    }
    return (workId) => {
      const work = byWork.get(workId);
      return { count: work?.sets.size ?? 0, last: work?.last ? formatDate(work.last) : null, weeks: team.repeatWeeks, limit: team.repeatLimit };
    };
  }

  async create(user: AuthenticatedUser, dto: CreateSetlistDto) {
    const eventDate = dto.eventDate ? parseDate(dto.eventDate) : null;
    if (eventDate && eventDate.getTime() < startOfTodayUtc() - DAY_MS) {
      throw new BadRequestException("A new set's date can't be in the past");
    }
    if (dto.teamId && dto.organizationId) throw new BadRequestException(["A set belongs to a team or to an organisation, not both"]);
    if (dto.editorTeamIds && !dto.organizationId) throw new BadRequestException(["editorTeamIds is only for an organisation's set"]);
    if (dto.teamId) await this.sets.assertTeamAdmin(user, dto.teamId);
    if (dto.organizationId) await this.sets.assertManagesOrganizationSets(user, dto.organizationId);
    const editorTeamIds = dto.organizationId ? await this.sets.organizationTeams(dto.organizationId, dto.editorTeamIds ?? []) : [];
    const set = await this.prisma.client.setlist.create({
      data: {
        name: dto.name || null,
        eventDate,
        ownerUserId: dto.teamId || dto.organizationId ? null : user.id,
        ownerTeamId: dto.teamId ?? null,
        ownerOrganizationId: dto.organizationId ?? null,
        ...(editorTeamIds.length && { editorTeams: { create: editorTeamIds.map((teamId) => ({ teamId })) } }),
      },
      include: { ownerTeam: { select: { name: true } }, ownerOrganization: { select: { name: true } },
        eventDates: { select: { id: true }, take: 1 }, ownerUser: { select: { displayName: true } } },
    });
    return { ...summarize(set), itemCount: 0, canEdit: true, canManage: true, isGuest: false };
  }

  async findOne(user: AuthenticatedUser, setlistId: string) {
    const { access } = await this.sets.findViewable(user, setlistId);
    const set = await this.prisma.client.setlist.findUniqueOrThrow({
      where: { id: setlistId },
      include: {
        ownerTeam: { select: { name: true } },
        ownerOrganization: { select: { name: true } },
        eventDates: { select: { id: true }, take: 1 },
        ownerUser: { select: { displayName: true } },
        items: { orderBy: { position: "asc" }, include: ITEM_INCLUDE },
        segments: { orderBy: { position: "asc" }, select: { id: true, name: true, repeats: true, team: { select: { id: true, name: true } } } },
      },
    });

    const songItems = set.items.filter(hasSong);
    const [readable, inViewersLibrary] = await Promise.all([this.sets.readableItems(set, songItems), this.sets.visibilityFor(user)]);

    // Other versions of each song, for the version picker (editors only).
    const siblingsByWork = new Map<string, SongRef[]>();
    // A hidden team (issue #664) isn't named to who doesn't see it.
    const hiddenTeams = await this.policy.hiddenAmong(user, set.segments.flatMap((segment) => segment.team?.id ?? []));
    // Who edits a segment of it (issue #887) picks its songs' versions and arrangements too.
    const edits = access.canEdit || !!access.segments?.length;
    if (edits) {
      const workIds = [...new Set(songItems.map((item) => item.songVersion.workId))];
      const siblings = await this.prisma.client.songVersion.findMany({
        where: { AND: [{ workId: { in: workIds } }, await this.sets.addableWhere(set)] },
        select: SONG_SELECT,
        orderBy: { createdAt: "asc" },
      });
      for (const song of siblings.filter(inViewersLibrary)) {
        siblingsByWork.set(song.workId, [...(siblingsByWork.get(song.workId) ?? []), toSongRef(song)]);
      }
    }

    // The arrangements each song could play in this set (editors only).
    const choices = edits
      ? await this.arrangements.choicesForSet(set, songIdsOf(set.items))
      : new Map<string, { id: string; name: string; isTeamDefault: boolean }[]>();


    // Pending requests for the team to take over songs shared into this set.
    const pending = set.ownerTeamId
      ? await this.prisma.client.songOwnershipRequest.findMany({
          where: { teamId: set.ownerTeamId, status: "PENDING", songVersionId: { in: songIdsOf(set.items) } },
          select: { id: true, songVersionId: true },
        })
      : [];
    const pendingBySong = new Map(pending.map((request) => [request.songVersionId, request.id]));

    // A team set: how often each song was played in the team's other sets lately (issue #335).
    // An organisation's (issue #1037): in the first team's that changes it.
    const editorTeams = set.ownerOrganizationId ? await this.prisma.client.setEditorTeam.findMany({ where: { setlistId: set.id }, orderBy: { createdAt: "asc" }, select: { team: { select: { id: true, name: true } } } }) : [];
    const playsTeam = set.ownerTeamId ?? editorTeams[0]?.team.id;
    const playsOf = playsTeam ? await this.recentPlays(playsTeam, [...new Set(songItems.map((item) => item.songVersion.workId))], set.id) : null;
    // How often its team or organisation had sung each by its date (issue #1077).
    const sungBefore = await this.sung.countsFor(this.sung.ownerOf(set), songItems.map((item) => item.songVersion.workId), set.eventDate && formatDate(set.eventDate));

    // Where each song is in the viewer's numbered songbooks: "JEM 855 · JEM3" (issue #55).
    const referencesBySong = await this.songbookReferences(user, songIdsOf(set.items));
    // Passages (issue #301), by their Bible and reference: their verses are the song view's.
    const passages = new Map<string, SetItemPassage | null>();
    for (const item of set.items) if (item.kind === "PASSAGE") passages.set(item.id, await this.itemPassage(item, "list"));

    // A date's set one only views (issue #578): one may ask to edit it.
    const canAskToEdit = !access.canEdit && !access.isGuest && (await this.sets.datesOf(set.id)).length > 0;
    const myEditRequest = await this.prisma.client.setEditRequest.findUnique({ where: { setlistId_userId: { setlistId: set.id, userId: user.id } }, select: { id: true, status: true } });

    return {
      ...summarize(set),
      itemCount: set.items.length,
      canEdit: access.canEdit,
      // False for those who edit it through its date (issues #520, #578): they edit it, but don't delete it or give it away.
      canManage: access.canManage,
      isGuest: access.isGuest,
      // Who else opens it is theirs to say, not theirs who edit it through a share (issue #921).
      canShare: access.canEdit && !access.byShare,
      canLeave: access.isGuest && (await this.sets.ownInvitations(user.id, set.id)),
      canAskToEdit,
      myEditRequest,
      // An organisation's set (issue #1037): the teams that change it.
      ...(set.ownerOrganizationId && { editorTeams: editorTeams.map((row) => row.team) }),
      // Who may give it to an organisation, or choose its teams: the organisations whose sets they manage, with their teams.
      ...(access.canManage && { organizations: await this.organizationChoices(user, set.ownerOrganizationId) }),
      // Songs it may still ask for (issue #621): its organisation's limit (null none) and how many were asked.
      songRequests: edits ? { limit: await this.songRequests.limitOf(set), count: set.songRequestCount } : null,
      // Its segments (issue #887), the empty ones too.
      segments: set.segments.map((segment) => ({ ...segment, team: segment.team && !hiddenTeams.has(segment.team.id) ? segment.team : null, canEdit: access.canEdit || !!access.segments?.includes(segment.id) })),
      items: set.items.map((item) => {
        if (!hasSong(item)) return { ...otherItem(item, passages.get(item.id) ?? null), request: itemRequest(item), deck: item.deck ? deckRef(item.deck) : null, ...(item.deck && { autoplay: item.autoplay }), quiz: item.quiz ? { id: item.quiz.id, name: item.quiz.name, questions: readQuizDocument(item.quiz.document).questions.filter(quizAsks).length } : null };
        const song = item.songVersion;
        const shown = readable.has(item.id) || inViewersLibrary(song);
        const sharedPersonalSong = !!set.ownerTeamId && song.ownerScope === "USER" && !!song.ownerUserId;
        const requestId = pendingBySong.get(song.id) ?? null;
        return {
          id: item.id,
          kind: item.kind,
          text: null,
          passage: null,
          position: item.position,
          segmentId: item.segmentId,
          transposeSteps: item.transposeSteps,
          // Its own tempo in this set (issue #382); null: the song's.
          tempoOverride: item.tempoOverride,
          notes: item.notes,
          // What happens after it (issue #199).
          transition: item.transition,
          transitionNote: item.transitionNote,
          transitionChords: item.transitionChords,
          timer: readItemTimer(item.timer),
          // What starts the next one by itself (issue #895).
          autoNext: readAutoNext(item.autoNext),
          ...(item.unplanned && { unplanned: true }),
          ...(playsOf && shown && { recentPlays: playsOf(song.workId) }),
          ...(sungBefore && shown && { sung: sungBefore(song.workId) }),
          // Its first and last chords as played, where transitions start and lead (issue #217).
          edgeChords: shown ? edgeChords(item) : null,
          // Null when this viewer can't read the song (shown as a placeholder).
          song: shown ? toSongRef(song) : null,
          // Whether it's also in the viewer's own library, i.e. openable outside the set.
          inLibrary: inViewersLibrary(song),
          sharedBy: shown && item.sharedBy ? { id: item.sharedBy.id, displayName: item.sharedBy.displayName } : null,
          ownershipRequest: requestId ? { id: requestId, canDecide: song.ownerUserId === user.id } : null,
          // A team admin can ask for (or, owning it, hand over) a personal song shared into a team set.
          canRequestOwnership: access.canEdit && !access.byShare && shown && sharedPersonalSong && !requestId,
          songbookReferences: shown ? (referencesBySong.get(song.id) ?? []) : [],
          versions: siblingsByWork.get(song.workId) ?? [],
          // The arrangement it's played in (null: as written), and the others it could be.
          arrangement: shown && item.arrangement ? arrangementRef(item.arrangement) : null,
          // Plus its own arrangement for this set, if it has one.
          arrangements: edits
            ? [
                ...(choices.get(song.id) ?? []).map((choice) => ({ ...choice, setOnly: false })),
                ...(item.setArrangement ? [{ ...item.setArrangement, isTeamDefault: false, setOnly: true }] : []),
              ]
            : [],
        };
      }),
    };
  }

  async update(user: AuthenticatedUser, setlistId: string, dto: UpdateSetlistDto) {
    const set = await this.sets.findEditable(user, setlistId);
    // A date's set takes its date from that date (issue #576): it moves with "Move this date".
    if (dto.eventDate !== undefined && (await this.prisma.client.teamEventDate.count({ where: { setlistId } })) > 0) {
      const current = (await this.prisma.client.setlist.findUnique({ where: { id: setlistId }, select: { eventDate: true } }))?.eventDate?.toISOString().slice(0, 10) ?? null;
      if ((dto.eventDate || null) !== current) throw new BadRequestException(["eventDate follows the event's date: move the date on the calendar instead"]);
    }
    if (dto.teamId !== undefined && dto.organizationId !== undefined) throw new BadRequestException(["A set belongs to a team or to an organisation, not both"]);
    if (dto.organizationId !== undefined && dto.organizationId !== set.ownerOrganizationId) {
      await this.sets.findManageable(user, setlistId);
      await this.sets.assertManagesOrganizationSets(user, dto.organizationId);
      // Its team goes on changing it, unless it's told which do.
      const editors = await this.sets.organizationTeams(dto.organizationId, dto.editorTeamIds ?? (set.ownerTeamId ? [set.ownerTeamId] : []));
      await this.moveTo(user, set, { organizationId: dto.organizationId, editorTeamIds: editors });
    } else if (dto.teamId !== undefined && (dto.teamId !== set.ownerTeamId || set.ownerOrganizationId)) {
      await this.sets.findManageable(user, setlistId);
      await this.moveTo(user, set, { teamId: dto.teamId });
    } else if (dto.editorTeamIds !== undefined) {
      if (!set.ownerOrganizationId) throw new BadRequestException(["editorTeamIds is only for an organisation's set"]);
      await this.sets.assertManagesOrganizationSets(user, set.ownerOrganizationId);
      const editors = await this.sets.organizationTeams(set.ownerOrganizationId, dto.editorTeamIds);
      await this.prisma.client.$transaction([
        this.prisma.client.setEditorTeam.deleteMany({ where: { setlistId, teamId: { notIn: editors } } }),
        this.prisma.client.setEditorTeam.createMany({ data: editors.map((teamId) => ({ setlistId, teamId })), skipDuplicates: true }),
      ]);
    }
    await this.prisma.client.setlist.update({
      where: { id: setlistId },
      data: {
        ...(dto.name !== undefined && { name: dto.name || null }),
        ...(dto.eventDate !== undefined && { eventDate: dto.eventDate === null ? null : parseDate(dto.eventDate) }),
      },
    });
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /**
   * Hands a set to a team (`teamId`), to the acting user as a personal set
   * (`teamId: null`), or to an organisation, with the teams that change it
   * (issue #1037). Songs the new owner couldn't add themselves stay in it,
   * marked as shared by whoever could see them - the previous owner, when
   * a personal set moves to a team - so its audience can still read them.
   * Marks no longer needed (the song is now addable anyway) are cleared.
   */
  private async moveTo(user: AuthenticatedUser, set: SetRow, to: { teamId: string | null } | { organizationId: string; editorTeamIds: string[] }): Promise<void> {
    const teamId = "teamId" in to ? to.teamId : null;
    const organizationId = "organizationId" in to ? to.organizationId : null;
    if (teamId) await this.sets.assertTeamAdmin(user, teamId);
    const next: SetRow = { id: set.id, ownerUserId: teamId || organizationId ? null : user.id, ownerTeamId: teamId, ownerOrganizationId: organizationId };
    const editorTeamIds = "editorTeamIds" in to ? to.editorTeamIds : [];
    // Its own arrangements (issue #752): a team's, the first that changes an organisation's set.
    const arrangedBy = teamId ?? editorTeamIds[0] ?? null;
    const items = await this.prisma.client.setlistItem.findMany({
      where: { setlistId: set.id },
      select: { id: true, sharedByUserId: true, songVersion: { select: SONG_SELECT } },
    });
    const songItems = items.filter(hasSong);
    const [addable, actorSees] = await Promise.all([this.sets.addableIn(next), this.sets.visibilityFor(user)]);
    const sharer = set.ownerUserId ?? user.id;

    await this.prisma.client.$transaction(async (tx) => {
      await tx.setlist.update({ where: { id: set.id }, data: { ownerUserId: next.ownerUserId, ownerTeamId: next.ownerTeamId, ownerOrganizationId: next.ownerOrganizationId } });
      // What was sung from it is counted where it is now (issue #1077).
      await tx.songPlay.updateMany({ where: { setlistId: set.id }, data: { organizationId: next.ownerOrganizationId } });
      await tx.setEditorTeam.deleteMany({ where: { setlistId: set.id } });
      if (editorTeamIds.length) await tx.setEditorTeam.createMany({ data: editorTeamIds.map((editor) => ({ setlistId: set.id, teamId: editor })) });
      // Its songs' own arrangements for it belong to whoever owns the set.
      await tx.arrangement.updateMany({
        where: { setlistItem: { setlistId: set.id } },
        data: arrangedBy ? { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: arrangedBy } : { ownerScope: "USER", ownerUserId: next.ownerUserId ?? user.id, ownerTeamId: null },
      });
      for (const item of songItems) {
        const sharedByUserId = addable(item.songVersion) ? null : (item.sharedByUserId ?? (actorSees(item.songVersion) ? sharer : null));
        if (sharedByUserId !== item.sharedByUserId) {
          await tx.setlistItem.update({ where: { id: item.id }, data: { sharedByUserId } });
        }
      }
      // Its own photos and videos (issue #906) are whose it is.
      await tx.deck.updateMany({ where: { setMedia: { not: Prisma.DbNull }, setlistItems: { some: { setlistId: set.id } } }, data: setMediaOwner(next) });
      // A presentation its owner shared with who changed the set (issue #898): not with who changes it now, unless they moved it.
      await tx.setlistItem.updateMany({ where: { setlistId: set.id, kind: "DECK", sharedByUserId: { not: user.id } }, data: { sharedByUserId: null } });
      // Being a guest of a set that's now your own (or your team's) is moot.
      await tx.setlistGuest.deleteMany({
        where: {
          setlistId: set.id,
          ...(teamId ? { user: { teamMemberships: { some: { teamId } } } } : organizationId ? { user: { organizationMemberships: { some: { organizationId } } } } : { userId: user.id }),
        },
      });
      await tx.setlistShare.deleteMany({ where: { setlistId: set.id, ...(teamId ? { teamId } : organizationId ? { organizationId } : { userId: user.id }) } });
    });
  }

  async remove(user: AuthenticatedUser, setlistId: string): Promise<void> {
    await this.sets.findManageable(user, setlistId);
    const decks = await this.prisma.client.setlistItem.findMany({ where: { setlistId, deckId: { not: null } }, select: { deckId: true } });
    await this.prisma.client.setlist.delete({ where: { id: setlistId } });
    await this.media.drop(decks.map((item) => item.deckId!));
    await announceSetChanged(setlistId);
  }

  /**
   * Songs that can be added to this set, optionally searched as the library
   * is (songSearchWhere(), issue #328). The web app's Add songs uses the
   * library's own search with `addableTo` instead, numbers and lyrics too.
   */
  async candidates(user: AuthenticatedUser, setlistId: string, query: string | undefined) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const search = query?.trim();
    const addable = await this.sets.pickableWhere(user, part);
    const songs = await this.prisma.client.songVersion.findMany({
      where: {
        AND: [addable, ...(search ? [await songSearchWhere(this.prisma, search, addable)] : [])],
      },
      select: SONG_SELECT,
      orderBy: search ? { title: "asc" } : { updatedAt: "desc" },
      take: CANDIDATE_LIMIT,
    });
    return songs.map(toSongRef);
  }

  addItem(user: AuthenticatedUser, setlistId: string, dto: AddSetlistItemDto) {
    return this.putItem(user, setlistId, dto);
  }

  /** Adds an item; a song answering the request `answers` (issue #621) takes its place, once. */
  private async putItem(user: AuthenticatedUser, setlistId: string, dto: AddSetlistItemDto, answers?: string) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const { set } = part;
    // A segment's team's own song (issue #887): read in the set as shared by who adds it.
    let sharedByUserId: string | null = null;
    if (dto.songVersionId && this.sets.sharesInto(part)) sharedByUserId = await this.addedThroughShare(user, part, dto.songVersionId);
    else if (dto.songVersionId && !(await this.isAddable(set, dto.songVersionId))) {
      if (part.segments) {
        if (!(await this.prisma.client.songVersion.count({ where: { AND: [{ id: dto.songVersionId }, await this.sets.segmentSongsWhere(user, part)] } }))) throw this.notAddable(set);
        sharedByUserId = user.id;
      } else await this.giveToTeam(user, set, dto.songVersionId, dto.teamAccess);
    } else if (dto.teamAccess && !dto.deckId) throw new BadRequestException("teamAccess is only for one of your personal songs or presentations in a team's set");
    const passage = dto.passage ? await this.bibles.keptReference(dto.passage) : null;
    if (dto.deckId && (await this.giveDeckToSet(user, set, dto.deckId, dto.teamAccess))) sharedByUserId = user.id;
    if (dto.quizId) await this.assertQuizAddable(user, dto.quizId);
    const requestLimit = dto.request ? await this.songRequests.limitOf(set) : null;
    if (dto.screenTemplate) {
      if (!passage) throw new BadRequestException("Only a passage item has a screen template");
      await this.assertTemplate(user, dto.screenTemplate);
    }
    // Who changes only their team's segments, saying nothing: the first of them.
    const into = dto.segmentId ?? (part.segments && !dto.afterItemId && !answers ? (await this.prisma.client.setSegment.findFirst({ where: { id: { in: [...part.segments] } }, orderBy: { position: "asc" }, select: { id: true } }))?.id : undefined);
    let asked: { id: string; joined: boolean } | null = null;
    await this.prisma.client.$transaction(async (tx) => {
      let position = await tx.setlistItem.count({ where: { setlistId } });
      // In the last segment (issue #887), like anything at the end.
      let segmentId = (await tx.setSegment.findFirst({ where: { setlistId }, orderBy: { position: "desc" }, select: { id: true } }))?.id ?? null;
      // Right after a song of the set (issue #199, "Play next" in Live): the ones after it move down one.
      if (dto.afterItemId) {
        const after = await tx.setlistItem.findFirst({ where: { id: dto.afterItemId, setlistId }, select: { position: true, segmentId: true } });
        if (!after) throw new NotFoundException("That item isn't in this set any more.");
        ({ segmentId } = after);
        position = after.position + 1;
        await tx.setlistItem.updateMany({ where: { setlistId, position: { gte: position } }, data: { position: { increment: 1 } } });
      }
      // At the end of the segment chosen: before the next ones' items.
      if (into) {
        const segment = await tx.setSegment.findFirst({ where: { id: into, setlistId }, select: { id: true, position: true } });
        if (!segment) throw new NotFoundException("That segment isn't in this set any more.");
        segmentId = segment.id;
        position -= await tx.setlistItem.count({ where: { setlistId, segment: { position: { gt: segment.position } } } });
        await tx.setlistItem.updateMany({ where: { setlistId, position: { gte: position } }, data: { position: { increment: 1 } } });
      }
      if (answers) ({ position, segmentId } = await this.takeRequest(tx, setlistId, answers));
      this.sets.assertIn(part, segmentId);
      const place = { setlistId, position, segmentId };
      // A Bible passage (issue #301): its Bible and reference, as that Bible names the book.
      if (passage) {
        await tx.setlistItem.create({ data: { ...place, kind: "PASSAGE", passage, unplanned: !!dto.unplanned, ...(dto.screenTemplate && { screenTemplate: dto.screenTemplate }) } });
        return;
      }
      // A deck of slides (issue #646): shown as it is when the set plays.
      if (dto.deckId) {
        await tx.setlistItem.create({ data: { ...place, kind: "DECK", deckId: dto.deckId, sharedByUserId, unplanned: !!dto.unplanned } });
        return;
      }
      // Photos or a video of the set's own (issue #906): a deck nothing else shows, its files sent next.
      if (dto.media) {
        await tx.setlistItem.create({ data: { ...place, kind: "DECK", deckId: await this.media.create(tx, set, dto.media) } });
        return;
      }
      // A quiz on its own (issue #709): shown as a Quiz slide.
      if (dto.quizId) {
        await tx.setlistItem.create({ data: { ...place, kind: "QUIZ", quizId: dto.quizId } });
        return;
      }
      // Slides of text (issue #305): nothing of a song's.
      if (dto.text) {
        await tx.setlistItem.create({ data: { ...place, kind: "TEXT", text: dto.text } });
        return;
      }
      // A song asked for (issue #621): counted against its organisation's limit first.
      if (dto.request) {
        await this.songRequests.count(tx, set, requestLimit);
        // In Library > Requests too (issue #644): the same song already asked for gets one's vote.
        asked = await this.requestLibrary.fromSet(tx, user.id, setlistId, dto.request);
        await tx.setlistItem.create({ data: { ...place, kind: "REQUEST", request: dto.request, requestedByUserId: user.id, songRequestId: asked?.id ?? null } });
        return;
      }
      const songVersionId = dto.songVersionId!;
      // A team set plays the team's usual arrangement of the song, if it has one.
      const arranger = await this.arrangingTeam(set);
      const arrangementId = arranger ? await this.arrangements.teamDefaultId(arranger, songVersionId) : null;
      await tx.setlistItem.create({
        data: { ...place, songVersionId, transposeSteps: dto.transposeSteps ?? 0, arrangementId, sharedByUserId, unplanned: !!dto.unplanned },
      });
    });
    if (dto.request) await this.songRequests.told(user, set, dto.request);
    const made = asked as { id: string; joined: boolean } | null;
    if (made && !made.joined) await this.requestLibrary.tellNew(user, made.id);
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /**
   * A music leader's answer to a song asked for (issue #621): the song put in
   * its place, added as any song is, or declined, the request taken out. Who asked is told either way.
   */
  async answerRequest(user: AuthenticatedUser, setlistId: string, itemId: string, dto: AnswerSongRequestDto) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const { set } = part;
    const item = await this.prisma.client.setlistItem.findFirst({ where: { id: itemId, setlistId, kind: "REQUEST" }, select: { segmentId: true, request: true, requestedByUserId: true, songRequestId: true } });
    if (!item) throw new NotFoundException("That song request isn't in this set any more.");
    this.sets.assertIn(part, item.segmentId);
    const request = readItemRequest(item.request);
    if (dto.songVersionId) await this.putItem(user, setlistId, { songVersionId: dto.songVersionId, ...(dto.teamAccess && { teamAccess: dto.teamAccess }) }, itemId);
    else if (dto.teamAccess) throw new BadRequestException("teamAccess is only for a song put in the request's place");
    else {
      await this.prisma.client.$transaction(async (tx) => {
        await this.takeRequest(tx, setlistId, itemId);
        await closeGaps(tx, setlistId);
      });
      await announceSetChanged(setlistId);
    }
    if (item.songRequestId) await this.requestLibrary.answeredOnSet(user, item.songRequestId, dto.songVersionId, dto.note);
    if (request) await this.songRequests.answered(user, set, item.requestedByUserId, request, !!dto.songVersionId, dto.note);
    return this.findOne(user, setlistId);
  }

  /** Takes a request out of the set and gives its place, for the first to answer it (issue #789). */
  private async takeRequest(tx: Prisma.TransactionClient, setlistId: string, itemId: string): Promise<{ position: number; segmentId: string | null }> {
    try {
      return await tx.setlistItem.delete({ where: { id: itemId, setlistId, kind: "REQUEST" }, select: { position: true, segmentId: true } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") throw new ConflictException("Someone else just answered this song request.");
      throw error;
    }
  }

  async updateItem(user: AuthenticatedUser, setlistId: string, itemId: string, dto: UpdateSetlistItemDto) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const { set } = part;
    const item = await this.findItem(setlistId, itemId);
    this.sets.assertIn(part, item.segmentId);
    // Not a song (issue #305): only what every item has, a text's text and a passage's passage (issue #301).
    if (!item.songVersionId) {
      if (dto.songVersionId !== undefined || dto.arrangementId !== undefined || dto.transposeSteps !== undefined || dto.tempoOverride !== undefined || dto.transitionChords !== undefined) {
        throw new BadRequestException("Only a song has a version, an arrangement, a key, a tempo or transition chords");
      }
      if (dto.text !== undefined && item.kind !== "TEXT") throw new BadRequestException("Only a text item has a text");
      if (dto.passage !== undefined && item.kind !== "PASSAGE") throw new BadRequestException("Only a passage item has a passage");
      if (dto.screenTemplate !== undefined && item.kind !== "PASSAGE") throw new BadRequestException("Only a passage item has a screen template");
      if (dto.autoplay !== undefined && item.kind !== "DECK") throw new BadRequestException("Only a presentation plays by itself");
      if (dto.screenTemplate) await this.assertTemplate(user, dto.screenTemplate);
      if (dto.media) await this.media.change(item.deckId, dto.media);
      const passage = dto.passage ? await this.bibles.keptReference(dto.passage) : undefined;
      await this.prisma.client.setlistItem.update({
        where: { id: itemId },
        data: {
          ...(dto.text !== undefined && { text: dto.text }),
          ...(passage && { passage }),
          ...(dto.notes !== undefined && { notes: dto.notes || null }),
          ...(dto.transition !== undefined && { transition: dto.transition }),
          ...(dto.transitionNote !== undefined && { transitionNote: dto.transitionNote }),
          ...(dto.timer !== undefined && { timer: dto.timer ?? Prisma.DbNull }),
          ...(dto.autoNext !== undefined && { autoNext: dto.autoNext ?? Prisma.DbNull }),
        ...(dto.unplanned === false && { unplanned: false }),
          ...(dto.autoplay !== undefined && { autoplay: dto.autoplay }),
          ...(dto.screenTemplate !== undefined && { screenTemplate: dto.screenTemplate ?? Prisma.DbNull }),
        },
      });
      await announceSetChanged(setlistId);
      return this.findOne(user, setlistId);
    }
    if (dto.text !== undefined) throw new BadRequestException("Only a text item has a text");
    if (dto.passage !== undefined) throw new BadRequestException("Only a passage item has a passage");
    if (dto.screenTemplate !== undefined) throw new BadRequestException("Only a passage item has a screen template");
    if (dto.autoplay !== undefined) throw new BadRequestException("Only a presentation plays by itself");
    if (dto.media !== undefined) throw new BadRequestException("Only photos, a video or audio of the set's own are changed here");
    const itemSongId = item.songVersionId;
    let switchedBy: string | null = null;
    if (dto.songVersionId !== undefined && dto.songVersionId !== itemSongId) {
      const [current, next] = await Promise.all([
        this.prisma.client.songVersion.findUniqueOrThrow({ where: { id: itemSongId }, select: { workId: true } }),
        this.prisma.client.songVersion.findUnique({ where: { id: dto.songVersionId }, select: { workId: true } }),
      ]);
      if (!next || next.workId !== current.workId) {
        throw new BadRequestException("Can only switch to another version of the same song");
      }
      if (this.sets.sharesInto(part)) switchedBy = await this.addedThroughShare(user, part, dto.songVersionId);
      else await this.assertAddable(set, dto.songVersionId);
    }
    // Another version plays the team's usual arrangement of it (an arrangement belongs to one version).
    const switching = dto.songVersionId !== undefined && dto.songVersionId !== itemSongId;
    const songVersionId = switching ? dto.songVersionId! : itemSongId;
    let arrangementId: string | null | undefined = switching
      ? await this.arrangingTeam(set).then((arranger) => (arranger ? this.arrangements.teamDefaultId(arranger, songVersionId) : null))
      : undefined;
    if (dto.arrangementId !== undefined) {
      if (dto.arrangementId) await this.arrangements.assertPlayableInSet(set, songVersionId, dto.arrangementId, itemId);
      arrangementId = dto.arrangementId;
    }
    await this.prisma.client.$transaction(async (tx) => {
      // Its own arrangement for this set was of the other version.
      if (switching) await tx.arrangement.deleteMany({ where: { setlistItemId: itemId } });
      await tx.setlistItem.update({
      where: { id: itemId },
      data: {
        // A version picked from what's addable needs no sharing.
        ...(switching && { songVersionId, sharedByUserId: switchedBy }),
        ...(arrangementId !== undefined && { arrangementId }),
        ...(dto.transposeSteps !== undefined && { transposeSteps: dto.transposeSteps }),
        ...(dto.tempoOverride !== undefined && { tempoOverride: dto.tempoOverride }),
        ...(dto.notes !== undefined && { notes: dto.notes || null }),
        ...(dto.transition !== undefined && { transition: dto.transition }),
        ...(dto.transitionNote !== undefined && { transitionNote: dto.transitionNote }),
        ...(dto.transitionChords !== undefined && { transitionChords: dto.transitionChords }),
        ...(dto.timer !== undefined && { timer: dto.timer ?? Prisma.DbNull }),
        ...(dto.autoNext !== undefined && { autoNext: dto.autoNext ?? Prisma.DbNull }),
        ...(dto.unplanned === false && { unplanned: false }),
      },
      });
    });
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /**
   * Gives a song of the set its own arrangement for this set (issue #16:
   * reorder, skip or repeat its sections just here) and plays it: a copy of
   * the arrangement it played, or the song's order. Returns its id, to open
   * in the arrangement editor.
   */
  async setArrangement(user: AuthenticatedUser, setlistId: string, itemId: string, name: string) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const { set } = part;
    const item = await this.findItem(setlistId, itemId);
    this.sets.assertIn(part, item.segmentId);
    if (!item.songVersionId) throw new BadRequestException("Only a song has an arrangement");
    const arrangementId = await this.arrangements.forSetItem(user, set, { ...item, songVersionId: item.songVersionId }, name);
    await announceSetChanged(setlistId);
    return { arrangementId };
  }

  async removeItem(user: AuthenticatedUser, setlistId: string, itemId: string) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const { segmentId, deckId } = await this.findItem(setlistId, itemId);
    this.sets.assertIn(part, segmentId);
    await this.prisma.client.$transaction(async (tx) => {
      await tx.setlistItem.delete({ where: { id: itemId } });
      await closeGaps(tx, setlistId);
    });
    if (deckId) await this.media.drop([deckId]);
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /** Refused when they can't change the item, or there's no room: asked before the file is read. */
  async assertCanAddMedia(user: AuthenticatedUser, setlistId: string, itemId: string, bytes: number): Promise<void> {
    const { set } = await this.mediaItem(user, setlistId, itemId);
    await this.media.assertRoom(user, set, bytes);
  }

  /** A photo or a track at the end of its item, a video item's file (issue #906), or a language or subtitles of its video (issue #996). */
  async addMedia(user: AuthenticatedUser, setlistId: string, itemId: string, file: UploadedDiskFile, about: SetMediaUpload = {}) {
    const { set, deckId } = await this.mediaItem(user, setlistId, itemId);
    if (about.track) await this.media.addTrack(user, set, deckId, file, about);
    else await this.media.addFile(user, set, deckId, file, about);
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /** Some of Media in an item of the set's own (issue #910). */
  async addMediaFromMedia(user: AuthenticatedUser, setlistId: string, itemId: string, asked: AddSetMediaFromMediaRequest) {
    const { set, deckId } = await this.mediaItem(user, setlistId, itemId);
    await this.media.addFromMedia(user, set, deckId, asked);
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /** What changed in the collection an item of the set's own was made from (issue #910): asked by who may change it. */
  async mediaCollectionChanges(user: AuthenticatedUser, setlistId: string, itemId: string): Promise<{ changes: MediaCollectionChanges | null }> {
    const { deckId } = await this.mediaItem(user, setlistId, itemId);
    return { changes: await this.media.collectionChanges(user, deckId) };
  }

  async followMediaCollection(user: AuthenticatedUser, setlistId: string, itemId: string, take: boolean) {
    const { set, deckId } = await this.mediaItem(user, setlistId, itemId);
    await this.media.followCollection(user, set, deckId, take);
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /** What an item of the set's own shows, kept in Media (issue #910). */
  async keepMedia(user: AuthenticatedUser, setlistId: string, itemId: string, slides?: readonly string[] | null): Promise<{ kept: number }> {
    const { set, deckId } = await this.mediaItem(user, setlistId, itemId);
    return { kept: await this.media.keep(user, set, deckId, slides) };
  }

  private async mediaItem(user: AuthenticatedUser, setlistId: string, itemId: string) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const item = await this.findItem(setlistId, itemId);
    this.sets.assertIn(part, item.segmentId);
    if (!item.deckId) throw new BadRequestException("Only photos, a video or audio of the set's own take a file");
    return { set: part.set, deckId: item.deckId };
  }

  /**
   * `ids` must list every item of the set exactly once - and its segments
   * (issue #887), all of them or none: each item then goes in the segment
   * above it, or, without them, keeps its own unless it was moved past others.
   */
  async reorder(user: AuthenticatedUser, setlistId: string, ids: string[]) {
    const part = await this.sets.findEditablePart(user, setlistId);
    await this.prisma.client.$transaction(async (tx) => {
      const [items, segments] = await Promise.all([
        tx.setlistItem.findMany({ where: { setlistId }, orderBy: { position: "asc" }, select: { id: true, segmentId: true } }),
        tx.setSegment.findMany({ where: { setlistId }, orderBy: { position: "asc" }, select: { id: true, name: true } }),
      ]);
      const byId = new Map(items.map((item) => [item.id, item]));
      const headings = new Set(segments.map((segment) => segment.id));
      const itemIds = ids.filter((id) => byId.has(id));
      const segmentIds = ids.filter((id) => headings.has(id));
      if (new Set(ids).size !== ids.length || itemIds.length + segmentIds.length !== ids.length || itemIds.length !== items.length) {
        throw new BadRequestException("itemIds must list every item of the set exactly once");
      }
      if (segmentIds.length > 0 && segmentIds.length !== segments.length) throw new BadRequestException("itemIds must list all of the set's segments, or none");
      let above: string | null = null;
      const under = segmentIds.length > 0 ? ids.flatMap((id) => (headings.has(id) ? ((above = id), []) : [above])) : segmentsAfterReorder(itemIds.map((id) => byId.get(id)!), segments);
      const after = segmentIds.length > 0 ? segmentIds.map((id) => ({ id })) : segments;
      this.sets.assertReorders(part, { items, segments }, { items: itemIds.map((id, index) => ({ id, segmentId: under[index]! })), segments: after });
      await setOrder(tx, "SetSegment", segmentIds);
      await setOrder(tx, "SetlistItem", itemIds);
      await this.putInSegments(tx, itemIds.map((id, index) => ({ ...byId.get(id)!, to: under[index]! })));
    });
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /** Items whose segment changes, a statement for each segment they go in. */
  private async putInSegments(tx: Prisma.TransactionClient, items: { id: string; segmentId: string | null; to: string | null }[]): Promise<void> {
    const moved = items.filter((item) => item.segmentId !== item.to);
    for (const to of new Set(moved.map((item) => item.to))) await tx.setlistItem.updateMany({ where: { id: { in: moved.filter((item) => item.to === to).map((item) => item.id) } }, data: { segmentId: to } });
  }

  /** A segment (issue #887): at the end, empty; or starting at an item, which goes in it with those after it, down to the next one. */
  async addSegment(user: AuthenticatedUser, setlistId: string, dto: AddSetSegmentDto) {
    const set = await (dto.teamId ? this.sets.findShareable(user, setlistId) : this.sets.findEditable(user, setlistId));
    if (dto.teamId) await this.assertSegmentTeam(user, set, dto.teamId);
    await this.prisma.client.$transaction(async (tx) => {
      const segments = await tx.setSegment.findMany({ where: { setlistId }, orderBy: { position: "asc" }, select: { id: true } });
      if (segments.length >= SET_SEGMENTS_MAX) throw new BadRequestException(`A set has at most ${SET_SEGMENTS_MAX} segments`);
      const first = dto.beforeItemId ? await tx.setlistItem.findFirst({ where: { id: dto.beforeItemId, setlistId }, select: { position: true, segmentId: true } }) : null;
      if (dto.beforeItemId && !first) throw new NotFoundException("That item isn't in this set any more.");
      const position = first ? segments.findIndex((segment) => segment.id === first.segmentId) + 1 : segments.length;
      await tx.setSegment.updateMany({ where: { setlistId, position: { gte: position } }, data: { position: { increment: 1 } } });
      const made = await tx.setSegment.create({ data: { setlistId, name: dto.name, position, teamId: dto.teamId }, select: { id: true } });
      if (first) await tx.setlistItem.updateMany({ where: { setlistId, segmentId: first.segmentId, position: { gte: first.position } }, data: { segmentId: made.id } });
    });
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /** Its name, and whose it is (null: nobody's in particular). */
  async updateSegment(user: AuthenticatedUser, setlistId: string, segmentId: string, dto: UpdateSetSegmentDto) {
    const set = await (dto.teamId ? this.sets.findShareable(user, setlistId) : this.sets.findEditable(user, setlistId));
    if (dto.teamId) await this.assertSegmentTeam(user, set, dto.teamId);
    const { count } = await this.prisma.client.setSegment.updateMany({ where: { id: segmentId, setlistId }, data: { name: dto.name, teamId: dto.teamId, repeats: dto.repeats } });
    if (count === 0) throw new NotFoundException("That segment isn't in this set any more.");
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /** The teams a segment may be given to: those the set is made for, their organisation's, and for one's own set the teams one is in. */
  async segmentTeams(user: AuthenticatedUser, setlistId: string): Promise<{ id: string; name: string }[]> {
    const { set, access } = await this.sets.findViewable(user, setlistId);
    // Giving a segment to a team opens the set to it: not for who it was shared with (issue #921).
    if (access.byShare) return [];
    return this.segmentTeamsOf(user, access.canEdit ? set : await this.sets.findEditable(user, setlistId));
  }

  private async segmentTeamsOf(user: AuthenticatedUser, set: SetRow) {
    const ofSet = [...(set.ownerTeamId ? [set.ownerTeamId] : set.ownerOrganizationId ? [] : await this.policy.teamIds(user.id)), ...(await this.sets.datesOf(set.id)).map((date) => date.teamId)];
    const teams = await this.prisma.client.team.findMany({
      // An organisation's set (issue #1037): its teams.
      where: { OR: [{ id: { in: ofSet } }, { organization: { teams: { some: { id: { in: ofSet } } } } }, ...(set.ownerOrganizationId ? [{ organizationId: set.ownerOrganizationId }] : [])] },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    const hidden = await this.policy.hiddenAmong(user, teams.map((team) => team.id));
    return teams.filter((team) => !hidden.has(team.id));
  }

  private async assertSegmentTeam(user: AuthenticatedUser, set: SetRow, teamId: string): Promise<void> {
    if (!(await this.segmentTeamsOf(user, set)).some((team) => team.id === teamId)) throw new BadRequestException("teamId must be a team the set is made for, or one of its organisation");
  }

  /** Its items stay, in the segment above it. */
  async removeSegment(user: AuthenticatedUser, setlistId: string, segmentId: string) {
    await this.sets.findEditable(user, setlistId);
    await this.prisma.client.$transaction(async (tx) => {
      const segments = await tx.setSegment.findMany({ where: { setlistId }, orderBy: { position: "asc" }, select: { id: true } });
      const index = segments.findIndex((segment) => segment.id === segmentId);
      if (index === -1) throw new NotFoundException("That segment isn't in this set any more.");
      await tx.setlistItem.updateMany({ where: { segmentId }, data: { segmentId: segments[index - 1]?.id ?? null } });
      await tx.setSegment.delete({ where: { id: segmentId } });
      await setOrder(tx, "SetSegment", segments.filter((segment) => segment.id !== segmentId).map((segment) => segment.id));
    });
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /**
   * One song of a set, as anyone who can open the set sees it - including
   * guests, and songs that aren't in the viewer's own library - with the
   * viewer's private notes on it and its neighbours in the set.
   */
  async songView(user: AuthenticatedUser, setlistId: string, itemId: string, passages: PassageUse = "read") {
    return this.songViewIn(user, await this.songViewContext(user, setlistId), itemId, passages);
  }

  /** What every song view of a set needs, read once: a set kept offline reads it once, not per song (issue #341). */
  private async songViewContext(user: AuthenticatedUser, setlistId: string) {
    const { access } = await this.sets.findViewable(user, setlistId);
    const set = await this.prisma.client.setlist.findUniqueOrThrow({
      where: { id: setlistId },
      include: {
        ownerTeam: { select: { name: true } },
        ownerOrganization: { select: { name: true } },
        eventDates: { select: { id: true, eventId: true, date: true } },
        ownerUser: { select: { displayName: true } },
        items: { orderBy: { position: "asc" }, include: ITEM_INCLUDE },
      },
    });
    const [readable, inViewersLibrary, viewer, places] = await Promise.all([
      this.sets.readableItems(set, set.items.filter(hasSong)),
      this.sets.visibilityFor(user),
      this.prisma.client.user.findUnique({ where: { id: user.id }, select: { chordNotation: true, capoDisplayMode: true, liveView: true, chordDiagrams: true, chordColors: true, leftHanded: true, guitarTuning: true, ukuleleTuning: true, pianoSmooth: true, pianoHands: true, pianoNoteNames: true, displaySettings: true, instruments: true } }),
      // What they're down for on its date: their sheet music is written for it (issue #1055).
      set.eventDates.length
        ? this.prisma.client.teamEventAssignment.findMany({ where: { userId: user.id, status: { not: "DECLINED" }, OR: set.eventDates.map(({ eventId, date }) => ({ eventId, date })) }, select: { partKey: true }, orderBy: { createdAt: "asc" } })
        : [],
    ]);
    return { access, set, readable, inViewersLibrary, viewer, places: places.map((place) => place.partKey) };
  }

  /** One item's song view, from its set's context; `whole`: the songbook references, arrangements and preferences, when read for the whole set. */
  private async songViewIn(
    user: AuthenticatedUser,
    { access, set, readable, inViewersLibrary, viewer, places }: Awaited<ReturnType<SetlistsService["songViewContext"]>>,
    itemId: string,
    passages: PassageUse,
    whole?: { references: Map<string, string[]>; charts: Awaited<ReturnType<ArrangementsService["forCharts"]>> },
    held?: ReadonlySet<string>,
  ) {
    const index = set.items.findIndex((item) => item.id === itemId);
    if (index === -1) throw new NotFoundException("Item not found");
    const item = set.items[index]!;
    // The one planned next (issue #1025): something put up only for now is passed over, both ways.
    const next = set.items.slice(index + 1).find((one) => !one.unplanned);
    const song = item.songVersion;
    const shown = !!song && (readable.has(item.id) || inViewersLibrary(song));
    const document = shown ? readSongDocument(song.documentJson) : null;
    // Played as the set says: anyone who can open the set sees the arrangement it plays.
    const arrangement = document && item.arrangementId ? (whole ? whole.charts.arrangement(item.arrangementId, document) : await this.arrangements.forChart(item.arrangementId, document)) : null;
    const preferences = shown ? (whole ? whole.charts.preferences(song.id, arrangement?.id ?? null) : await this.arrangements.preferences(user.id, song.id, arrangement?.id ?? null)) : null;
    // The next item's title: a song's, as the viewer may read it, or a text's (issue #305).
    const nextTitle = !next
      ? null
      : hasSong(next)
        ? readable.has(next.id) || inViewersLibrary(next.songVersion)
          ? next.songVersion.title
          : null
        : (readItemText(next.text)?.title ?? readItemPassage(next.passage)?.reference ?? next.deck?.name ?? null);

    return {
      set: { ...summarize(set), itemCount: set.items.length, canEdit: access.canEdit, isGuest: access.isGuest },
      canEditItem: access.canEdit || (!!item.segmentId && !!access.segments?.includes(item.segmentId)),
      item: { id: item.id, position: item.position, transposeSteps: item.transposeSteps, tempoOverride: item.tempoOverride, notes: item.notes, arrangementId: arrangement?.id ?? null, kind: item.kind, ...(item.unplanned && { unplanned: true }) },
      // A text item's (issue #305).
      text: song ? null : readItemText(item.text),
      // A passage's (issue #301), with its verses as `passages` may have them.
      passage: item.kind === "PASSAGE" ? await this.itemPassage(item, passages, held) : null,
      // A deck's (issue #646): its document, and its files' addresses for the screens.
      // Its Bible passages' verses (issue #648) as `passages` may have them, like a passage item's.
      deck: item.deck ? await this.itemDeck(item.deck, item.autoplay, passages, held) : null,
      // A quiz's (issue #709): a deck of one Quiz slide, in the look of the set's team's brand kit.
      quiz: item.quiz ? await this.itemQuiz(item.id, item.quiz, set) : null,
      // What happens after it (issue #199), with the key and tempo it goes from and to.
      transition: item.transition
        ? this.transitionView({ ...item, songVersion: song }, next && hasSong(next) && (readable.has(next.id) || inViewersLibrary(next.songVersion)) ? next : null, shown)
        : null,
      song: shown
        ? {
            ...toSongRef(song),
            tempo: document?.defaults.tempo ?? null,
            sections: document?.sections ?? [],
            // The order it's sung in, each pass pointing at a section above.
            flow: document?.flow ?? [],
            // The whole document, for renderChart() (key, revision, flow and all).
            document,
            // A capo written on the song: only a suggestion, when the arrangement sets none.
            suggestedCapo: song.capo ?? null,
            // Its image (issue #173): the lock screen's cover while it plays.
            imageUrl: songImageUrl(song.id, song.imageStorageKey),
          }
        : null,
      arrangement,
      // How this player reads it: their preferences for this chart, and their chord display settings.
      view: {
        preferences,
        chordNotation: viewer?.chordNotation ?? "LETTERS",
        capoDisplayMode: viewer?.capoDisplayMode ?? "SOUNDING",
        liveView: viewer?.liveView ?? "CHART",
        chordDiagrams: viewer?.chordDiagrams ?? "OFF",
        chordColors: viewer?.chordColors ?? false,
        leftHanded: viewer?.leftHanded ?? false,
        guitarTuning: viewer?.guitarTuning ?? "standard",
        ukuleleTuning: viewer?.ukuleleTuning ?? "standard",
        pianoSmooth: viewer?.pianoSmooth ?? true,
        pianoHands: viewer?.pianoHands ?? "both",
        pianoNoteNames: viewer?.pianoNoteNames ?? "card",
        // Each mode's, from the Display panel (issue #209).
        displaySettings: (viewer?.displaySettings ?? {}) as SavedDisplaySettings,
        instruments: viewer?.instruments ?? [],
        places,
      },
      inLibrary: !!song && inViewersLibrary(song),
      sharedBy: shown && item.sharedBy ? { id: item.sharedBy.id, displayName: item.sharedBy.displayName } : null,
      previousItemId: set.items.slice(0, index).reverse().find((one) => !one.unplanned)?.id ?? null,
      // "JEM 855 · JEM3", for Live's header (issue #59).
      songbookReferences: shown ? ((whole?.references ?? (await this.songbookReferences(user, [song.id]))).get(song.id) ?? []) : [],
      nextItemId: next?.id ?? null,
      // What's coming, for Perform mode - unless the viewer can't read that song.
      nextTitle,
    };
  }

  /** A song's transition into the next (issue #199): its kind and note, and the keys and tempos either side, as played. */
  private transitionView(
    item: { transition: SetTransitionValue | null; transitionNote: string | null; transitionChords: string[]; transposeSteps: number; tempoOverride: number | null; songVersion: SongRow | null; arrangement: { id: string; name: string; documentJson: unknown; setlistItemId: string | null } | null },
    next: { transposeSteps: number; tempoOverride: number | null; songVersion: SongRow; arrangement: { id: string; name: string; documentJson: unknown; setlistItemId: string | null } | null } | null,
    shown: boolean,
  ) {
    const side = (one: NonNullable<typeof next>) => {
      const ref = toSongRef(one.songVersion);
      const arrangement = one.arrangement ? arrangementRef(one.arrangement) : null;
      return { key: playedKey(ref, arrangement, one.transposeSteps), tempo: one.tempoOverride ?? arrangement?.tempo ?? ref.tempo };
    };
    const from = shown && hasSong(item) ? side(item) : { key: null, tempo: null };
    const to = next ? side(next) : { key: null, tempo: null };
    // From the song's last chord to the next one's first (issue #217).
    const lastChord = shown && hasSong(item) ? edgeChords(item).last : null;
    const firstChord = next ? edgeChords(next).first : null;
    return { kind: item.transition!, note: item.transitionNote, chords: item.transitionChords, fromKey: from.key, toKey: to.key, fromTempo: from.tempo, toTempo: to.tempo, lastChord, firstChord };
  }

  /** Where each song is in `user`'s numbered songbooks, by song: "JEM 855 · JEM3" (issues #55, #59). */
  private async songbookReferences(user: AuthenticatedUser, songVersionIds: string[]): Promise<Map<string, string[]>> {
    return songbookReferencesOf(this.prisma, await this.policy.songbooksVisibleTo(user), songVersionIds);
  }

  /**
   * The set and each of its songs' views, to keep offline (issue #50), and
   * a version: a hash of all of it, which changes whenever anything the
   * device shows would (a song edited, an item moved, access lost...).
   * Passages' verses only where their Bible allows `passages` (issue #301):
   * kept on a device by default, shown on screens for the screens.
   */
  async offlineCopy(user: AuthenticatedUser, setlistId: string, { withNotes = true, passages = "offline" as PassageUse, held = undefined as ReadonlySet<string> | undefined } = {}) {
    const set = await this.findOne(user, setlistId);
    // What every song's view needs, read once for the whole set (issue #341).
    const context = await this.songViewContext(user, setlistId);
    const [references, charts] = await Promise.all([this.songbookReferences(user, context.set.items.flatMap((item) => (item.songVersionId ? [item.songVersionId] : []))), this.arrangements.forCharts(user.id, context.set.items)]);
    const songs = [];
    for (const item of set.items) songs.push(await this.songViewIn(user, context, item.id, passages, { references, charts }, held));
    // The notes one sees on each song in this set (issue #256), by song.
    const songIds = [...new Set(songs.flatMap((view) => (view.song ? [view.song.id] : [])))];
    const listed = withNotes ? await this.notes.listForSongs(user, songIds, setlistId) : new Map<string, SongNotes>();
    // In the set's order: the copy's version reads them as they come.
    const notes = Object.fromEntries(songIds.flatMap((id) => (listed.has(id) ? [[id, listed.get(id)!]] : []))) as Record<string, SongNotes>;
    // Not the songs' image addresses: signed again each day, they'd make every copy new daily (the device keeps the old one).
    const version = createHash("sha256")
      .update(JSON.stringify({ set, songs, notes }, (key, value: unknown) => (key === "imageUrl" ? undefined : value)))
      .digest("hex")
      .slice(0, 32);
    return { set, songs, notes, version };
  }

  /** The viewer's own chart preferences for one song of the set, as the set plays it (guests too). */
  async setMyChartPreferences(user: AuthenticatedUser, setlistId: string, itemId: string, preferences: unknown) {
    await this.sets.findViewable(user, setlistId);
    const item = await this.findItem(setlistId, itemId);
    if (!item.songVersionId) throw new BadRequestException("Only a song has chart preferences");
    return this.arrangements.savePreferences(user.id, item.songVersionId, item.arrangementId, preferences);
  }

  private async findItem(setlistId: string, itemId: string) {
    const item = await this.prisma.client.setlistItem.findUnique({ where: { id: itemId } });
    if (!item || item.setlistId !== setlistId) throw new NotFoundException("Item not found");
    return item;
  }

  /** A deck item's deck (issue #646), with its passages' verses as `use` may have them (issue #648). */
  private async itemDeck(deck: { id: string; name: string; document: unknown; files: Parameters<typeof presentDeckFiles>[0]; brand: Parameters<typeof presentDeckBrand>[0]; setMedia: unknown }, autoplay: boolean, use: PassageUse, held?: ReadonlySet<string>): Promise<SetItemDeck> {
    const read = readDeckDocument(deck.document);
    // Moved by hand in this set (issue #895): its slides' own times left out, for every device that plays it.
    const document = autoplay ? read : { ...read, slides: read.slides.map((slide) => ({ ...slide, seconds: null })) };
    const quizIds = deckQuizIds(document);
    const media = readSetMedia(deck.setMedia);
    return { id: deck.id, name: deck.name, document, ...(media && { media }), files: presentDeckFiles(deck.files), brand: presentDeckBrand(deck.brand), passages: await this.bibles.deckPassages(document, use, held), calendars: await this.calendars.read(document), ...(quizIds.length > 0 && { quizzes: await this.quizzes.inSet(quizIds) }) };
  }

  /**
   * A text item turned into slides (issue #648): a deck made from its text
   * (`deckFromText`, a slide a paragraph), the team's when they may make one
   * for the set's team, else their own; the item then shows that deck, in
   * the same place, with its notes and timing kept. The set's own photos or
   * video (issue #906) become a presentation as they are.
   */
  async turnIntoSlides(user: AuthenticatedUser, setlistId: string, itemId: string) {
    const part = await this.sets.findEditablePart(user, setlistId);
    const { set } = part;
    const item = await this.findItem(setlistId, itemId);
    this.sets.assertIn(part, item.segmentId);
    const text = item.kind === "TEXT" ? readItemText(item.text) : null;
    const own = item.deckId ? await this.prisma.client.deck.findFirst({ where: { id: item.deckId, setMedia: { not: Prisma.DbNull } }, select: { id: true } }) : null;
    if (!text && !own) throw new BadRequestException("Only a text, photos, a video or audio turn into slides");
    if (!(await hasFeature(this.prisma.client, user, "slides"))) throw new ForbiddenException({ code: "FEATURE_OFF", message: "This isn't open to you yet" });
    if (own) {
      await this.media.becomePresentation(user, set, itemId, own.id);
      await announceSetChanged(setlistId);
      return this.findOne(user, setlistId);
    }
    if (!text) throw new BadRequestException("Only a text, photos, a video or audio turn into slides");
    const name = (text.title.trim() || text.body.trim().split("\n")[0]?.trim() || "Slides").slice(0, DECK_LIMITS.name);
    const document = deckFromText(text);
    let deck: { id: string } | null = null;
    if (set.ownerTeamId) {
      deck = await this.decks.create(user, { name, teamId: set.ownerTeamId, document }).catch((error: unknown) => {
        if (error instanceof ForbiddenException) return null;
        throw error;
      });
    }
    // Their own, in a team's set: who could change the text changes the slides (issue #898).
    const shared = !deck && !!(set.ownerTeamId || set.ownerOrganizationId);
    deck ??= await this.decks.create(user, { name, document });
    await this.prisma.client.setlistItem.update({ where: { id: itemId }, data: { kind: "DECK", deckId: deck.id, text: Prisma.DbNull, sharedByUserId: shared ? user.id : null } });
    await announceSetChanged(setlistId);
    return this.findOne(user, setlistId);
  }

  /**
   * A deck put in a set (issue #646): one the person adding it can see, or
   * made from what the speaker of its date sent (issue #886). Everyone who
   * opens the set then sees it. One's own in a team's set (issue #898) is
   * shared with who changes the set, or moved to the team, as `teamAccess`
   * says; refused with DECK_NOT_SHARED when it says nothing, so the app can
   * ask. Whether it's shared.
   */
  private async giveDeckToSet(user: AuthenticatedUser, set: SetRow, deckId: string, teamAccess: "share" | "move" | undefined): Promise<boolean> {
    // Oneverse Slides isn't for everyone yet (Admin > Features).
    if (!(await hasFeature(this.prisma.client, user, "slides"))) throw new ForbiddenException({ code: "FEATURE_OFF", message: "This isn't open to you yet" });
    const deck = await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, setMedia: true } });
    if (!deck || deck.setMedia || !((await this.policy.canSeeDeck(user, deck)) || (await this.eventFiles.isForSet(user, set.id, deckId)))) throw new NotFoundException("Presentation not found");
    // One's own in an organisation's set (issue #1037): shared with who changes it.
    if (set.ownerOrganizationId && deck.ownerScope === "USER" && deck.ownerUserId === user.id && !teamAccess) return true;
    if (!set.ownerTeamId || deck.ownerScope !== "USER" || deck.ownerUserId !== user.id) {
      if (teamAccess) throw new BadRequestException("teamAccess is only for one of your personal songs or presentations in a team's set");
      return false;
    }
    if (!teamAccess) {
      const [team, canMove] = await Promise.all([
        this.prisma.client.team.findUnique({ where: { id: set.ownerTeamId }, select: { id: true, name: true } }),
        this.policy.canEdit(user, { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: set.ownerTeamId }),
      ]);
      throw new ConflictException({ code: "DECK_NOT_SHARED", message: `This presentation is your own: share it with those who change this set, or move it to ${team?.name ?? "the team"}`, team, canMove });
    }
    if (teamAccess === "share") return true;
    await this.decks.move(user, deckId, { teamId: set.ownerTeamId });
    return false;
  }

  /** Its quizzes played from Live (issue #709), for anyone who can open the set. */
  async quizRuns(user: AuthenticatedUser, setlistId: string) {
    await this.sets.findViewable(user, setlistId);
    return this.quizRunsService.ofSet(setlistId, user);
  }

  /** A quiz item's quiz (issue #709), as a deck of one Quiz slide in the look of its set's team's brand kit (else its organisation's). */
  private async itemQuiz(itemId: string, quiz: { id: string; name: string }, set: { ownerTeamId: string | null; ownerOrganizationId?: string | null }): Promise<SetItemQuiz> {
    const brand = await this.decks.brandOf({ ownerTeamId: set.ownerTeamId, ownerOrganizationId: set.ownerOrganizationId ?? null });
    const quizzes = await this.quizzes.inSet([quiz.id]);
    return { id: quiz.id, name: quiz.name, document: setItemQuizDocument(quiz.id, itemId, deckTemplateLook(brand)), files: [], brand, passages: {}, quizzes };
  }

  /** A quiz put in a set (issue #709): one the person adding it can see. Everyone who opens the set then sees it, as a deck. */
  private async assertQuizAddable(user: AuthenticatedUser, quizId: string): Promise<void> {
    if (!(await hasFeature(this.prisma.client, user, "quizzes"))) throw new ForbiddenException({ code: "FEATURE_OFF", message: "This isn't open to you yet" });
    const quiz = await this.prisma.client.quiz.findUnique({ where: { id: quizId }, select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!quiz || !(await this.policy.canSeeQuiz(user, quiz))) throw new NotFoundException("Quiz not found");
  }

  /** A passage item's passage (issue #301), with the screen template it's shown with (issue #310). */
  private async itemPassage(item: { passage: unknown; screenTemplate: unknown }, use: PassageUse, held?: ReadonlySet<string>): Promise<SetItemPassage | null> {
    const passage = await this.bibles.itemPassage(item.passage, use, held);
    return passage && { ...passage, template: await this.itemTemplate(item.screenTemplate) };
  }

  /** A passage's own screen template (issue #310), named, with how many verses it puts on a slide; null without one, or once it's deleted. */
  private async itemTemplate(value: unknown): Promise<SetItemTemplate | null> {
    const ref = readItemScreenTemplate(value);
    if (!ref) return null;
    if ("builtIn" in ref) {
      const builtIn = screenBuiltInTemplate(ref.builtIn);
      return builtIn ? { id: null, builtIn: builtIn.id, name: null, versesPerSlide: builtIn.template.versesPerSlide, passages: builtIn.template.passages } : null;
    }
    const row = await this.prisma.client.screenTheme.findUnique({ where: { id: ref.id }, select: { id: true, name: true, document: true } });
    if (!row) return null;
    const layout = templateLayout(row);
    return { id: row.id, builtIn: null, name: row.name, versesPerSlide: layout.versesPerSlide, passages: layout.passages };
  }

  /** A template someone gives a passage (issue #310): a built-in one, or one they may pick for a screen - theirs or a team's they're in. */
  private async assertTemplate(user: AuthenticatedUser, ref: SetlistItemScreenTemplate) {
    if ("builtIn" in ref) {
      if (!screenBuiltInTemplate(ref.builtIn)) throw new BadRequestException("screenTemplate must be a built-in template's id");
      return;
    }
    const found = await this.prisma.client.screenTheme.findFirst({
      where: { id: ref.id, OR: [{ ownerUserId: user.id }, { team: { memberships: { some: { userId: user.id } } } }] },
      select: { id: true },
    });
    if (!found) throw new NotFoundException("Screen theme not found");
  }

  private async isAddable(set: SetRow, songVersionId: string): Promise<boolean> {
    return (await this.prisma.client.songVersion.count({ where: { AND: [{ id: songVersionId }, await this.sets.addableWhere(set)] } })) > 0;
  }

  /**
   * A song added by someone the set is shared with to edit (issue #921): one
   * they see themselves, read in the set as shared by them when its owner
   * couldn't put it there. Who shares it, if anyone needs to.
   */
  private async addedThroughShare(user: AuthenticatedUser, part: EditablePart, songVersionId: string): Promise<string | null> {
    if (!(await this.prisma.client.songVersion.count({ where: { AND: [{ id: songVersionId }, await this.sets.pickableWhere(user, part)] } }))) throw this.notAddable(part.set);
    return (await this.isAddable(part.set, songVersionId)) ? null : user.id;
  }

  private async assertAddable(set: SetRow, songVersionId: string): Promise<void> {
    if (!(await this.isAddable(set, songVersionId))) throw this.notAddable(set);
  }

  /** The organisations whose sets they manage (issue #1037), with their teams: where a set can go, and who may change it. */
  private async organizationChoices(user: AuthenticatedUser, current: string | null): Promise<{ id: string; name: string; teams: { id: string; name: string }[] }[]> {
    const ids = [...new Set([...(await this.sets.organizationsWhoseSetsTheyManage(user)), ...(current && user.isGlobalAdmin ? [current] : [])])];
    if (ids.length === 0) return [];
    const organizations = await this.prisma.client.organization.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, teams: { select: { id: true, name: true }, orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
    });
    return organizations;
  }

  /** Whose usual arrangements a set plays: its team's, or an organisation's set's first team's (issue #1037). */
  private async arrangingTeam(set: SetRow): Promise<string | null> {
    return set.ownerTeamId ?? (set.ownerOrganizationId ? ((await this.sets.editorTeamsOf(set.id))[0] ?? null) : null);
  }

  private notAddable(set: SetRow): BadRequestException {
    return new BadRequestException(
      set.ownerOrganizationId
        ? "Song not found, or not one you can see"
        : set.ownerTeamId
          ? "A team set can only include approved global songs, the team's own songs and songs shared with the team"
          : "Song not found or not visible to the set's owner",
    );
  }

  /**
   * One of the user's own personal songs going into a team's set (issue
   * #331): shared with the team to view, or moved to it, as `teamAccess`
   * says; refused with SONG_NOT_SHARED when it says nothing, so the app can
   * ask. Anything else that can't go in the set is refused.
   */
  private async giveToTeam(user: AuthenticatedUser, set: SetRow, songVersionId: string, teamAccess: "share" | "move" | undefined): Promise<void> {
    const song = await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { ownerScope: true, ownerUserId: true } });
    if (!set.ownerTeamId || song?.ownerScope !== "USER" || song.ownerUserId !== user.id) throw this.notAddable(set);
    // A group that only plans (issue #531): no songs of its own, so none shared with it or moved to it.
    if (!(await this.policy.usesSongverse(set.ownerTeamId))) throw new BadRequestException("This group doesn't use Songverse: its sets take Bible passages, slides and the catalogue's songs, not your own songs");
    if (!teamAccess) {
      const team = await this.prisma.client.team.findUnique({ where: { id: set.ownerTeamId }, select: { id: true, name: true } });
      throw new ConflictException({ code: "SONG_NOT_SHARED", message: `Share this song with ${team?.name ?? "the team"} to add it to the team's set`, team });
    }
    if (teamAccess === "share") await this.ownership.shareWithTeam(user, songVersionId, set.ownerTeamId, false);
    // Whoever changes a team's set is one of its admins (or a global admin), so it moves at once.
    else await this.ownership.move(user, songVersionId, set.ownerTeamId);
  }
}

export function toSongRef(song: SongRow): SongRef {
  const defaults = (song.documentJson as { defaults?: { key?: unknown; tempo?: unknown; timeSignature?: unknown; durationSeconds?: unknown } } | null)?.defaults;
  const { artists, ...credit } = artistsAndWriters(song.contributors);
  const signature = defaults?.timeSignature as { numerator?: unknown; denominator?: unknown } | null | undefined;
  return {
    id: song.id,
    title: song.title,
    versionName: song.versionName,
    workId: song.workId,
    key: typeof defaults?.key === "string" && defaults.key.trim() ? defaults.key.trim() : null,
    ownerScope: song.ownerScope,
    teamName: song.ownerTeam?.name ?? null,
    artists: artists.flatMap((artist) => artist.source?.trim() || []),
    ...credit,
    tempo: typeof defaults?.tempo === "number" ? defaults.tempo : null,
    timeSignature: typeof signature?.numerator === "number" && typeof signature.denominator === "number" ? { numerator: signature.numerator, denominator: signature.denominator } : null,
    durationSeconds: typeof defaults?.durationSeconds === "number" ? defaults.durationSeconds : null,
  };
}

/** The key a set's song is played in: the song's, moved by its arrangement and the set's own transposition. */
function playedKey(song: SongRef, arrangement: { transposeSteps: number } | null, itemSteps: number): string | null {
  return song.key ? (transposeKey(song.key, (arrangement?.transposeSteps ?? 0) + itemSteps) ?? song.key) : null;
}

/** A set item's first and last chords as it's played - its arrangement, then the set's key - for transitions (issue #217). */
function edgeChords(item: { transposeSteps: number; songVersion: SongRow; arrangement: { documentJson: unknown } | null }): { first: string | null; last: string | null } {
  const document = readSongDocument(item.songVersion.documentJson);
  const arrangement = item.arrangement ? readArrangementDocument(item.arrangement.documentJson, document, item.songVersion.id, () => "a").document : null;
  return chartEdgeChords(renderChart(document, arrangement, { transposeSteps: item.transposeSteps }));
}

/**
 * An item that isn't a song (issue #305): a text, with its title and body, or
 * a passage (issue #301), named by its Bible and reference - and none of a
 * song's parts. Shown the same to everyone who opens the set.
 */
function otherItem(item: { id: string; kind: "SONG" | "TEXT" | "PASSAGE" | "REQUEST" | "DECK" | "QUIZ"; text: unknown; position: number; segmentId: string | null; notes: string | null; transition: SetTransitionValue | null; transitionNote: string | null; timer: unknown; autoNext: unknown; unplanned: boolean }, passage: SetItemPassage | null) {
  return {
    id: item.id,
    kind: item.kind,
    text: readItemText(item.text),
    passage,
    position: item.position,
    segmentId: item.segmentId,
    transposeSteps: 0,
    notes: item.notes,
    transition: item.transition,
    transitionNote: item.transitionNote,
    transitionChords: [],
    timer: readItemTimer(item.timer),
    autoNext: readAutoNext(item.autoNext),
    ...(item.unplanned && { unplanned: true }),
    edgeChords: null,
    song: null,
    inLibrary: false,
    sharedBy: null,
    ownershipRequest: null,
    canRequestOwnership: false,
    songbookReferences: [],
    versions: [],
    arrangement: null,
    arrangements: [],
  };
}

/** A set item's presentation: how many slides, and whether some move on by themselves (issue #895). */
function deckRef(deck: { id: string; name: string; document: unknown; setMedia: unknown }) {
  const { slides } = readDeckDocument(deck.document);
  const media = readSetMedia(deck.setMedia);
  return { id: deck.id, name: deck.name, slides: slides.length, timed: slides.some((slide) => slide.seconds !== null && !slide.hidden), ...(media && { media }) };
}

/** A song asked for (issue #621): what, and who asked; null for any other item. */
function itemRequest(item: { kind: string; request: unknown; requestedBy: { id: string; displayName: string } | null; songRequestId: string | null }) {
  const request = item.kind === "REQUEST" ? readItemRequest(item.request) : null;
  return request ? { ...request, link: request.link ?? null, note: request.note ?? null, requestedBy: item.requestedBy, songRequestId: item.songRequestId } : null;
}

/** A set item's arrangement: its name, its own tempo, and the key it moves the song to (the item's own go on top). */
function arrangementRef(arrangement: { id: string; name: string; documentJson: unknown; setlistItemId: string | null }) {
  const defaults = (arrangement.documentJson as { defaults?: { transposeSteps?: unknown; tempo?: unknown } } | null)?.defaults;
  const { transposeSteps: steps, tempo } = defaults ?? {};
  return { id: arrangement.id, name: arrangement.name, transposeSteps: typeof steps === "number" ? steps : 0, tempo: typeof tempo === "number" ? tempo : null, setOnly: !!arrangement.setlistItemId };
}

export function summarize(set: {
  id: string;
  name: string | null;
  eventDate: Date | null;
  ownerTeamId: string | null;
  ownerOrganizationId?: string | null;
  ownerTeam?: { name: string } | null;
  ownerOrganization?: { name: string } | null;
  ownerUser?: { displayName: string } | null;
  eventDates?: { id: string }[];
}) {
  return {
    id: set.id,
    name: set.name,
    eventDate: set.eventDate ? formatDate(set.eventDate) : null,
    teamId: set.ownerTeamId,
    teamName: set.ownerTeam?.name ?? null,
    // An organisation's set (issue #1037): a church service.
    organizationId: set.ownerOrganizationId ?? null,
    organizationName: set.ownerOrganization?.name ?? null,
    // Whose personal set it is, for guests.
    ownerName: set.ownerTeamId || set.ownerOrganizationId ? null : (set.ownerUser?.displayName ?? null),
    // Made for a date of the team's calendar (issue #235): shown with its date, "Morning service - 12 Oct".
    fromEvent: (set.eventDates ?? []).length > 0,
  };
}

/** Upcoming sets first (soonest first), then undated ones (newest first), then past ones (most recent first). */
function sortForDisplay<T extends { eventDate: Date | null; createdAt: Date }>(sets: T[]): T[] {
  const today = startOfTodayUtc();
  const group = (set: T) => (set.eventDate === null ? 1 : set.eventDate.getTime() >= today ? 0 : 2);
  return [...sets].sort((a, b) => {
    const byGroup = group(a) - group(b);
    if (byGroup !== 0) return byGroup;
    if (group(a) === 0) return a.eventDate!.getTime() - b.eventDate!.getTime();
    if (group(a) === 2) return b.eventDate!.getTime() - a.eventDate!.getTime();
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
}

/** Whether a set's date is over, and whether it's been over long enough to be archived (issue #642). None for an undated set. */
function pastness(date: string | null, now: Date, timeZone: string): { past?: boolean; archived?: boolean } {
  if (!date) return {};
  const past = isPastDate(date, now, timeZone);
  return { past, archived: past && date < addDays(localDate(now, timeZone), -PAST_SET_DAYS) };
}

function startOfTodayUtc(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/** "YYYY-MM-DD" to a UTC-midnight Date, rejecting impossible dates like 2026-02-31. */
function parseDate(value: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || formatDate(date) !== value) {
    throw new BadRequestException(`Invalid date: ${value}`);
  }
  return date;
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
