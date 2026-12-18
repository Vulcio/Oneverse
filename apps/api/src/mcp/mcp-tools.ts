import { Injectable } from "@nestjs/common";
import { HttpException } from "@nestjs/common";
import { z } from "zod";
import { readDeckDocument, readSongDocument, textBoxText } from "@oneverse/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { planiverseUrl, slidesUrl, songverseUrl } from "../common/utils/web-apps.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { SetlistsService } from "../setlists/setlists.service.js";
import { SongbooksService } from "../songbooks/songbooks.service.js";
import { AvailabilityService } from "../team-events/availability.service.js";
import { DecksService } from "../decks/decks.service.js";
import { BiblesService } from "../scriptures/bibles.service.js";
import { UsersService } from "../users/users.service.js";
import { compact } from "./compact.js";

/** Who's asking, and through which app: the person, as the agent acts for them (issue #751). */
export interface AgentCaller {
  user: AuthenticatedUser;
  /** The OAuth client the agent signed in as ("https://claude.ai/oauth/mcp.json", or a registered id). */
  clientId: string;
}

type ToolResult = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const dateText = (name: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${name} must be a date: YYYY-MM-DD`);

function answer(value: Record<string, unknown>): ToolResult {
  const structured = compact(value) as Record<string, unknown>;
  return { content: [{ type: "text", text: JSON.stringify(structured, null, 1) }], structuredContent: structured };
}

/** A refusal or a mistake, as the person would read it in the app: the API's own words. */
function failure(error: unknown): ToolResult {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    const message = typeof body === "string" ? body : (body as { message?: unknown }).message;
    const text = Array.isArray(message) ? message.join("; ") : typeof message === "string" ? message : error.message;
    return { content: [{ type: "text", text }], isError: true };
  }
  throw error;
}

/**
 * The tools an agent gets (issue #751): few and shaped like tasks, each
 * calling the services the API's routes call, with the person's own rights,
 * so an agent can never read what they couldn't. Reading only, for now:
 * every tool needs `oneverse:read`, which the endpoint checks.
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
    private readonly decks: DecksService,
    private readonly bibles: BiblesService,
  ) {}

  register(server: McpServer, caller: AgentCaller): void {
    const { user } = caller;
    const app = songverseUrl();
    const tool = <Schema extends z.ZodObject>(name: string, title: string, description: string, input: Schema, run: (args: z.output<Schema>) => Promise<Record<string, unknown>>) =>
      server.registerTool(
        name,
        { title, description, inputSchema: input, annotations: { title, ...READ_ONLY } },
        // The SDK checks the arguments against `input` before this runs.
        (async (args: z.output<Schema>) => {
          try {
            return answer(await run(args));
          } catch (error) {
            return failure(error);
          }
        }) as never,
      );

    tool(
      "whoami",
      "Who you are",
      "The person the agent acts for: their name, their teams and organisations (with their role in each), and the Oneverse apps they can open. Start here to know which teams' songs, sets and calendars they have.",
      z.strictObject({}),
      async () => {
        const [person, memberships, apps] = await Promise.all([
          this.prisma.client.user.findUniqueOrThrow({ where: { id: user.id }, select: { id: true, displayName: true, locale: true } }),
          this.prisma.client.teamMembership.findMany({
            where: { userId: user.id },
            select: { role: true, team: { select: { id: true, name: true, usesSongverse: true, usesPlan: true, organization: { select: { id: true, name: true } } } } },
            orderBy: { team: { name: "asc" } },
          }),
          this.users.listApps(user),
        ]);
        return {
          id: person.id,
          name: person.displayName,
          language: person.locale,
          isServerAdmin: user.isGlobalAdmin,
          teams: memberships.map(({ role, team }) => ({ id: team.id, name: team.name, role, organization: team.organization, usesSongverse: team.usesSongverse, usesPlan: team.usesPlan })),
          apps: apps.filter((one) => !one.turnOn).map((one) => ({ app: one.app, url: one.url })),
        };
      },
    );

    tool(
      "search_songs",
      "Search songs",
      "Searches the songs the person can see: their own, their teams', songbooks shared with them and the catalogue. Matches titles, artists and CCLI numbers (ignoring accents and punctuation, and forgiving misspellings), or the words of the songs with inLyrics. Returns ids for get_song.",
      z.strictObject({
        query: z.string().trim().max(200).optional().describe("What to look for: a title, an artist, a CCLI number, or words of the song with inLyrics"),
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
            language: song.language,
            ccli: song.ccli,
            owner: song.ownerScope,
            sharedBy: song.sharedBy?.team?.name ?? song.sharedBy?.displayName,
            songbookReferences: song.songbookReferences,
            lyricsMatch: song.lyricsMatch,
            url: `${app}/library/${song.id}`,
          })),
        };
      },
    );

    tool(
      "get_song",
      "Get a song",
      "One song the person can see: its details, credits, key, tempo and time signature, and its chart (lyrics and chords) as ChordPro, in the order it's sung.",
      z.strictObject({ songId: z.string().trim().min(1).max(100).describe("The song's id, from search_songs or get_set") }),
      async ({ songId }) => {
        const song = await this.songs.findOne(user, songId);
        const chordPro = await this.songs.exportChordPro(songId);
        const defaults = readSongDocument(song.documentJson).defaults;
        return {
          id: song.id,
          title: song.title,
          alternateTitle: song.alternateTitle,
          versionName: song.versionName,
          language: song.language,
          credits: song.artists.filter((one) => one.source).map((one) => ({ name: one.source, roles: one.roles })),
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
          chordPro,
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
      "One set the person can open, in order: each song with its key change, tempo, arrangement and notes, and the set's other items (Bible passages, text, timers, slides).",
      z.strictObject({ setId: z.string().trim().min(1).max(100).describe("The set's id, from list_sets or get_event_date") }),
      async ({ setId }) => {
        const set = await this.sets.findOne(user, setId);
        return {
          id: set.id,
          name: set.name,
          date: set.eventDate,
          team: set.teamName,
          canEdit: set.canEdit,
          items: set.items.map((item) => {
            // Songs and the other kinds of item carry different fields.
            const one = item as Partial<Record<string, unknown>> & { song?: { id: string; title: string } | null; arrangement?: { name: string } | null };
            return {
              id: item.id,
              kind: item.kind,
              song: one.song ? { id: one.song.id, title: one.song.title } : undefined,
              transposeSteps: one.transposeSteps,
              tempo: one.tempoOverride,
              arrangement: one.arrangement?.name,
              notes: one.notes,
              text: one.text,
              passage: one.passage,
              deck: one.deck,
              timer: one.timer,
              transition: one.transition,
              transitionNote: one.transitionNote,
            };
          }),
          url: `${app}/sets/${set.id}`,
        };
      },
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
      "list_decks",
      "List slide decks",
      "The Oneverse Slides decks the person can open: their own, their teams' and their organisations'.",
      z.strictObject({
        teamId: z.string().trim().max(40).optional().describe("Only this team's"),
        organizationId: z.string().trim().max(40).optional().describe("Only this organisation's"),
        mine: z.boolean().optional().describe("Only the person's own"),
      }),
      async (query) => {
        const decks = await this.decks.list(user, query);
        const slides = slidesUrl();
        return { decks: (decks as { id: string }[]).map((deck) => ({ ...deck, ...(slides && { url: `${slides}/decks/${deck.id}` }) })) };
      },
    );

    tool(
      "get_deck",
      "Get a slide deck",
      "One deck's outline: each slide's words and speaker notes, in order.",
      z.strictObject({ deckId: z.string().trim().min(1).max(100).describe("The deck's id, from list_decks or get_set") }),
      async ({ deckId }) => {
        const deck = await this.decks.get(user, deckId);
        const document = readDeckDocument(deck.document);
        const slides = slidesUrl();
        return {
          id: deck.id,
          name: deck.name,
          slides: document.slides.map((slide, index) => ({
            number: index + 1,
            hidden: slide.hidden,
            text: slide.elements.flatMap((element) => (element.kind === "text" ? [textBoxText(element.paragraphs)] : [])).filter((text) => text.trim()),
            notes: slide.notes,
          })),
          ...(slides && { url: `${slides}/decks/${deck.id}` }),
        };
      },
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
  }
}
