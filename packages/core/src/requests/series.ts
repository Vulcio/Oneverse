import "../zod-config.js";
import { z } from "zod";
import { isCalendarDate } from "../calendar/index.js";
import { ENTITY_COLORS } from "../constants/index.js";
import { clearableText, optional, queryBoolean, requiredText } from "./fields.js";

/**
 * Series (issue #612): a theme some events share - a sermon series, Advent -
 * an organisation's or a team's, kept by its admins. An event date is in one
 * or none; anyone who sees a date may ask for a new one for it.
 */

/** The most series an organisation or a team keeps. */
export const SERIES_LIMIT = 200;
/** The most dates put in a series at once. */
export const SERIES_DATES_AT_ONCE = 100;

const date = (name: string) => z.string().refine(isCalendarDate, `${name} must be a date, YYYY-MM-DD`);
const name = requiredText(80).describe("Its name: Advent, The Sermon on the Mount");
const part = clearableText(80).describe("This date's own part of it: Week 2, Peace; null or \"\" clears it");

export const CreateSeriesSchema = z.strictObject({
  name,
  description: clearableText(1000),
  color: z.enum(ENTITY_COLORS).nullable().optional().describe("Its colour; left out or null: none"),
});
export type CreateSeriesRequest = z.input<typeof CreateSeriesSchema>;

/** A field left out keeps its value. */
export const UpdateSeriesSchema = z.strictObject({
  name: optional(name),
  description: clearableText(1000),
  color: z.enum(ENTITY_COLORS).nullable().optional().describe("Its colour; null: none"),
});
export type UpdateSeriesRequest = z.input<typeof UpdateSeriesSchema>;

/** One event date put in a series, or taken out (seriesId null). For an organisation's event, any of its groups' event. */
export const SetDateSeriesSchema = z.strictObject({
  seriesId: z.string().min(1).max(40).nullable().describe("The series; null takes the date out of its series"),
  part,
});
export type SetDateSeriesRequest = z.input<typeof SetDateSeriesSchema>;

/** Whether a picture (issue #947) is the whole event's, every date of it, or that date's alone. */
export const EventPictureQuerySchema = z.strictObject({ whole: queryBoolean() });
export type EventPictureQuery = z.input<typeof EventPictureQuerySchema>;

/** Several dates put in a series at once, by its admins: any dates, ahead, not only in a row. */
export const AddSeriesDatesSchema = z.strictObject({
  dates: z
    .array(z.strictObject({ eventId: z.string().min(1).max(40), date: date("dates.date") }))
    .min(1)
    .max(SERIES_DATES_AT_ONCE),
});
export type AddSeriesDatesRequest = z.input<typeof AddSeriesDatesSchema>;

/** A new series asked for one date, for the event's admins. */
export const RequestSeriesSchema = z.strictObject({
  name,
  description: clearableText(1000),
});
export type RequestSeriesRequest = z.input<typeof RequestSeriesSchema>;

/** A request answered: made (its name, description and colour as the admin has them) or declined. */
export const DecideSeriesRequestSchema = z.strictObject({
  accept: z.boolean(),
  name: optional(name),
  description: clearableText(1000),
  color: z.enum(ENTITY_COLORS).nullable().optional(),
});
export type DecideSeriesRequestRequest = z.input<typeof DecideSeriesRequestSchema>;
