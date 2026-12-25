import { z } from "zod";
import { DECK_CANVAS_LAYOUTS, DECK_EFFECTS, DECK_FLIGHTS, DECK_LIGHTS, DECK_SHADOWS, DECK_WIDGETS, DeckWidgetOptionsSchema } from "@oneverse/core";

/**
 * What the deck tools take of a slide (issue #860): documented for an agent,
 * and checked for good by core (compose.ts), whose words say what's wrong
 * with which element. Kept loose where core knows more than is said here.
 */

const list = (values: readonly string[]) => values.join(", ");

const element = z
  .looseObject({
    name: z.string().trim().min(1).max(120).optional().describe("Its name on the slide, like title or card: animations, groups and later changes use it; the same name on two slides pairs them for a morph"),
    id: z.string().max(60).optional().describe("Changing one: its id, when its name isn't enough"),
    kind: z.enum(["text", "shape", "button", "picture", "video", "sound", "youtube", "passage", "widget"]).optional().describe("What a new one is. button: a filled rounded shape with text centred on it"),
    x: z.number().optional().describe("Its left edge, from the slide's left"),
    y: z.number().optional().describe("Its top edge"),
    w: z.number().optional(),
    h: z.number().optional().describe("A text's can be left out: as high as its words"),
    text: z.string().max(5000).optional().describe('text, button: its words. New lines make paragraphs, "- " starts a bullet, **words** are bold'),
    paragraphs: z.array(z.unknown()).optional().describe("text, instead of text, for looks of their own: [{align, list, runs: [{text, bold, italic, underline, color, size, font, letterSpacing}]}]"),
    size: z.number().optional().describe("text: the letters' size in slide units (1080 high): titles 80 to 180, body 36 to 56"),
    color: z.string().optional().describe("text: #rrggbb or brand:<id>; left out, dark or light, whichever reads"),
    font: z.string().optional().describe("text: brand:heading, brand:body or one of list_slide_layouts' fonts"),
    bold: z.boolean().optional(),
    align: z.enum(["left", "center", "right", "justify"]).optional(),
    valign: z.enum(["top", "middle", "bottom"]).optional(),
    lineHeight: z.number().optional(),
    letterSpacing: z.number().optional(),
    shape: z.enum(["rect", "ellipse", "line", "path"]).optional().describe("shape: a path draws SVG path data (path) in a pathBox [width, height]; a line runs from its top left to its bottom right, flip h or v for the others"),
    fill: z.string().nullable().optional().describe("shape, button, text: its colour"),
    gradient: z.unknown().optional().describe("{kind: linear|radial, angle, stops: [{at: 0 to 1, color, alpha}]}"),
    stroke: z.string().nullable().optional(),
    strokeWidth: z.number().optional(),
    radius: z.number().optional().describe("Rounded corners"),
    file: z.string().optional().describe("picture, video, sound: one of the deck's files (get_deck, add_free_picture)"),
    fit: z.enum(["cover", "contain", "fill"]).optional(),
    round: z.boolean().optional().describe("picture: cut to an ellipse"),
    video: z.string().optional().describe("youtube: the video's id"),
    bible: z.unknown().optional().describe("passage: {bibleId} or {youversionId}, from list_bibles"),
    reference: z.string().optional().describe('passage: "John 3:16-17"'),
    widget: z.enum(DECK_WIDGETS).optional().describe("widget: something that keeps itself up to date, or a code to scan. next-item is what's next in the set the presentation is in"),
    options: DeckWidgetOptionsSchema.optional().describe('widget: {label: "We start in", source: "until", until: "10:30"} for a countdown to an hour, {duration: 300} for one that starts as its slide comes up, {qr: {kind: "url", url}} for a QR code, {calendar: {teamId, subTeams: true, when: "next-week"}} for a calendar of coming events (only events marked Shown on screens appear)'),
    rotate: z.number().optional().describe("Degrees, clockwise"),
    opacity: z.number().optional().describe("0 to 1"),
    shadow: z.union([z.enum(Object.keys(DECK_SHADOWS) as [string, ...string[]]), z.looseObject({}), z.null()]).optional().describe("One ready made, or {color, alpha, blur, x, y}"),
    depth: z.number().optional().describe("-1 to 1: as the view flies in, nearer things (above 0) go by faster, farther ones slower"),
    group: z.string().max(60).nullable().optional().describe("Elements with the same group name move, and are animated, as one"),
    goTo: z.string().max(120).nullable().optional().describe("Pressed, it opens this slide (its name or id; one made in the same call too)"),
    under: z.string().max(120).optional().describe('Drawn just under this element instead of on top of the rest; "": under them all'),
  })
  .describe("Something on the slide, in slide units: 1920 × 1080 unless the deck says otherwise");

const animation = z.strictObject({
  on: z.string().min(1).max(120).describe("An element's or a group's name"),
  effect: z.string().max(20).describe(Object.entries(DECK_EFFECTS).map(([kind, effects]) => `${kind}: ${list(effects)}`).join("; ")),
  kind: z.enum(Object.keys(DECK_EFFECTS) as [string, ...string[]]).optional().describe("Only needed for an effect in several kinds; left out, the first"),
  start: z.enum(["click", "with", "after"]).optional().describe("On the next click (left out), with the animation before it, or after it"),
  press: z.string().min(1).max(120).optional().describe("The element or group the presenter presses to play it (and what follows with or after it), in place of the next click. Several on the same one: each press plays the next, then the first again; an entrance then an exit opens and closes something"),
  delay: z.number().optional().describe("Seconds"),
  duration: z.number().optional().describe("Seconds; a loop's is one round"),
  direction: z.enum(["left", "right", "up", "down"]).optional().describe("fly, float, wipe: where it comes from, or goes"),
  bounce: z.boolean().optional().describe("fly, float, zoom, grow, line: settles with a bounce"),
  amount: z.number().optional().describe("spin: degrees; grow: how much bigger; count: the number it counts from; a loop: how far, 1 left out"),
  byParagraph: z.boolean().optional().describe("A text's lines one after the other"),
  to: z.tuple([z.number(), z.number()]).optional().describe("line: how far it moves, [across, down]"),
  from: z.tuple([z.number(), z.number()]).optional().describe("line: where it starts, from its place"),
});

export const placeSchema = z
  .strictObject({ x: z.number(), y: z.number(), scale: z.number().optional(), turn: z.number().optional() })
  .describe("Its middle on the canvas, counted in slides: x 1 is a slide's width to the right, y 1 a slide's height down; scale: its size there, 1 a slide; turn: degrees. Left out, the canvas layout places it");

export const backgroundSchema = z.union([z.string(), z.looseObject({})]).describe("#rrggbb, brand:<id>, or {color, gradient, file, fit} with a picture or video of the deck's files");

export const slideTexts = z
  .record(z.string().regex(/^[A-Za-z0-9-_]{1,60}$/), z.string().max(5000))
  .describe('The words for its layout\'s places, by slot: {"title": "…", "body": "First point\\nSecond point"}. New lines make paragraphs (bullets where the place is a list)');

/** What's the same when making a slide and when changing one. */
const both = {
  texts: slideTexts.optional(),
  elements: z.array(element).max(400).optional(),
  background: backgroundSchema.optional(),
  notes: z.string().max(10000).optional().describe("The speaker's notes"),
  hidden: z.boolean().optional().describe("Skipped when the deck is shown; a button's goTo still opens it"),
};
const transition = z
  .union([z.string().max(20), z.looseObject({ effect: z.string(), duration: z.number().optional(), direction: z.string().optional(), flight: z.enum(DECK_FLIGHTS).optional(), curve: z.number().optional(), lean: z.number().optional(), overlap: z.literal(true).optional() })])
  .describe("How it comes in: none, fade, push, wipe, cover, uncover, zoom, dissolve, morph (what has the same name on both slides moves from one to the other), canvas (the view flies over; flight says how, or curve, 0.3 to 3, how far it backs off, and lean, in degrees). overlap: true starts the slide's animations with it instead of once it's over. Left out: canvas in a deck laid out on one, else as the screen does");

/** A slide to make. */
export const slideSchema = z.strictObject({
  name: z.string().trim().max(120).optional().describe("What it's called in the slide list, and by goTo and copyOf"),
  topic: z.string().trim().max(120).optional().describe("The topic (section) it's in, by name; a new one is made. Left out, the one of the slide before"),
  layout: z.string().trim().max(40).optional().describe("A layout's id, from list_slide_layouts, for its places, its look and its background; title-text when there are no elements either. Elements go on top"),
  copyOf: z.string().max(120).optional().describe("Start from a copy of this slide (its name or id), then change it: with a morph transition, its things move to their new places"),
  ...both,
  remove: z.array(z.string().max(120)).max(400).optional().describe("With copyOf: elements to leave out, by name"),
  transition: transition.optional(),
  animations: z.array(animation).max(400).optional().describe("In order. Each on a click is a step of the slide"),
  place: placeSchema.optional(),
  overview: z.boolean().optional().describe("true: this slide shows the whole canvas, every topic pressed to go to it"),
  seconds: z.number().min(0).max(3600).optional().describe("Moves on by itself after this long"),
});

/** What to change of a slide. */
export const slideChanges = {
  name: z.string().trim().max(120).nullable().optional(),
  topic: z.string().trim().max(120).nullable().optional().describe("Moves it into this topic (section), by name; null: none"),
  ...both,
  elements: both.elements.describe("One whose name (or id) is on the slide already is changed, only in the fields given (null takes one away); others are added. A layout's picture place takes {name, file}"),
  remove: z.array(z.string().max(120)).max(400).optional().describe("Elements or groups to take off, by name"),
  transition: transition.nullable().optional(),
  animations: z.array(animation).max(400).nullable().optional().describe("Replaces all of its animations"),
  place: placeSchema.nullable().optional(),
  overview: z.boolean().optional(),
  seconds: z.number().min(0).max(3600).nullable().optional(),
};

export const canvasLayout = z.enum(DECK_CANVAS_LAYOUTS).describe("How its topics are laid out on one big canvas the view flies over: board (rows), journey (a winding path), center (around the first), dive (each inside the one before), timeline, branches");
export const lightSchema = z.enum(DECK_LIGHTS).describe("The slides' backgrounds by topic: bright, dark, or dusk (bright to dark and back). Words that couldn't be read on it change colour; a slide given its own background keeps it");
export const overviewsSchema = z.array(z.enum(["first", "last", "between"])).max(3).describe("Adds overview slides: at the start, the end, or between topics. Only if the person wants to see the whole canvas then");
