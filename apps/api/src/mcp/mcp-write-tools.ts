import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { AddSetlistItemSchema, CreateSetlistSchema, CreateSongVersionSchema, SET_TRANSITIONS, SetAutoNextSchema, UpdateSetlistItemSchema, UpdateSetlistSchema, UpdateSongVersionSchema, readSongDocument, semitonesBetween } from "@oneverse/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { PrismaService } from "../prisma/prisma.service.js";
import { songverseUrl } from "../common/utils/web-apps.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { SetlistsService } from "../setlists/setlists.service.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { songverseAccess } from "../access/songverse-access.js";
import { assertSongEditor } from "../common/guards/song-version-editor.guard.js";
import type { AgentCaller } from "./mcp-tools.js";
import { dateText, id, REMOVES, setAnswer, toolMaker, WRITES } from "./tool-kit.js";
import { currentTagIds, tagIdsFor } from "./mcp-tags.js";

/** add_to_set's deck, when Slides gives it the field. */
const deckOf = (args: object): string | undefined => ("deckId" in args && typeof args.deckId === "string" ? args.deckId : undefined);
const names = (what: string) => z.array(z.string().trim().min(1).max(200)).max(20).optional().describe(what);
const tagNames = (what: string) => z.array(z.string().trim().min(1).max(100)).max(30).optional().describe(what);
const TAGS_HINT = "Tag names from list_tags (themes, seasons, occasions, genres), in English or French";

/** What both create_song and update_song take: the song's details, its chart as ChordPro or plain text. */
const songInput = {
  chordPro: z.string().max(200_000).optional().describe("The chart: ChordPro ({title:}, [G]chords before syllables, {start_of_chorus}…), or plain text with chords on the line above the words. Replaces the whole chart on update."),
  key: z.string().trim().max(20).optional().describe("The key the chart is written in, like G, Bb or F#m"),
  tempo: z.number().int().min(20).max(400).optional().describe("Beats per minute"),
  timeSignature: z.string().trim().max(5).optional().describe("Like 4/4 or 6/8"),
  capo: z.number().int().min(0).max(11).optional().describe("Capo fret the chords are written for; 0 for none"),
  copyright: z.string().trim().max(500).optional(),
  ccli: z.string().trim().max(50).optional().describe("The song's CCLI number"),
  album: z.string().trim().max(300).optional(),
  year: z.number().int().min(1000).max(2999).optional(),
  writers: names("Who wrote words and music"),
  composers: names("Who wrote the music"),
  lyricists: names("Who wrote the words"),
  notes: z.string().max(5000).optional().describe("Notes on the song, for everyone who can open it"),
};

type SongInput = z.output<z.ZodObject<typeof songInput>>;

/** The API's own song fields, from a tool's: only those given. */
function songFields(args: SongInput) {
  return {
    ...(args.chordPro !== undefined && { content: args.chordPro }),
    ...(args.key !== undefined && { key: args.key }),
    ...(args.tempo !== undefined && { tempo: args.tempo }),
    ...(args.timeSignature !== undefined && { timeSignature: args.timeSignature }),
    ...(args.capo !== undefined && { capo: args.capo }),
    ...(args.copyright !== undefined && { copyright: args.copyright }),
    ...(args.ccli !== undefined && { ccli: args.ccli }),
    ...(args.album !== undefined && { album: args.album }),
    ...(args.year !== undefined && { year: args.year }),
    ...(args.writers !== undefined && { writers: args.writers }),
    ...(args.composers !== undefined && { composers: args.composers }),
    ...(args.lyricists !== undefined && { lyricists: args.lyricists }),
    ...(args.notes !== undefined && { notes: args.notes }),
  };
}

/**
 * The tools that make and change things (issue #751, step 3), for an agent
 * the person allowed `oneverse:write`: songs and sets, through the same
 * services as the app, with the person's rights - and the checks the
 * routes' guards make before those services (SongverseGuard,
 * SongVersionEditorGuard), which the services take as done. Nothing is deleted - a song
 * or a set stays - and a song's every change is in its history, marked
 * "via" the app (SongHistoryService, from the request's agent context).
 */
@Injectable()
export class McpWriteTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly songs: SongVersionsService,
    private readonly sets: SetlistsService,
    private readonly access: AccessPolicyService,
  ) {}

  register(server: McpServer, { user, features }: AgentCaller): void {
    const tool = toolMaker(server);
    // A deck in a set: only while Oneverse Slides is open to the person (Admin > Features).
    const decks = features.includes("slides");
    const app = songverseUrl();

    /** Semitones from the song's own key to `key`, for a set item. */
    const stepsTo = async (songId: string, key: string): Promise<number> => {
      const song = await this.prisma.client.songVersion.findUnique({ where: { id: songId }, select: { documentJson: true } });
      const own = song ? readSongDocument(song.documentJson).defaults.key : undefined;
      if (!own) throw new BadRequestException("This song has no key of its own to transpose from: give transposeSteps instead of key.");
      const steps = semitonesBetween(own, key);
      if (steps === null) throw new BadRequestException(`"${key}" isn't a key: write it like G, Bb or F#m.`);
      return steps;
    };

    tool(
      "create_song",
      "Create a song",
      "Adds a song to the person's library (or a team's or organisation's, if they may), with its chart from ChordPro or plain text. Search first (search_songs): if the song is there, use it or update it rather than making a copy. Returns its id and address.",
      z.strictObject({
        title: z.string().trim().min(1).max(300),
        artists: z.array(z.string().trim().min(1).max(200)).max(10).optional().describe("Who performs it, bands or people. Left out when it isn't known: ask, never make one up or write \"Unknown\""),
        language: z.string().trim().min(2).max(3).describe("ISO 639-1 code of its words, like en or fr"),
        teamId: id("A team to own it, from whoami (the person must be a member); left out, it's the person's own").optional(),
        organizationId: id("An organisation to own it, from whoami (its admins only); not with teamId").optional(),
        tags: tagNames(`${TAGS_HINT}. A name that isn't a tag is refused`),
        ...songInput,
      }),
      async (args) => {
        // What the route's SongverseGuard checks (issue #622).
        if (!(await songverseAccess(this.prisma.client, user)).has) throw new ForbiddenException("Turn on your Songverse, or join a team that uses it, to do this");
        const dto = CreateSongVersionSchema.parse({
          title: args.title,
          ...(args.artists && { artists: args.artists }),
          language: args.language,
          ...(args.teamId && { teamId: args.teamId }),
          ...(args.organizationId && { organizationId: args.organizationId }),
          ...songFields(args),
          ...(args.tags?.length && { tagIds: await tagIdsFor(this.prisma, this.access, user, args.tags) }),
        });
        const song = await this.songs.create(user, dto);
        return { id: song.id, title: song.title, url: `${app}/library/${song.id}` };
      },
      WRITES,
    );

    tool(
      "update_song",
      "Update a song",
      "Changes a song the person may edit (get_song's canEdit): its details, its tags, or its whole chart from ChordPro or plain text. Only what's given changes. Give the revision get_song returned, so a change someone made since isn't overwritten. Every change to its chart and details is in the song's history, where it can be undone; tags aren't, but get_song shows them.",
      z.strictObject({
        songId: id("The song's id, from search_songs or get_song"),
        revision: z.number().int().min(0).optional().describe("get_song's revision: refused if the song was saved since"),
        title: z.string().trim().min(1).max(300).optional(),
        artists: z.array(z.string().trim().min(1).max(200)).max(10).optional().describe("Replaces its artists; empty when they aren't known"),
        language: z.string().trim().min(2).max(3).optional(),
        tags: tagNames(`${TAGS_HINT}: replaces the song's tags ([] removes them). A name that isn't a tag is refused`),
        addTags: tagNames(`${TAGS_HINT}: added to the tags it has. Not with tags`),
        ...songInput,
      }),
      async (args) => {
        // What the route's SongVersionEditorGuard checks: the service trusts its caller to have.
        await assertSongEditor(this.prisma, this.access, user, args.songId);
        if (args.tags && args.addTags) throw new BadRequestException("Give tags (to replace the song's) or addTags (to add to them), not both.");
        const tagIds = args.tags
          ? await tagIdsFor(this.prisma, this.access, user, args.tags)
          : args.addTags
            ? [...new Set([...(await currentTagIds(this.prisma, this.access, user, args.songId)), ...(await tagIdsFor(this.prisma, this.access, user, args.addTags))])]
            : undefined;
        const dto = UpdateSongVersionSchema.parse({
          ...(args.revision !== undefined && { revision: args.revision }),
          ...(args.title !== undefined && { title: args.title }),
          ...(args.artists !== undefined && { artists: args.artists }),
          ...(args.language !== undefined && { language: args.language }),
          ...songFields(args),
          ...(tagIds && { tagIds }),
        });
        const song = await this.songs.update(user, args.songId, dto);
        return { id: song.id, title: song.title, revision: readSongDocument(song.documentJson).revision, url: `${app}/library/${song.id}` };
      },
      WRITES,
    );

    tool(
      "create_set",
      "Create a set",
      "Makes a new set: the person's own, a team's they're an admin of, or an organisation's (a church service everyone in it reads) whose sets they manage (whoami). Add songs with add_to_set.",
      z.strictObject({
        name: z.string().trim().max(120).optional().describe("Left out, the set goes by its date"),
        date: dateText("date").optional().describe("Its date, YYYY-MM-DD: today or later"),
        teamId: id("A team to own it (the person must be one of its admins); left out, it's the person's own").optional(),
        organizationId: id("An organisation to own it instead (its admins, or a role that manages its sets)").optional(),
        editorTeamIds: z.array(id("A team")).max(50).optional().describe("An organisation's set: the teams of it that change it"),
      }),
      async (args) => {
        const set = await this.sets.create(
          user,
          CreateSetlistSchema.parse({
            ...(args.name && { name: args.name }),
            ...(args.date && { eventDate: args.date }),
            ...(args.teamId && { teamId: args.teamId }),
            ...(args.organizationId && { organizationId: args.organizationId }),
            ...(args.editorTeamIds && { editorTeamIds: args.editorTeamIds }),
          }),
        );
        return setAnswer(await this.sets.findOne(user, set.id));
      },
      WRITES,
    );

    tool(
      "update_set",
      "Rename or move a set's date",
      "Changes a set's name or date (a set the person may edit: get_set's canEdit).",
      z.strictObject({
        setId: id("The set's id"),
        name: z.string().trim().max(120).optional().describe("Empty: the set goes by its date"),
        date: dateText("date").optional().describe("Its new date, YYYY-MM-DD"),
      }),
      async (args) => {
        await this.sets.update(user, args.setId, UpdateSetlistSchema.parse({ ...(args.name !== undefined && { name: args.name }), ...(args.date !== undefined && { eventDate: args.date }) }));
        return setAnswer(await this.sets.findOne(user, args.setId));
      },
      WRITES,
    );

    tool(
      "add_to_set",
      "Add to a set",
      `Adds a song (in a key of your choice), slides of text${decks ? ", a slide deck" : ""} or a Bible passage to a set the person may edit, at the end or after one of its items. One of songId, text${decks ? ", deckId" : ""} or passage. A personal song${decks ? " or slide deck" : ""} in a team's set needs teamAccess: ask the person whether to share it with the team or move it there.`,
      z.strictObject({
        setId: id("The set's id"),
        songId: id("A song, from search_songs").optional(),
        key: z.string().trim().max(20).optional().describe("Play the song in this key (like A or Bm); left out, in its own"),
        transposeSteps: z.number().int().min(-11).max(11).optional().describe("Or: semitones from the song's own key"),
        text: z.strictObject({ title: z.string().trim().max(120), body: z.string().max(5000).describe("Its slides: paragraphs split by a blank line") }).optional(),
        passage: z.strictObject({ bibleId: id("A Bible's id, from list_bibles"), reference: z.string().trim().min(1).max(200).describe('Like "John 3:16-18"') }).optional(),
        ...(decks ? { deckId: id("A slide deck, from list_decks").optional() } : {}),
        afterItemId: id("Right after this item of the set; left out, at the end").optional(),
        segmentId: id("Or: at the end of this segment of the set (get_set's segments)").optional(),
        teamAccess: z.enum(["share", "move"]).optional().describe(`For one of the person's own songs in a team's set: share it with the team, or move it to the team${decks ? ". For one of their own slide decks: share lets those who change the set change its slides" : ""}`),
      }),
      async (args) => {
        if (args.key !== undefined && args.transposeSteps !== undefined) throw new BadRequestException("Give key or transposeSteps, not both.");
        if ((args.key !== undefined || args.transposeSteps !== undefined) && !args.songId) throw new BadRequestException("Only a song has a key.");
        const transposeSteps = args.key !== undefined && args.songId ? await stepsTo(args.songId, args.key) : args.transposeSteps;
        const dto = AddSetlistItemSchema.parse({
          ...(args.songId && { songVersionId: args.songId }),
          ...(args.text && { text: args.text }),
          ...(args.passage && { passage: args.passage }),
          ...(deckOf(args) && { deckId: deckOf(args) }),
          ...(transposeSteps !== undefined && { transposeSteps }),
          ...(args.afterItemId && { afterItemId: args.afterItemId }),
          ...(args.segmentId && { segmentId: args.segmentId }),
          ...(args.teamAccess && { teamAccess: args.teamAccess }),
        });
        await this.sets.addItem(user, args.setId, dto);
        return setAnswer(await this.sets.findOne(user, args.setId));
      },
      WRITES,
    );

    tool(
      "update_set_item",
      "Change a set item",
      "Changes one item of a set the person may edit: a song's key, its tempo in this set, its notes, what happens after it, or how the screens move on from it by themselves.",
      z.strictObject({
        setId: id("The set's id"),
        itemId: id("The item's id, from get_set"),
        key: z.string().trim().max(20).optional().describe("Play the song in this key (like A or Bm)"),
        transposeSteps: z.number().int().min(-11).max(11).optional().describe("Or: semitones from the song's own key"),
        tempo: z.number().int().min(20).max(300).nullable().optional().describe("Its tempo in this set; null: the song's own"),
        notes: z.string().trim().max(500).nullable().optional().describe("Notes on it in this set; null clears them"),
        transition: z.enum(SET_TRANSITIONS).nullable().optional().describe("After it: STOP, NEXT (straight on), SEGUE (no gap) or TRANSITION (something played into the next)"),
        transitionNote: z.string().trim().max(200).nullable().optional().describe("For a TRANSITION: what's played into the next song"),
        autoplay: z.boolean().optional().describe("A presentation's: whether it plays by the times its slides have"),
        autoNext: SetAutoNextSchema.nullable().optional().describe("What starts the next item on the screens by itself: {when: after, seconds} once it's up, or {when: finished} (its countdown at zero, or its last slide's time over); null: someone moves on"),
      }),
      async (args) => {
        if (args.key !== undefined && args.transposeSteps !== undefined) throw new BadRequestException("Give key or transposeSteps, not both.");
        let transposeSteps = args.transposeSteps;
        if (args.key !== undefined) {
          const set = await this.sets.findOne(user, args.setId);
          const item = set.items.find((one) => one.id === args.itemId) as { song?: { id: string } | null } | undefined;
          if (!item?.song) throw new BadRequestException("Only a song of this set has a key.");
          transposeSteps = await stepsTo(item.song.id, args.key);
        }
        const dto = UpdateSetlistItemSchema.parse({
          ...(transposeSteps !== undefined && { transposeSteps }),
          ...(args.tempo !== undefined && { tempoOverride: args.tempo }),
          ...(args.notes !== undefined && { notes: args.notes }),
          ...(args.transition !== undefined && { transition: args.transition }),
          ...(args.transitionNote !== undefined && { transitionNote: args.transitionNote }),
          ...(args.autoplay !== undefined && { autoplay: args.autoplay }),
          ...(args.autoNext !== undefined && { autoNext: args.autoNext }),
        });
        await this.sets.updateItem(user, args.setId, args.itemId, dto);
        return setAnswer(await this.sets.findOne(user, args.setId));
      },
      WRITES,
    );

    tool(
      "remove_from_set",
      "Remove from a set",
      "Takes one item out of a set the person may edit. The song itself stays in the library.",
      z.strictObject({ setId: id("The set's id"), itemId: id("The item's id, from get_set") }),
      async ({ setId, itemId }) => setAnswer(await this.sets.removeItem(user, setId, itemId)),
      REMOVES,
    );

    tool(
      "add_set_segment",
      "Add a segment to a set",
      "Adds a heading to a set's running order, such as Welcome, Announcements, Worship or Message, at the end or before one of its items: what's under a heading is in that segment. A set doesn't need any. With a team, those who edit that team's sets change what's in it.",
      z.strictObject({ setId: id("The set's id"), name: z.string().trim().min(1).max(80), beforeItemId: id("Right above this item; left out, at the end").optional(), teamId: id("The team it belongs to").optional() }),
      async ({ setId, ...segment }) => {
        await this.sets.addSegment(user, setId, segment);
        return setAnswer(await this.sets.findOne(user, setId));
      },
      WRITES,
    );

    tool(
      "reorder_set",
      "Reorder a set",
      "Puts a set's items in a new order: list every item's id (from get_set) once, in the order they're played. With segments, list every segment's id too, each above what's in it; items alone keep theirs where they can.",
      z.strictObject({ setId: id("The set's id"), itemIds: z.array(z.string().trim().min(1).max(100)).min(1).max(200) }),
      async ({ setId, itemIds }) => setAnswer(await this.sets.reorder(user, setId, itemIds)),
      { ...WRITES, idempotentHint: true },
    );
  }
}
