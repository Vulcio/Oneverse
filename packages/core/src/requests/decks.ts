import "../zod-config.js";
import { z } from "zod";
import { DECK_LIMITS, DeckDocumentSchema } from "../slides/index.js";
import { DeckCalendarSchema } from "../slides/calendar.js";
import { optional, queryBoolean, queryInt } from "./fields.js";
import { SetlistItemPassageSchema } from "./sets.js";

/** What a deck's files are (issue #646): pictures, videos and sounds its slides show, the file they were made from, fonts that came with it, HTML presentations (issue #768), and videos' subtitles (issue #996). */
export const DECK_FILE_KINDS = ["picture", "video", "sound", "source", "font", "html", "shader", "captions"] as const;
export type DeckFileKind = (typeof DECK_FILE_KINDS)[number];

const name = z.string().trim().min(1).max(DECK_LIMITS.name);

/** A new deck (Oneverse Slides, issue #646): its own, a team's or an organisation's. */
export const CreateDeckSchema = z.strictObject({
  name,
  teamId: optional(z.string().max(40)).describe("A team to own it (its admins change it, its members show it). Omit for your own"),
  organizationId: optional(z.string().max(40)).describe("An organisation to own it: its admins change it, its members show it"),
  document: optional(DeckDocumentSchema).describe("Its slides (deck-document/v1); an empty 1920×1080 deck when left out"),
  brandId: optional(z.string().max(40)).describe("The brand kit its slides use; left out, its owner's default brand"),
});
export type CreateDeckRequest = z.input<typeof CreateDeckSchema>;

/**
 * A deck changed (issue #646). `document` carries the revision it was
 * edited from: a stale one (someone saved since) is refused with
 * DECK_CHANGED, and the saved one bumps it.
 */
export const UpdateDeckSchema = z.strictObject({
  name: optional(name),
  document: optional(DeckDocumentSchema).describe("Its slides (deck-document/v1), with the revision they were edited from"),
  brandId: z.string().max(40).nullable().optional().describe("The brand kit its slides use (issue #648); null for none"),
  archived: optional(z.boolean()).describe("true puts it away: only listed with `archived`, the sets showing it keep it; false brings it back"),
});
export type UpdateDeckRequest = z.input<typeof UpdateDeckSchema>;

export const DecksQuerySchema = z.strictObject({
  teamId: optional(z.string().max(40)).describe("Only this team's"),
  organizationId: optional(z.string().max(40)).describe("Only this organisation's"),
  mine: optional(queryBoolean()).describe("Only your own"),
  archived: optional(queryBoolean()).describe("The archived ones, rather than the others"),
});
export type DecksQuery = z.input<typeof DecksQuerySchema>;

/** A copy of a deck (issue #867), under a name of its own. */
export const DuplicateDeckSchema = z.strictObject({ name });
export type DuplicateDeckRequest = z.input<typeof DuplicateDeckSchema>;

/** Whose a deck becomes (issue #867). */
export const MoveDeckSchema = z.strictObject({
  teamId: optional(z.string().max(40)).describe("A team to own it. Omit both for your own"),
  organizationId: optional(z.string().max(40)).describe("An organisation to own it"),
});
export type MoveDeckRequest = z.input<typeof MoveDeckSchema>;

/** A deck's public link (issue #905): turned on, or the day it ends changed. */
export const DeckLinkSchema = z.strictObject({
  expiresAt: z.iso.datetime({ offset: true }).nullable().default(null).describe("When it stops working, in the future; null or left out, only when it's turned off"),
});
export type DeckLinkRequest = z.input<typeof DeckLinkSchema>;

/** A file added to a deck: a picture, video, sound, filter or font (the document then refers to it by id), or a PDF made into slides. */
export const DeckFileQuerySchema = z.strictObject({
  kind: z.enum(["picture", "video", "sound", "shader", "font", "html"]),
});

/** One of the deck's brand's logos added to its files, to put on a slide (issue #648). */
export const DeckBrandLogoSchema = z.strictObject({
  assetId: z.string().min(1).max(40).describe("The logo: one of the deck's brand's files"),
});
export type DeckBrandLogoRequest = z.input<typeof DeckBrandLogoSchema>;

/** Where free pictures are searched (issue #648): each with an API key the admin sets. */
export const FREE_PICTURE_PROVIDERS = ["pexels", "pixabay"] as const;
export type FreePictureProvider = (typeof FREE_PICTURE_PROVIDERS)[number];

/** A search for free pictures at one provider. */
export const FreePictureSearchSchema = z.strictObject({
  q: z.string().trim().min(1).max(100).describe("What to look for"),
  provider: z.enum(FREE_PICTURE_PROVIDERS).describe("Where to look"),
  page: optional(queryInt().pipe(z.number().min(1).max(50))).describe("Which page of results, from 1"),
  orientation: optional(z.enum(["landscape", "portrait", "square"])).describe("Only pictures of this shape"),
});
export type FreePictureSearchQuery = z.input<typeof FreePictureSearchSchema>;

/** A free picture found by a search, downloaded into a deck's files with its credit. */
export const DeckFreePictureSchema = z.strictObject({
  provider: z.enum(FREE_PICTURE_PROVIDERS),
  id: z.string().regex(/^\d{1,20}$/, "id must be the provider's number for the picture"),
});
export type DeckFreePictureRequest = z.input<typeof DeckFreePictureSchema>;

/** A Bible passage to put in a deck (issue #648): an imported Bible or a YouVersion version, and the verses as people write them. */
export const DeckPassageSchema = SetlistItemPassageSchema;
export type DeckPassageRequest = z.input<typeof DeckPassageSchema>;

/** A calendar being set up (issue #650): the filter alone. */
export const DeckCalendarPreviewSchema = DeckCalendarSchema;
export type DeckCalendarPreviewRequest = z.input<typeof DeckCalendarPreviewSchema>;

/** Admin's keys for the free picture providers: a key left out is kept, "" clears it. */
export const FreePictureKeysSchema = z.strictObject({
  pexelsKey: optional(z.string().trim().max(200)),
  pixabayKey: optional(z.string().trim().max(200)),
});
export type FreePictureKeysRequest = z.input<typeof FreePictureKeysSchema>;
