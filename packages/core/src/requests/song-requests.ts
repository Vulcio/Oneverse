import "../zod-config.js";
import { z } from "zod";
import { MetadataMatchSchema } from "../schemas/metadata.js";
import { optional, queryText, optionalText } from "./fields.js";

/**
 * Library > Requests (issue #644): a song asked for, for a team that uses
 * Songverse or an organisation. Its members fulfil it, its admins review that
 * or decline it with a reason; someone who wants the same song votes for it.
 */
export const SONG_REQUEST_STATUSES = ["OPEN", "FULFILLED", "DONE", "DECLINED"] as const;
export type SongRequestStatus = (typeof SONG_REQUEST_STATUSES)[number];

export const SONG_REQUEST_DECLINE_REASONS = ["WRONG_SONG", "NOT_SUITABLE", "ALREADY_HAVE", "OTHER"] as const;
export type SongRequestDeclineReason = (typeof SONG_REQUEST_DECLINE_REASONS)[number];

/** Who a request is for: a team that uses Songverse, or an organisation. */
const target = {
  teamId: optional(z.string().min(1).max(40)).describe("The team it's for (one that uses Songverse); give this or organizationId"),
  organizationId: optional(z.string().min(1).max(40)).describe("The organisation it's for; give this or teamId"),
};

export const CreateSongRequestSchema = z
  .strictObject({
    ...target,
    title: z.string().trim().min(1).max(200),
    artist: optionalText(200).describe("Left out when it isn't known; a link or a note then helps find the song"),
    match: optional(MetadataMatchSchema).describe("The song picked at the metadata providers (GET /metadata/search), to make sure it's the right one; leave out to ask by name"),
    link: optional(z.string().trim().max(500).pipe(z.url({ protocol: /^https?$/ }))).describe("Where to hear it: a video, a streaming page"),
    note: optional(z.string().trim().max(1000)),
  })
  .refine((body) => !!body.teamId !== !!body.organizationId, { message: "Give teamId or organizationId, not both" });
export type CreateSongRequestRequest = z.input<typeof CreateSongRequestSchema>;

export const ListSongRequestsQuerySchema = z.strictObject({
  status: optional(z.enum(["open", "done", "declined"])).describe("Open (asked or waiting for review, the default), done or declined"),
  for: optional(queryText(60)).describe('"team:<id>" or "organization:<id>"; left out, every team and organisation one sees requests of'),
});
export type ListSongRequestsQuery = z.input<typeof ListSongRequestsQuerySchema>;

/** A member's answer: the song that fulfils it, made for it or already there. */
export const FulfilSongRequestSchema = z.strictObject({
  songVersionId: z.string().min(1).max(40),
});
export type FulfilSongRequestRequest = z.input<typeof FulfilSongRequestSchema>;

/** An admin's review of a fulfilled request: the song confirmed, or sent back with a note. */
export const ReviewSongRequestSchema = z.strictObject({
  accept: z.boolean(),
  note: optional(z.string().trim().max(500)),
});
export type ReviewSongRequestRequest = z.input<typeof ReviewSongRequestSchema>;

/** An admin declines a request, always with a reason. */
export const DeclineSongRequestSchema = z
  .strictObject({
    reason: z.enum(SONG_REQUEST_DECLINE_REASONS),
    note: optional(z.string().trim().max(500)),
  })
  .refine((body) => body.reason !== "OTHER" || !!body.note, { message: "note must not be empty when the reason is OTHER", path: ["note"] });
export type DeclineSongRequestRequest = z.input<typeof DeclineSongRequestSchema>;
