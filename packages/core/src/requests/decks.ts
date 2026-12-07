import "../zod-config.js";
import { z } from "zod";
import { DECK_LIMITS, DeckDocumentSchema } from "../slides/index.js";
import { optional, queryBoolean } from "./fields.js";

/** What a deck's files are (issue #646): pictures and videos its slides show, and the file they were made from. */
export const DECK_FILE_KINDS = ["picture", "video", "source"] as const;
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
});
export type UpdateDeckRequest = z.input<typeof UpdateDeckSchema>;

export const DecksQuerySchema = z.strictObject({
  teamId: optional(z.string().max(40)).describe("Only this team's"),
  organizationId: optional(z.string().max(40)).describe("Only this organisation's"),
  mine: optional(queryBoolean()).describe("Only your own"),
});
export type DecksQuery = z.input<typeof DecksQuerySchema>;

/** A file added to a deck: a picture or video (the document then refers to it by id), or a PDF made into slides. */
export const DeckFileQuerySchema = z.strictObject({
  kind: z.enum(["picture", "video"]),
});

/** One of the deck's brand's logos added to its files, to put on a slide (issue #648). */
export const DeckBrandLogoSchema = z.strictObject({
  assetId: z.string().min(1).max(40).describe("The logo: one of the deck's brand's files"),
});
export type DeckBrandLogoRequest = z.input<typeof DeckBrandLogoSchema>;
