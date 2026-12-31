import "../zod-config.js";
import { z } from "zod";
import { optional, queryInt } from "./fields.js";

/** GET /song-versions?sung=: the songs sung most in 12 months, those not sung in 6, or never (issue #1077). */
export const SUNG_FILTERS = ["most", "notLately", "never"] as const;
export type SungFilter = (typeof SUNG_FILTERS)[number];

/** GET /sung/statistics (issue #1077): a team's or an organisation's, over the last `months` months. */
export const SungStatisticsQuerySchema = z.strictObject({
  teamId: optional(z.string().max(64)).describe("One of your teams"),
  organizationId: optional(z.string().max(64)).describe("Or one of your organisations: what its own sets sang"),
  months: optional(queryInt().pipe(z.number().min(1).max(240))).describe("Over the last months; left out: since the record begins"),
  type: optional(z.string().max(200)).describe("Only events of this type, by its name"),
});
export type SungStatisticsQuery = z.input<typeof SungStatisticsQuerySchema>;
