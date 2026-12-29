import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { readSongDocument, type FeatureKey } from "@oneverse/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { planiverseUrl, songverseUrl } from "../common/utils/web-apps.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { SetlistsService } from "../setlists/setlists.service.js";
import { SongbooksService } from "../songbooks/songbooks.service.js";
import { AvailabilityService } from "../team-events/availability.service.js";
import { BiblesService } from "../scriptures/bibles.service.js";
import { UsersService } from "../users/users.service.js";
import { DAY_MS, dateText, isoDate, setAnswer, toolMaker } from "./tool-kit.js";
import { McpWriteTools } from "./mcp-write-tools.js";
import { tagList } from "./mcp-tags.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { McpPlanTools } from "./mcp-plan-tools.js";
import { McpDeckTools } from "./mcp-deck-tools.js";
import { McpOrganizationTools } from "./mcp-organization-tools.js";
import { McpCatalogTools } from "./mcp-catalog-tools.js";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import { PlaysService, type PlayCounts } from "../plays/plays.service.js";
import { McpPlayTools } from "./mcp-play-tools.js";

/** Who's asking, and through which app: the person, as the agent acts for them (issue #751). */
export interface AgentCaller {
  user: AuthenticatedUser;
  /** The OAuth client the agent signed in as ("https://claude.ai/oauth/mcp.json", or a registered id). */
  clientId: string;
  /** What the person allowed it: oneverse:read always, oneverse:write to make and change things (songs, sets, answers, events, decks). */
  scopes: string[];
  /** The features not open to everyone yet (Admin > Features) that are open to the person: a tool for one comes only with it, as its routes do. */
  features: readonly FeatureKey[];
}

/**
 * The tools an agent gets (issue #751): few and shaped like tasks, each
 * calling the services the API's routes call, with the person's own rights,
 * so an agent can never read what they couldn't. Every tool needs
 * `oneverse:read`, which the endpoint checks; with `oneverse:write`, the
 * write tools come too (McpWriteTools).
 */
@Injectable()
export class McpTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly songs: SongVersionsService,
    private readonly songbooks: SongbooksService,
    private readonly sets: SetlistsService,
    private readonly availability: AvailabilityService,
    private readonly bibles: BiblesService,
    private readonly writes: McpWriteTools,
    private readonly plan: McpPlanTools,
    private readonly deckTools: McpDeckTools,
    private readonly organizationTools: McpOrganizationTools,
    private readonly catalogTools: McpCatalogTools,
    private readonly access: AccessPolicyService,
    private readonly plays: PlaysService,
    private readonly playTools: McpPlayTools,
  ) {}

  register(server: McpServer, caller: AgentCaller): void {
    const { user } = caller;
    const app = songverseUrl();
    const tool = toolMaker(server);
    /** How often each work was sung by the person's teams (issue #1028), per team. */
    const playsOf = async (workIds: string[]) => {
      const teams = await this.plays.teamsOf(user);
      const counts = await this.plays.counts(
        teams.map((team) => team.id),
        workIds,
      );
      const names = new Map(teams.map((team) => [team.id, team.name]));
      return (workId: string): (PlayCounts & { team: string; teamId: string })[] =>
        [...(counts.get(workId) ?? new Map<string, PlayCounts>())].map(([teamId, one]) => ({ teamId, team: names.get(teamId) ?? teamId, ...one }));
    };

    tool(
      "whoami",
      "Who you are",
      "The person the agent acts for: their name, their teams and organisations (with their role in each: an organisation's ADMIN plans its events), and the Oneverse apps they can open. Start here to know which teams' songs, sets and calendars they have.",
      z.strictObject({}),
      async () => {
        const [person, memberships, apps, organizations] = await Promise.all([
          this.prisma.client.user.findUniqueOrThrow({ where: { id: user.id }, select: { id: true, displayName: true, locale: true } }),
          this.prisma.client.teamMembership.findMany({
            where: { userId: user.id },
            select: { role: true, team: { select: { id: true, name: true, usesSongverse: true, usesPlan: true, organization: { select: { id: true, name: true } } } } },
            orderBy: { team: { name: "asc" } },
          }),
          this.users.listApps(user),
          this.prisma.client.organizationMembership.findMany({ where: { userId: user.id }, select: { role: true, organization: { select: { id: true, name: true } } }, orderBy: { organization: { name: "asc" } } }),
        ]);
        return {
          id: person.id,
          name: person.displayName,
          language: person.locale,
          isServerAdmin: user.isGlobalAdmin,
          teams: memberships.map(({ role, team }) => ({ id: team.id, name: team.name, role, organization: team.organization, usesSongverse: team.usesSongverse, usesPlan: team.usesPlan })),
          // Their role in each (ADMIN plans its events: get_organization, create_organization_event).
          organizations: organizations.map(({ role, organization }) => ({ id: organization.id, name: organization.name, role })),
          apps: apps.filter((one) => !one.turnOn).map((one) => ({ app: one.app, url: one.url })),
        };
      },
    );

    tool(
      "search_songs",
      "Search songs",
      "Searches the songs the person can see: their own, their teams', songbooks shared with them and the catalogue. Matches titles, artists, composers, lyricists and CCLI numbers (ignoring accents and punctuation, and forgiving misspellings), or the words of the songs with inLyrics. Each song says how often the person's teams sang it in the last 6 months, and when last. A song started from a published songbook's catalogue by several owners (organisations, teams) is listed once, the person's own copy first, with otherCopies saying how many others there are: get_song lists them. Returns ids for get_song.",
      z.strictObject({
        query: z.string().trim().max(200).optional().describe("What to look for: a title, an artist or writer, a CCLI number, or words of the song with inLyrics"),
        inLyrics: z.boolean().optional().describe("Search the songs' words instead (at least three letters)"),
        artist: z.string().trim().max(200).optional().describe("Only songs by this artist (the whole name)"),
        language: z.string().trim().max(10).optional().describe("Only songs in this language (ISO 639-1, like en or fr)"),
        favorites: z.boolean().optional().describe("Only the person's favorites"),
        page: z.number().int().min(1).optional().describe("Defaults to 1"),
        pageSize: z.number().int().min(1).max(50).optional().describe("Defaults to 20"),
      }),
      async (args) => {
        const result = await this.songs.findVisibleToUser(user, {
          ...(args.query && { q: args.query }),
          ...(args.inLyrics && { in: "lyrics" as const }),
          ...(args.artist && { artist: args.artist }),
          ...(args.language && { language: args.language }),
          ...(args.favorites && { favorites: true }),
          page: args.page ?? 1,
          pageSize: args.pageSize ?? 20,
          references: true,
        });
        const played = await playsOf([...new Set(result.items.map((song) => song.workId))]);
        return {
          total: result.total,
          page: result.page,
          pageSize: result.pageSize,
          songs: result.items.map((song) => ({
            id: song.id,
            title: song.title,
            alternateTitle: song.alternateTitle,
            versionName: song.versionName,
            artists: song.artists.map((artist) => artist.source).filter(Boolean),
            writtenBy: song.writtenBy,
            language: song.language,
            ccli: song.ccli,
            owner: song.ownerScope,
            sharedBy: song.sharedBy?.team?.name ?? song.sharedBy?.displayName,
            songbookReferences: song.songbookReferences,
            lyricsMatch: song.lyricsMatch,
            ...(song.otherCopies && { otherCopies: song.otherCopies }),
            // How often the person's teams sang it lately (any version counts); get_song has more.
            playedByTeams: played(song.workId).map((one) => ({ team: one.team, last6Months: one.last6Months, lastPlayed: one.lastPlayed })),
            url: `${app}/library/${song.id}`,
          })),
        };
      },
    );

    tool(
      "get_song",
      "Get a song",
      "One song the person can see: its details, credits, key, tempo and time signature, its chart (lyrics and chords) as ChordPro, in the order it's sung, and how often each of the person's teams sang it (last 3, 6 and 12 months, ever, and when last). otherCopies: other owners' songs started from the same catalogue number, each with its own chart and files - pick the one whose owner a set or songbook belongs to.",
      z.strictObject({ songId: z.string().trim().min(1).max(100).describe("The song's id, from search_songs or get_set") }),
      async ({ songId }) => {
        const song = await this.songs.findOne(user, songId);
        const chordPro = await this.songs.exportChordPro(songId);
        const defaults = readSongDocument(song.documentJson).defaults;
        const { workId } = await this.prisma.client.songVersion.findUniqueOrThrow({ where: { id: songId }, select: { workId: true } });
        const played = await playsOf([workId]);
        const copies = await this.songs.catalogCopies(user, songId);
        return {
          id: song.id,
          title: song.title,
          alternateTitle: song.alternateTitle,
          versionName: song.versionName,
          language: song.language,
          credits: song.contributors.filter((one) => one.source).map((one) => ({ name: one.source, roles: one.roles })),
          key: defaults.key,
          tempo: defaults.tempo,
          timeSignature: defaults.timeSignature,
          capo: song.capo,
          album: song.album,
          year: song.year,
          copyright: song.copyright,
          ccli: song.ccli,
          tags: song.tags.map((tag) => tag.label),
          canEdit: song.canEdit,
          revision: readSongDocument(song.documentJson).revision,
          chordPro,
          // How often each of the person's teams sang it (any version counts), from its sets and imported plays.
          playedByTeams: played(workId),
          // The same catalogue number, other owners' (issue #1039).
          ...(copies.numbers.length > 0 && { catalogNumbers: copies.numbers.map((number) => `${number.abbreviation ?? number.catalogName} ${number.entryCode}`) }),
          ...(copies.copies.length > 0 && { otherCopies: copies.copies.map((copy) => ({ id: copy.id, owner: copy.owner.name ?? copy.owner.scope, hasWords: copy.hasWords, url: `${app}/library/${copy.id}` })) }),
          url: `${app}/library/${song.id}`,
        };
      },
    );

    tool(
      "list_songbooks",
      "List songbooks",
      "The songbooks the person can open (theirs, their teams', their organisations' and those shared with them), with how many songs each has.",
      z.strictObject({}),
      async () => {
        const songbooks = await this.songbooks.findVisibleToUser(user);
        return { songbooks: songbooks.map((songbook) => ({ id: songbook.id, name: songbook.name, songCount: songbook.songCount, access: songbook.access, url: `${app}/songbooks/${songbook.id}` })) };
      },
    );

    tool(
      "get_songbook",
      "Get a songbook's songs",
      "The songs of one songbook the person can open, with their numbers in it.",
      z.strictObject({ songbookId: z.string().trim().min(1).max(100).describe("The songbook's id, from list_songbooks") }),
      async ({ songbookId }) => {
        const [songbook, songs] = await Promise.all([this.songbooks.findOne(user, songbookId), this.songbooks.songs(user, songbookId)]);
        return { id: songbook.id, name: songbook.name, songs, url: `${app}/songbooks/${songbook.id}` };
      },
    );

    tool(
      "list_sets",
      "List sets",
      "The sets the person can open: their own, their teams', and those they're a guest of. Upcoming sets first (soonest first), then undated ones, then past ones.",
      z.strictObject({
        upcomingOnly: z.boolean().optional().describe("Only sets whose date isn't over, and undated ones"),
        limit: z.number().int().min(1).max(100).optional().describe("At most this many; defaults to 30"),
      }),
      async ({ upcomingOnly, limit }) => {
        const today = isoDate(new Date());
        const sets = (await this.sets.list(user)).filter((set) => !upcomingOnly || !set.eventDate || set.eventDate >= today).slice(0, limit ?? 30);
        return {
          sets: sets.map((set) => ({
            id: set.id,
            name: set.name,
            date: set.eventDate,
            team: set.teamName,
            organization: set.organizationName ?? undefined,
            owner: set.ownerName,
            songs: set.itemCount,
            canEdit: set.canEdit,
            isGuest: set.isGuest,
            url: `${app}/sets/${set.id}`,
          })),
        };
      },
    );

    tool(
      "get_set",
      "Get a set",
      "One set the person can open, in order: each song with the key it's played in (and transposeSteps from its own key), tempo, arrangement and notes, and the set's other items (Bible passages, text, timers, slides).",
      z.strictObject({ setId: z.string().trim().min(1).max(100).describe("The set's id, from list_sets or get_event_date") }),
      async ({ setId }) => setAnswer(await this.sets.findOne(user, setId)),
    );

    tool(
      "get_calendar",
      "Get the calendar",
      "The event dates of the person's teams between two days (by default the next 60): each with its event, time, the person's answer and part, and its set if it has one.",
      z.strictObject({
        from: dateText("from").optional().describe("The first day, YYYY-MM-DD; defaults to today"),
        to: dateText("to").optional().describe("The last day, YYYY-MM-DD; defaults to 60 days after from"),
      }),
      async ({ from, to }) => {
        const start = from ?? isoDate(new Date());
        const end = to ?? isoDate(new Date(Date.parse(`${start}T00:00:00Z`) + 60 * DAY_MS));
        return { from: start, to: end, dates: await this.availability.myDates(user.id, start, end) };
      },
    );

    tool(
      "get_event_date",
      "Get an event date",
      "One date of the person's calendar: the event, its line-up and parts, open places, answers, rehearsals and its set.",
      z.strictObject({
        eventId: z.string().trim().min(1).max(100).describe("The event's id, from get_calendar"),
        date: dateText("date").describe("The date, YYYY-MM-DD"),
      }),
      async ({ eventId, date }) => {
        const detail = await this.availability.myDate(user.id, eventId, date);
        const planner = planiverseUrl() ?? app;
        return { ...(detail as Record<string, unknown>), url: `${planner}/events/${eventId}/${date}` };
      },
    );

    tool(
      "list_tags",
      "List tags",
      "The tags songs can have (issue #37): themes (what a song is about, in groups such as Hard times or Salvation), seasons, occasions and genres, each with its English and French names and other words for it, plus the person's own and their teams' tags. These names are what create_song and update_song take. To tag a song, read its words with get_song: never tag from a title alone. Give it a theme when the chorus, or a whole verse, is about it (a word in passing isn't enough); most songs get 2 to 5, rarely more than 6. Prefer the most specific theme over a broader one that says the same. A season or an occasion only when the song is clearly for it, a genre only when it's certain.",
      z.strictObject({}),
      async () => tagList(this.prisma, this.access, user),
    );

    tool("list_bibles", "List Bibles", "The Bibles imported on this server, with what each may be used for. Their ids are for get_passage.", z.strictObject({}), async () => ({ bibles: await this.bibles.list() }));

    tool(
      "get_passage",
      "Get a Bible passage",
      "A passage of one of the server's Bibles, by reference as people write it: \"John 3:16-18\", \"Psalm 23\", \"Jean 3.16\".",
      z.strictObject({
        bibleId: z.string().trim().min(1).max(100).describe("The Bible's id, from list_bibles"),
        reference: z.string().trim().min(1).max(200).describe("The passage: book, chapter and verses"),
      }),
      async ({ bibleId, reference }) => ({ ...(await this.bibles.passage(bibleId, reference)) }) as Record<string, unknown>,
    );
    // Making and changing songs and sets (step 3), only when the person allowed it.
    if (caller.scopes.includes(AGENT_WRITE_SCOPE)) this.writes.register(server, caller);
    // Oneverse Plan (step 4): its reads, and its writes when allowed.
    this.plan.register(server, caller);
    // An organisation's calendar and, for its admins, its events and groups (issue #957).
    this.organizationTools.register(server, caller);
    // Songbook catalogues: read by everyone, tagged by server admins (issue #37).
    this.catalogTools.register(server, caller);
    // The songs teams sang (issue #1028): their imports, for those who run a team.
    this.playTools.register(server, caller);
    // Oneverse Slides (step 5), while Admin > Features keeps it to some (its routes' @Feature("slides")).
    if (caller.features.includes("slides")) this.deckTools.register(server, caller);
  }
}
