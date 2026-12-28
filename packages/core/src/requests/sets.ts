import "../zod-config.js";
import { z } from "zod";
import { SET_TRANSITIONS } from "../constants/index.js";
import { DECK_LIMITS } from "../slides/limits.js";
import { SET_PHOTOS_MAX, SetMediaSchema } from "../slides/set-media.js";
import { trackLanguage, VideoTracksSchema } from "../slides/video-tracks.js";
import { clearableInt, clearableText, optional, queryBoolean, requiredText, optionalText } from "./fields.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const eventDate = z.string().regex(DATE_ONLY, "eventDate must be YYYY-MM-DD");

export const CreateSetlistSchema = z.strictObject({
  name: optional(z.string().trim().max(120)).describe("Omit to have the set shown by its date"),
  eventDate: optional(eventDate).describe("Date only (2026-10-04); today or later"),
  teamId: optional(z.string()).describe("Team to own the set (you must be one of its admins). Omit for a personal set."),
  organizationId: optional(z.string()).describe(
    "Organisation to own the set (issue #1037), a church service everyone in it reads: you must be one of its admins or have a role that manages its sets. Not with teamId.",
  ),
  editorTeamIds: optional(z.array(z.string()).max(50)).describe("An organisation's set: the teams of it that change it (their admins edit it, their members read it)"),
});
export type CreateSetlistRequest = z.input<typeof CreateSetlistSchema>;

/** Omitted fields are left unchanged; null (or an empty name) clears. */
export const UpdateSetlistSchema = z.strictObject({
  name: z.string().trim().max(120).nullable().optional(),
  eventDate: eventDate.nullable().optional(),
  teamId: z
    .string()
    .nullable()
    .optional()
    .describe("Move the set to this team (you must be one of its admins), or null to make it your personal set"),
  organizationId: optional(z.string()).describe(
    "Give the set to this organisation (issue #1037): you must manage its sets. Its team, if it had one, goes on changing it. Give it back to a team with teamId.",
  ),
  editorTeamIds: optional(z.array(z.string()).max(50)).describe("An organisation's set: the teams of it that change it, all of them (you must manage its sets)"),
});
export type UpdateSetlistRequest = z.input<typeof UpdateSetlistSchema>;

const transposeSteps = z.number().int().min(-11).max(11);

/** The longest text item's body (issue #305). */
export const SETLIST_TEXT_MAX = 5000;

/** A text item (issue #305): a title, and a body whose paragraphs (split by a blank line) are its slides. */
export const SetlistItemTextSchema = z.strictObject({
  title: z.string().trim().max(120).describe("Shown in the set and on the screens' title widgets; may be empty"),
  body: z.string().max(SETLIST_TEXT_MAX).describe("Its slides: paragraphs split by a blank line"),
});
export type SetlistItemText = z.output<typeof SetlistItemTextSchema>;

/** A stored text item's text as it's read: null when it can't be. */
export function readItemText(value: unknown): SetlistItemText | null {
  const text = SetlistItemTextSchema.safeParse(value);
  return text.success ? text.data : null;
}

/**
 * A passage item (issue #301): an imported Bible, or a YouVersion version
 * (issue #310), and the verses, as people write them ("John 3:16-18",
 * "Psaume 23,1-4") - never a copy of the text, read from the Bible or from
 * YouVersion whenever the set is.
 */
export const SetlistItemPassageSchema = z
  .strictObject({
    bibleId: optional(z.string().min(1).max(40)).describe("An imported Bible's id (GET /scriptures/bibles); give this or youversionId"),
    youversionId: optional(z.number().int().min(1).max(1_000_000)).describe("A YouVersion version's number (GET /scriptures/youversion/bibles); give this or bibleId"),
    reference: z.string().trim().min(1).max(200).describe("Chapters or verses of one book, as people write them"),
  })
  .refine((passage) => (passage.bibleId === undefined) !== (passage.youversionId === undefined), "Give one of bibleId or youversionId");
export type SetlistItemPassageRef = z.output<typeof SetlistItemPassageSchema>;

/** A stored passage item's Bible and reference: null when it can't be read. */
export function readItemPassage(value: unknown): SetlistItemPassageRef | null {
  const passage = SetlistItemPassageSchema.safeParse(value);
  return passage.success ? passage.data : null;
}

/**
 * A passage item's own screen template (issue #310): a saved one by its id,
 * or a built-in one by its id ("scripture"). The screens show the passage
 * with it, as many verses a slide as it says; the rest of the set keeps the
 * screen's own.
 */
export const SetlistItemScreenTemplateSchema = z.union([
  z.strictObject({ id: z.string().min(1).max(40).describe("A saved template's id (GET /screen-themes)") }),
  z.strictObject({ builtIn: z.string().min(1).max(40).describe('A built-in template\'s id, like "scripture"') }),
]);
export type SetlistItemScreenTemplate = z.output<typeof SetlistItemScreenTemplateSchema>;

/** A stored item's screen template as it's read: null when there's none, or it can't be. */
export function readItemScreenTemplate(value: unknown): SetlistItemScreenTemplate | null {
  const template = SetlistItemScreenTemplateSchema.safeParse(value);
  return template.success ? template.data : null;
}

/**
 * A song asked for (issue #621), by someone planning the set who can't find
 * it: enough for the music leaders to find it or add it.
 */
export const SetlistItemRequestSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  artist: optionalText(200).describe("Left out when it isn't known; a link or a note then helps find the song"),
  link: optional(z.string().trim().max(500).pipe(z.url({ protocol: /^https?$/ }))).describe("Where to hear it: a video, a streaming page"),
  note: optional(z.string().trim().max(1000)),
});
export type SetlistItemRequest = z.output<typeof SetlistItemRequestSchema>;

/** A stored request item's song as it's read: null when it can't be. */
export function readItemRequest(value: unknown): SetlistItemRequest | null {
  const request = SetlistItemRequestSchema.safeParse(value);
  return request.success ? request.data : null;
}

/** A music leader's answer to a song asked for (issue #621): the song in its place, or no. */
export const AnswerSongRequestSchema = z
  .strictObject({
    songVersionId: optional(z.string().min(1).max(40)).describe("The song that takes its place; leave out to decline it"),
    teamAccess: optional(z.enum(["share", "move"])).describe("As in POST /setlists/{id}/items, for one of your own songs in a team's set"),
    note: optional(z.string().trim().max(500)).describe("Told to who asked, mostly why it's declined"),
  });
export type AnswerSongRequestRequest = z.input<typeof AnswerSongRequestSchema>;

const mediaName = requiredText(DECK_LIMITS.name).describe("What the item is called in the set");
const SetMediaItemSchema = z.strictObject({ name: mediaName, shown: SetMediaSchema });
const ChangeSetMediaSchema = z.strictObject({
  name: mediaName.optional(),
  shown: SetMediaSchema.optional().describe("All of what's chosen for it, of the kind it is"),
  order: optional(z.array(z.string().max(40)).max(SET_PHOTOS_MAX)).describe("Its photos' or tracks' slides, in their new order"),
  removed: optional(z.array(z.string().max(40)).max(SET_PHOTOS_MAX)).describe("Photos or tracks taken out, by their slides; their files go"),
  tracks: optional(VideoTracksSchema).describe("All a video file keeps of what it's heard in and its subtitles (issue #996), by their files: a language put right, one left out taken off. New ones are sent to /setlists/{id}/items/{itemId}/media"),
});
export type ChangeSetMedia = z.output<typeof ChangeSetMediaSchema>;

/** Beside a file sent to /setlists/{id}/items/{itemId}/media. */
export const SetMediaUploadQuerySchema = z.strictObject({
  seconds: z.coerce.number().min(0).max(86_400).optional().describe("An audio file's length, as the browser sending it read it: the next track, or the next item, starts after it"),
  track: z.enum(["audio", "captions"]).optional().describe("The file goes with the item's video (issue #996): another language it's heard in, or subtitles. Else it's the item's own"),
  language: trackLanguage.optional().describe("The track's language, like fr or pt-BR; needed with `track`. Without it, that of the video's own sound"),
  name: z.string().trim().min(1).max(60).optional().describe("What tells the track from another in the same language"),
  original: queryBoolean().optional().describe("The track is the video's original language, played unless another is picked"),
}).refine((query) => !query.track || query.language, { message: "language must be given with track", path: ["language"] });
export type SetMediaUpload = z.output<typeof SetMediaUploadQuerySchema>;

export const AddSetlistItemSchema = z
  .strictObject({
    songVersionId: optional(z.string()).describe("A song (an item of kind SONG); give this, text or passage"),
    text: optional(SetlistItemTextSchema).describe("Slides of text (an item of kind TEXT, issue #305); give this, songVersionId or passage"),
    passage: optional(SetlistItemPassageSchema).describe("A Bible passage (an item of kind PASSAGE, issue #301); give this, songVersionId or text"),
    request: optional(SetlistItemRequestSchema).describe("A song asked for (an item of kind REQUEST, issue #621), its music leaders told; the set's organisation may limit them"),
    deckId: optional(z.string().min(1).max(40)).describe("A deck of slides (an item of kind DECK, issue #646) you can see"),
    media: optional(SetMediaItemSchema).describe("Photos, a video or audio without a presentation (issue #906): an item of kind DECK with slides of its own. Its files are then sent to /setlists/{id}/items/{itemId}/media; a YouTube video needs none"),
    quizId: optional(z.string().min(1).max(40)).describe("A quiz on its own (an item of kind QUIZ, issue #709) you can see, shown as a Quiz slide"),
    transposeSteps: optional(transposeSteps).describe("Semitones relative to the song's own key"),
    afterItemId: optional(z.string().min(1).max(40)).describe("Played right after this item of the set (issue #199), in its segment; at the end when left out"),
    segmentId: optional(z.string().min(1).max(40)).describe("At the end of this segment of the set (issue #887); give this or afterItemId"),
    screenTemplate: optional(SetlistItemScreenTemplateSchema).describe("A passage's screen template (issue #310); the screen's own when left out"),
    unplanned: optional(z.boolean()).describe("Only for now (issue #1025): shown from the operator's console, passed over by the set's own order, and taken out once the screens leave it"),
    teamAccess: optional(z.enum(["share", "move"])).describe(
      "One of your own personal songs in a team's set (issue #331): share it with the set's team to view, or move it to the team, then add it. Without it, such a song is refused with code SONG_NOT_SHARED. For one of your own presentations (issue #898): share it with those who change the set, for as long as it's in it, or move it to the team you run; refused with DECK_NOT_SHARED without it",
    ),
  })
  .refine((item) => [item.songVersionId, item.text, item.passage, item.request, item.deckId, item.media, item.quizId].filter((one) => one !== undefined).length === 1, "Give one of songVersionId, text, passage, request, deckId, media or quizId")
  .refine((item) => !item.unplanned || !!(item.songVersionId || item.passage || item.deckId), "Only a song, a passage or a presentation is unplanned")
  .refine((item) => !item.afterItemId || !item.segmentId, "Give afterItemId or segmentId, not both");

/** The segments a set may have, and an event type its usual ones (issue #887). */
export const SET_SEGMENTS_MAX = 40;
const segmentName = requiredText(80).describe('Its name, e.g. "Worship"');
const segmentTeam = z.string().min(1).max(40).nullable().optional().describe("Whose it is: those who edit this team's sets change what's in it, and its members see the set. Null: nobody's in particular");
export const AddSetSegmentSchema = z.strictObject({
  name: segmentName,
  teamId: segmentTeam,
  beforeItemId: optional(z.string().min(1).max(40)).describe("Starts at this item: it and those after it, down to the next segment, go in it. Left out: empty, at the end of the set"),
});
export const UpdateSetSegmentSchema = z.strictObject({ name: segmentName.optional(), teamId: segmentTeam, repeats: optional(z.boolean()).describe("After its last item, back to its first, until someone moves on (issue #895)") });
export const UsualSegmentsSchema = z.array(z.strictObject({ name: segmentName, teamId: segmentTeam })).max(SET_SEGMENTS_MAX);
export type UsualSegment = z.output<typeof UsualSegmentsSchema>[number];

/** An event type's stored usual segments: none when they can't be read. */
export function readUsualSegments(value: unknown): UsualSegment[] {
  return UsualSegmentsSchema.safeParse(value).data ?? [];
}

/** A set item's own timer (issue #269): started on the screens' stage when Live comes to it. */
export const SetlistItemTimerSchema = z.strictObject({
  kind: z.enum(["countdown", "count-up"]),
  duration: z.number().int().min(0).max(86_400).describe("A countdown's length, in seconds; 0 for a count up"),
});
export type SetlistItemTimer = z.output<typeof SetlistItemTimerSchema>;

/** A stored item timer as it's read: null when there's none, or it can't be. */
export function readItemTimer(value: unknown): SetlistItemTimer | null {
  const timer = SetlistItemTimerSchema.safeParse(value);
  return timer.success ? timer.data : null;
}

/** What starts the item after this one by itself (issue #895). */
export const SetAutoNextSchema = z.discriminatedUnion("when", [
  z.strictObject({ when: z.literal("after"), seconds: z.number().int().min(1).max(86_400).describe("Seconds since it came on the screens") }),
  z.strictObject({ when: z.literal("finished") }).describe("Its own countdown at zero, or its last slide's time over"),
]);
export type SetAutoNext = z.output<typeof SetAutoNextSchema>;

/** What starts the next item, as it's kept: null when nothing does, or it can't be read. */
export function readAutoNext(value: unknown): SetAutoNext | null {
  return SetAutoNextSchema.safeParse(value).data ?? null;
}

export const UpdateSetlistItemSchema = z.strictObject({
  songVersionId: optional(z.string()).describe("Another version of the same song"),
  transposeSteps: optional(transposeSteps),
  tempoOverride: clearableInt(20, 300).describe("Its own tempo in this set (issue #382), in the song's tempo note; null: the song's"),
  notes: z.string().trim().max(500).nullable().optional(),
  arrangementId: z.string().nullable().optional().describe("The arrangement to play; null plays the song as written"),
  transition: z.enum(SET_TRANSITIONS).nullable().optional().describe("What happens after it (issue #199); null: nothing said"),
  transitionNote: clearableText(200).describe("For a transition: what's played into the next song"),
  transitionChords: z
    .array(z.string().regex(/^[#b]?[1-7][^/\s]{0,12}(?:\/[#b]?[1-7])?$/, "transitionChords must be degrees of the next song's key, like 2m7 or 57"))
    .max(8)
    .optional()
    .describe('For a transition (issue #10): the chords played into the next song, as degrees of its key ("2m7", "57"); [] for none'),
  timer: SetlistItemTimerSchema.nullable().optional().describe("Its own timer (issue #269), started on the screens when Live comes to it; null: none"),
  autoNext: SetAutoNextSchema.nullable().optional().describe("What starts the next item by itself, while presenting (issue #895); null: someone moves on"),
  autoplay: optional(z.boolean()).describe("Whether a presentation plays by its slides' own times in this set (issue #895); refused for any other kind"),
  media: optional(ChangeSetMediaSchema).describe("A photos, video or audio item's (issue #906); refused for any other kind"),
  text: optional(SetlistItemTextSchema).describe("A text item's title and body (issue #305); refused for a song"),
  passage: optional(SetlistItemPassageSchema).describe("A passage item's Bible and reference (issue #301); refused for any other kind"),
  screenTemplate: SetlistItemScreenTemplateSchema.nullable().optional().describe("A passage item's screen template (issue #310); null: the screen's own. Refused for any other kind"),
  unplanned: optional(z.literal(false, { error: "unplanned can only be false: kept in the set" })).describe("An unplanned item kept in the set (issue #1025)"),
});
export type UpdateSetlistItemRequest = z.input<typeof UpdateSetlistItemSchema>;

/** A set's offline copy (issue #301): to keep on a device, or `for=screens`, as the screens may show it (the operator's console). */
export const SetlistOfflineQuerySchema = z.strictObject({
  for: optional(z.enum(["screens"])).describe("screens: its passages' verses where their Bible may be shown on screens, rather than kept offline"),
});

export const SetArrangementSchema = z.strictObject({
  name: requiredText(100).describe('Its name, e.g. "For Sunday 12 October"'),
});

export const ReorderSetlistItemsSchema = z.strictObject({
  itemIds: z
    .array(z.string())
    .max(500 + SET_SEGMENTS_MAX)
    .refine((ids) => new Set(ids).size === ids.length, "All itemIds's elements must be unique")
    .describe("Every item id of the set, in the new order. With its segments' ids among them (all of them, issue #887), each item goes in the segment above it; without, items keep their segments but those moved past others"),
});


/** A timer kept at hand in the operator's console (issue #358): "Sermon", a 30-minute countdown; "Service", a count up. */
export const OperatorTimerPresetSchema = z.strictObject({
  name: requiredText(40).describe("Its name, as the screens' widgets pick it"),
  kind: z.enum(["countdown", "count-up"]),
  duration: z.number().int().min(0).max(86_400).describe("A countdown's length, in seconds; 0 for a count up"),
});
export type OperatorTimerPreset = z.output<typeof OperatorTimerPresetSchema>;

/** What the operator's console keeps at hand for a team's sets, or a person's own (issue #358). Each left out keeps what's saved. */
export const OperatorPresetsSchema = z.strictObject({
  timers: z.array(OperatorTimerPresetSchema).max(12).nullable().optional().describe("Named timers, one press to start; null: the built-in ones"),
  messages: z.array(requiredText(200)).max(20).nullable().optional().describe("Quick messages to the stage; null: the built-in ones"),
});
export type OperatorPresetsRequest = z.input<typeof OperatorPresetsSchema>;

/** Stored operator presets as they're read (issue #358): null for each that's the built-in list, or can't be read. */
export function readOperatorPresets(value: unknown): { timers: OperatorTimerPreset[] | null; messages: string[] | null } {
  const stored = OperatorPresetsSchema.safeParse(value ?? {});
  return { timers: stored.success ? (stored.data.timers ?? null) : null, messages: stored.success ? (stored.data.messages ?? null) : null };
}

/** The Quick selection's songs into a set (issue #334). */
export const AddQuickSelectionSchema = z.strictObject({
  keep: optional(z.boolean()).describe("Keep the songs added in the selection; by default they leave it"),
});
