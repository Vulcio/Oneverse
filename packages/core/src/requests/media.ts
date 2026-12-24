import "../zod-config.js";
import { z } from "zod";
import { MediaCropSchema, MediaFocusSchema, mediaPart } from "../slides/media-use.js";
import { COLLECTION_MAX, CollectionShownSchema } from "../slides/set-media.js";
import { optional, queryBoolean, queryInt, queryText, requiredText } from "./fields.js";

/** What Media holds (issue #910). A YouTube video is a link, never a file here. */
export const MEDIA_KINDS = ["picture", "video", "sound", "youtube"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** Which part of a collection each is in: a set takes the photos as a gallery, the sounds as a playlist, and each video by itself. */
export const COLLECTION_PARTS = { picture: "photos", video: "videos", youtube: "videos", sound: "sounds" } as const satisfies Record<MediaKind, keyof typeof COLLECTION_MAX>;
export type CollectionPart = (typeof COLLECTION_PARTS)[MediaKind];

export const MEDIA_SORTS = ["newest", "oldest", "name", "largest"] as const;
export type MediaSort = (typeof MEDIA_SORTS)[number];

/** How many days what's deleted from Media stays in its bin. */
export const MEDIA_BIN_DAYS = 30;
/** What fits in one answer. */
export const MEDIA_PAGE = 60;
/** The most added to a set's item at once: a gallery's. */
const TAKEN_MAX = 100;

/** The longest sides images can be kept at, in pixels: Full HD, 4K, or 0, as uploaded. */
export const MEDIA_SIDES = [1920, 3840, 0] as const;
export const MEDIA_DEFAULT_SIDE = 3840;
/** What a set or a presentation takes at most, whatever is chosen (MB). */
export const MEDIA_MOST_MB = { picture: 20, video: 300 } as const;

/** The limits an organisation, or the server, sets: null is the server's, or for the server the built-in ones. */
export const mediaLimitFields = {
  mediaMaxSide: z.union(MEDIA_SIDES.map((side) => z.literal(side))).nullable().optional().describe("The longest side images are kept at, in pixels (issue #910): 1920, 3840, or 0 as uploaded; larger ones are made smaller. null: the server's"),
  mediaMaxPictureMb: z.number().int().min(1).max(MEDIA_MOST_MB.picture).nullable().optional().describe("The largest image, in MB, once made smaller. null: the server's"),
  mediaMaxVideoMb: z.number().int().min(1).max(MEDIA_MOST_MB.video).nullable().optional().describe("The largest video, in MB: a larger one is refused. null: the server's"),
};

/** How a picture, a video or a sound is usually shown or played: copied into each new use, and changed there without changing it here. */
export const MediaUseSchema = z
  .strictObject({ crop: MediaCropSchema.optional(), focus: MediaFocusSchema.optional(), ...mediaPart })
  .refine((use) => use.end === undefined || use.end > (use.start ?? 0), { message: "end must be after start", path: ["end"] });
export type MediaUse = z.output<typeof MediaUseSchema>;

/** Whose: a team's, an organisation's, or one's own when both are left out. */
const owner = {
  teamId: optional(z.string().max(40)).describe("A team's. Omit both for your own"),
  organizationId: optional(z.string().max(40)).describe("An organisation's"),
};

export const MediaOwnerQuerySchema = z.strictObject(owner);
export type MediaOwnerQuery = z.input<typeof MediaOwnerQuerySchema>;

export const MediaQuerySchema = z.strictObject({
  ...owner,
  all: optional(queryBoolean()).describe("Everything you see: yours, your teams' and your organisations'"),
  kind: optional(z.enum(["picture", "video", "sound"])).describe("video: YouTube's too"),
  files: optional(queryBoolean()).describe("Only files: no YouTube videos"),
  q: optional(queryText(200)).describe("In its name"),
  unused: optional(queryBoolean()).describe("Only what no set, presentation or quiz you can see shows"),
  bin: optional(queryBoolean()).describe("What was deleted and you can bring back, rather than what's there"),
  sort: optional(z.enum(MEDIA_SORTS)).describe("newest unless said"),
  page: optional(queryInt().pipe(z.number().int().min(1).max(10_000))).describe("60 a page, from 1"),
});
export type MediaQuery = z.input<typeof MediaQuerySchema>;

export const MediaUploadQuerySchema = z.strictObject({
  ...owner,
  seconds: z.coerce.number().min(0).max(86_400).optional().describe("A video's or a sound's length, as the browser sending it read it"),
});
export type MediaUploadQuery = z.input<typeof MediaUploadQuerySchema>;

export const AddYouTubeMediaSchema = z.strictObject({
  ...owner,
  youtube: z.string().regex(/^[\w-]{6,20}$/, "youtube must be a YouTube video's ID"),
  name: requiredText(120),
});
export type AddYouTubeMediaRequest = z.input<typeof AddYouTubeMediaSchema>;

export const UpdateMediaSchema = z.strictObject({
  name: optional(requiredText(120)),
  use: MediaUseSchema.nullable().optional().describe("How it's usually shown or played; null for whole. The sets and presentations it's in don't change"),
});
export type UpdateMediaRequest = z.input<typeof UpdateMediaSchema>;

const mediaIds = z.array(z.string().min(1).max(40)).max(TAKEN_MAX);
const collected = z.array(z.string().min(1).max(40)).max(COLLECTION_MAX.photos + COLLECTION_MAX.videos + COLLECTION_MAX.sounds);

export const MediaCollectionsQuerySchema = z.strictObject({
  ...owner,
  all: optional(queryBoolean()).describe("Every one you see: yours, your teams' and your organisations'"),
  has: optional(z.enum(["photos", "videos", "sounds"] satisfies CollectionPart[])).describe("Only those with some of these"),
});
export type MediaCollectionsQuery = z.input<typeof MediaCollectionsQuerySchema>;

export const CreateMediaCollectionSchema = z.strictObject({
  ...owner,
  name: requiredText(120),
  shown: optional(CollectionShownSchema).describe("How a set shows its photos and plays its sounds, unless it's changed there"),
  mediaIds: optional(collected).describe("What it starts with, in order: photos, videos and sounds of the same owner's Media"),
});
export type CreateMediaCollectionRequest = z.input<typeof CreateMediaCollectionSchema>;

/** Changed by who else may be changing it too: what's added and taken out is said, not all that's left. */
export const UpdateMediaCollectionSchema = z.strictObject({
  name: optional(requiredText(120)),
  shown: optional(CollectionShownSchema).describe("All of it"),
  add: optional(collected).describe("Added last, in this order; one that's there already stays where it is"),
  remove: optional(collected).describe("Taken out of the collection; they stay in Media"),
  order: optional(collected).describe("The order it's now in; one left out goes last"),
});
export type UpdateMediaCollectionRequest = z.input<typeof UpdateMediaCollectionSchema>;

/** Media put in a set's own photos, video or audio item. */
export const AddSetMediaFromMediaSchema = z
  .strictObject({
    mediaIds: optional(mediaIds.min(1)).describe("In the order they go in, last; a video takes the place of the one there was"),
    collectionId: optional(z.string().min(1).max(40)).describe("Or a collection, for an item with nothing in it yet: all its photos, or all its sounds, and the item is then told when they change. For a video, with the one of its videos in mediaIds"),
  })
  .refine((asked) => asked.mediaIds ?? asked.collectionId, "Give mediaIds or collectionId");
export type AddSetMediaFromMediaRequest = z.input<typeof AddSetMediaFromMediaSchema>;

/** What to do with what changed in a collection since a set's item took it. */
export const FollowMediaCollectionSchema = z.strictObject({
  take: z.boolean().describe("true: the item gets what was added and loses what was taken out; false: it's left as it is, and not asked again until the collection changes again"),
});
export type FollowMediaCollectionRequest = z.input<typeof FollowMediaCollectionSchema>;

/** Media put in a presentation's or a quiz's files, to show on a slide or a question. */
export const FileFromMediaSchema = z.strictObject({
  mediaId: z.string().min(1).max(40).describe("A photo, a video or a sound you see in Media; a YouTube video has no file"),
});
export type FileFromMediaRequest = z.input<typeof FileFromMediaSchema>;

/** What a set's item shows, kept in Media. */
export const KeepSetMediaSchema = z.strictObject({
  slides: optional(z.array(z.string().max(40)).max(TAKEN_MAX)).describe("Only these photos or tracks, by their slides; left out, all of it"),
});
export type KeepSetMediaRequest = z.input<typeof KeepSetMediaSchema>;
