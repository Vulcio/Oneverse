import "../zod-config.js";
import { z } from "zod";
import { optional } from "./fields.js";

/**
 * Splitting a recording into stems with the Demucs API (issue #63): 4 parts
 * (htdemucs: vocals, drums, bass, other), 6 (htdemucs_6s: and guitar,
 * piano) or 2 (the vocals and the rest).
 */
export const STEM_SEPARATION_PARTS = ["4", "6", "2"] as const;
export type StemSeparationParts = (typeof STEM_SEPARATION_PARTS)[number];

/** POST /song-versions/:id/attachments/:attachmentId/separate */
export const StartStemSeparationSchema = z.strictObject({
  parts: z.enum(STEM_SEPARATION_PARTS).default("4"),
  /** Replace the stems of this recording's latest separation once the new ones are in (issue #175): its sections and who sees it carry over, recordings made into it move. */
  replace: optional(z.boolean()),
});
export type StartStemSeparationRequest = z.input<typeof StartStemSeparationSchema>;

/**
 * POST /song-versions/:id/attachments/:attachmentId/analyse (issue #452):
 * a separation's stems analysed again from its recording, told what someone
 * says of it - one or more of its time signature, tempo (in the time
 * signature's own note) and where bar 1 starts - the rest found around it.
 */
export const AnalyseRecordingSchema = z
  .strictObject({
    timeSignature: optional(
      z
        .string()
        .trim()
        .regex(/^(1[0-6]|[1-9])\/(2|4|8|16)$/, { message: "timeSignature must read like 4/4 or 6/8" }),
    ),
    tempo: optional(z.number().min(20).max(400)),
    firstBeat: optional(z.number().min(0).max(600)),
    /** Its sections placed again from the song's words as they are now (issue #452), replacing those on the stems. */
    sections: optional(z.literal(true)),
  })
  .refine((hints) => hints.timeSignature !== undefined || hints.tempo !== undefined || hints.firstBeat !== undefined || hints.sections !== undefined, {
    message: "Give at least one of timeSignature, tempo, firstBeat and sections",
  });
export type AnalyseRecordingRequest = z.input<typeof AnalyseRecordingSchema>;

/** What a Songverse Sonic server is used for, each turned on and allowed on its own (issue #1091). The analysis comes with the stems. */
export const SONIC_FEATURES = ["stems", "sheets"] as const;
export type SonicFeature = (typeof SONIC_FEATURES)[number];

const modelName = z.string().trim().regex(/^[a-z0-9_]{1,40}$/, "model must be a Demucs model's name, like htdemucs");

/**
 * PUT /admin/stem-separation: a field left out keeps its value; the key, a
 * secret, is never sent back - empty keeps it; null clears a field (back to
 * its env var, else the default).
 */
export const SaveStemSeparationSettingsSchema = z.strictObject({
  apiUrl: z.url({ protocol: /^https?$/, message: "apiUrl must be the Demucs API's address, http:// or https://" }).max(500).nullable().optional(),
  apiKey: optional(z.string().max(500)),
  fastModel: modelName.nullable().optional(),
  hqModel: modelName.nullable().optional(),
  hqEnabled: z.boolean().nullable().optional(),
  monthlyLimit: z.number().int().min(1).max(10_000).nullable().optional(),
  /** Teams and organisations may connect their own Songverse Sonic servers (issue #300), and those on private or local addresses. */
  ownServers: z.boolean().nullable().optional(),
  ownServersPrivate: z.boolean().nullable().optional(),
  /** What the server is used for (issue #1091), each on its own. */
  stemsEnabled: z.boolean().nullable().optional(),
  sheetsEnabled: z.boolean().nullable().optional(),
});
export type SaveStemSeparationSettingsRequest = z.input<typeof SaveStemSeparationSettingsSchema>;

/**
 * PUT /teams/:id/sonic-server and /organizations/:id/sonic-server (issue
 * #300): a team's or an organisation's own Songverse Sonic server. The
 * address and key are needed the first time; after that a field left out
 * keeps its value, an empty key keeps the saved one, and null clears a
 * model or the limit (back to the defaults, no limit).
 */
export const SaveSonicServerSchema = z.strictObject({
  apiUrl: optional(z.url({ protocol: /^https?$/, message: "apiUrl must be the Sonic server's address, http:// or https://" }).max(500)),
  apiKey: optional(z.string().max(500)),
  fastModel: modelName.nullable().optional(),
  hqModel: modelName.nullable().optional(),
  hqEnabled: optional(z.boolean()),
  /** In 30 days, for who has one of its owner's own roles that separates without a limit of its own. */
  monthlyLimit: z.number().int().min(1).max(10_000).nullable().optional(),
  /** What it's used for (issue #1091): for the rest, its songs go to the organisation's server, else the instance's. */
  stemsEnabled: optional(z.boolean()),
  sheetsEnabled: optional(z.boolean()),
});
export type SaveSonicServerRequest = z.input<typeof SaveSonicServerSchema>;
