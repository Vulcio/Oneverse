import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { z } from "zod";
import {
  CreateDeckSchema,
  DECK_DEFAULT_SIZE,
  DECK_FLIGHT_SECONDS,
  DECK_FONT_CHOICES,
  DeckBackgroundSchema,
  DeckOutlineError,
  DeckPlaceSchema,
  FREE_PICTURE_PROVIDERS,
  FreePictureSearchSchema,
  UpdateDeckSchema,
  deckAddOverviews,
  deckBrandColors,
  deckLayOut,
  deckLit,
  deckOnBackground,
  deckOutlineLayouts,
  deckProblems,
  deckSlideDraft,
  deckSlideSection,
  deckSlideSteps,
  deckTemplateLook,
  deckTidySections,
  deckWithDrafts,
  deckWithSlideDraft,
  emptyDeckDocument,
  newDeckSlide,
  readDeckDocument,
  textBoxText,
  type DeckBrandView,
  type DeckDocument,
  type DeckDraftInput,
  type DeckFileView,
  type DeckSlideDraft,
  type DeckTemplateInput,
} from "@oneverse/core";
import en from "@oneverse/core/i18n/locales/en";
import fr from "@oneverse/core/i18n/locales/fr";
import type { McpServer } from "@modelcontextprotocol/server";
import { PrismaService } from "../prisma/prisma.service.js";
import { slidesUrl } from "../common/utils/web-apps.js";
import { DecksService } from "../decks/decks.service.js";
import { FreePicturesService } from "../decks/free-pictures.service.js";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import type { AgentCaller } from "./mcp-tools.js";
import { Exact } from "./compact.js";
import { backgroundSchema, canvasLayout, lightSchema, overviewsSchema, placeSchema, slideChanges, slideSchema } from "./mcp-deck-schemas.js";
import { READ_ONLY, REMOVES, WRITES, toolMaker } from "./tool-kit.js";

const id = (what: string) => z.string().trim().min(1).max(100).describe(what);
const revision = z.number().int().min(0).describe("get_deck's revision, or the last save's: refused if the deck was saved since");
const slideNumber = z.number().int().min(1);

/** The words said for an overview slide, in the person's language. */
const overviewName = (locale: string) => (locale === "fr" ? fr : en).slidesApp.canvas.overviewSlide;

/** The words a template's placeholders show (`slidesApp.templates.words`), in the person's language. */
function templateWords(locale: string): NonNullable<DeckTemplateInput["words"]> {
  const words = (locale === "fr" ? fr : en).slidesApp.templates.words as Record<string, string>;
  return (key, values) => (words[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ""));
}

/** An outline's mistake (an unknown layout or place) as a refusal in its words. */
function outlined<T>(make: () => T): T {
  try {
    return make();
  } catch (error) {
    if (error instanceof DeckOutlineError) throw new BadRequestException([error.message]);
    throw error;
  }
}

/** Who took each free picture already on the deck, by its file: used again, it's credited again. */
function credits(document: DeckDocument): Record<string, string> {
  return Object.fromEntries(document.slides.flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "picture" && element.credit ? [[element.file, element.credit]] : []))));
}

/** The light or the background given to all the slides but those that have one of their own (`kept`). */
function relit(document: DeckDocument, change: (deck: DeckDocument) => DeckDocument, kept: ReadonlySet<string>): DeckDocument {
  const own = new Map(document.slides.filter((slide) => kept.has(slide.id)).map((slide) => [slide.id, slide]));
  const next = change(document);
  return { ...next, slides: next.slides.map((slide) => own.get(slide.id) ?? slide) };
}

/**
 * Oneverse Slides' tools (issue #751, step 5; issue #860), while Admin >
 * Features keeps Slides to some (its routes' @Feature("slides")): reading
 * decks and checking them, and - with `oneverse:write` - making them, from
 * page templates (layouts) or drawn element by element, laid out on a canvas
 * and animated. What an agent sends becomes slides in core (compose.ts).
 * Saves go through DecksService, from the revision the agent read (a stale
 * one is refused, as in the editor), into the deck's history marked "via"
 * the app. No tool deletes a deck.
 */
@Injectable()
export class McpDeckTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly decks: DecksService,
    private readonly freePictures: FreePicturesService,
  ) {}

  register(server: McpServer, { user, scopes }: AgentCaller): void {
    const tool = toolMaker(server);
    const slides = slidesUrl();
    const url = (deckId: string) => (slides ? { url: `${slides}/decks/${deckId}` } : {});
    const locale = async () => (await this.prisma.client.user.findUnique({ where: { id: user.id }, select: { locale: true } }))?.locale ?? "en";
    type Deck = { id: string; name: string; document: unknown; canEdit?: boolean; brand: DeckBrandView | null; files: DeckFileView[] };

    /** A deck as get_deck gives it: its outline, each slide's places with their words, and what can be used on them. */
    const outline = (deck: Deck, document: DeckDocument) => ({
      id: deck.id,
      name: deck.name,
      revision: document.revision,
      canEdit: deck.canEdit,
      size: document.size.width === DECK_DEFAULT_SIZE.width && document.size.height === DECK_DEFAULT_SIZE.height ? undefined : document.size,
      canvas: document.canvas?.layout,
      brand: deck.brand ? new Exact({ colors: deck.brand.colors.map((one) => ({ use: `brand:${one.id}`, name: one.name, is: one.dark })), fonts: Object.keys(deck.brand.fonts).map((role) => `brand:${role}`) }) : undefined,
      files: deck.files.filter((file) => file.kind === "picture" || file.kind === "video" || file.kind === "sound").map(({ id: file, kind, filename, width, height }) => ({ file, kind, filename, width, height })),
      slides: document.slides.map((slide, index) => {
        const steps = deckSlideSteps(slide);
        return {
          number: index + 1,
          id: slide.id,
          name: slide.name,
          topic: deckSlideSection(document, slide)?.name,
          layout: slide.layout,
          overview: slide.overview,
          hidden: slide.hidden || undefined,
          transition: slide.transition?.effect,
          steps: steps > 1 ? steps : undefined,
          texts: slide.elements.flatMap((element) => (element.kind === "text" ? [{ place: element.slot ?? element.id, text: textBoxText(element.paragraphs) }] : [])),
          notes: slide.notes || undefined,
        };
      }),
      ...url(deck.id),
    });
    const deckAnswer = (deck: Deck) => outline(deck, readDeckDocument(deck.document));

    /** What may be wrong, a line each: on these slides, or in the whole deck. */
    const check = (document: DeckDocument, brand: DeckBrandView | null, only?: Iterable<string>) => deckProblems(document, deckBrandColors(brand), only && new Set(only)).map(({ slide, says }) => (slide ? `Slide ${slide}: ${says}` : says));

    /** The deck, if it's still at `revision`. */
    const current = async (deckId: string, revision: number) => {
      const deck = await this.decks.get(user, deckId);
      const document = readDeckDocument(deck.document);
      if (document.revision !== revision) throw new ConflictException({ code: "DECK_CHANGED", message: "Someone saved this deck since you read it: get_deck again to see their changes" });
      return { deck, document, brand: deck.brand };
    };
    /** Saved, and what may be wrong on the slides changed. */
    const save = async (deckId: string, document: DeckDocument, changed: Iterable<string>, name?: string) => {
      const saved = await this.decks.update(user, deckId, UpdateDeckSchema.parse({ document, ...(name && { name }) }));
      return { ...deckAnswer(saved), check: check(readDeckDocument(saved.document), saved.brand, changed) };
    };
    /** How a deck's slides are drawn: its size, its brand's look and colours, the person's language, its pictures' credits. */
    const drawing = async (document: DeckDocument, brand: DeckBrandView | null): Promise<DeckDraftInput> => ({ size: document.size, look: deckTemplateLook(brand), words: templateWords(await locale()), brandColors: deckBrandColors(brand), credits: credits(document) });
    const at = (document: DeckDocument, number: number) => {
      const slide = document.slides[number - 1];
      if (!slide) throw new BadRequestException([document.slides.length ? `slide must be between 1 and ${document.slides.length}` : "This deck has no slides yet"]);
      return slide;
    };
    /** Overviews added where they're asked for, flown to when the slides are. */
    const withOverviews = async (document: DeckDocument, where: ("first" | "last" | "between")[]) => {
      const name = overviewName(await locale());
      const make = () => {
        const { color, fit, gradient } = (document.slides[0] ?? newDeckSlide()).background;
        return newDeckSlide({ overview: true, name, background: { color, fit, ...(gradient ? { gradient } : {}) }, transition: { effect: "canvas", duration: DECK_FLIGHT_SECONDS } });
      };
      return where.reduce((deck, one) => deckAddOverviews(deck, one, make), document);
    };

    tool(
      "list_decks",
      "List slide decks",
      "The Oneverse Slides decks the person can open: their own, their teams' and their organisations'.",
      z.strictObject({
        teamId: z.string().trim().max(40).optional().describe("Only this team's"),
        organizationId: z.string().trim().max(40).optional().describe("Only this organisation's"),
        mine: z.boolean().optional().describe("Only the person's own"),
      }),
      async (query) => {
        const decks = await this.decks.list(user, query);
        return { decks: (decks as { id: string }[]).map((deck) => ({ ...deck, ...url(deck.id) })) };
      },
    );

    tool(
      "get_deck",
      "Get a slide deck",
      "One deck's outline, in order: each slide's name, topic, layout, places (by slot, or an id) with their words, and speaker notes - its canvas, its brand's colours and fonts, the files its slides can show, and the deck's revision, for the tools that change it. get_slides has everything on a slide.",
      z.strictObject({ deckId: id("The deck's id, from list_decks or get_set") }),
      async ({ deckId }) => deckAnswer(await this.decks.get(user, deckId)),
    );

    tool(
      "get_slides",
      "Get slides in full",
      "Everything on some of a deck's slides, as add_slides and update_slide take it: background, elements with their places and looks, transition, animations.",
      z.strictObject({ deckId: id("The deck's id"), slides: z.array(slideNumber).min(1).max(20).describe("Their numbers, from get_deck") }),
      async ({ deckId, slides: numbers }) => {
        const document = readDeckDocument((await this.decks.get(user, deckId)).document);
        return { revision: document.revision, size: document.size, slides: numbers.map((number) => new Exact({ number, ...deckSlideDraft(at(document, number), document) })) };
      },
    );

    tool(
      "check_deck",
      "Check a deck's slides",
      "What may be wrong in a deck, worked out without drawing it: words too long for their box or off the slide, things on top of each other at the same step, colours too close to read, words too small, buttons that open nothing, places left empty, slides overlapping on the canvas. The lengths are estimates. The tools that save already say this for the slides they changed.",
      z.strictObject({ deckId: id("The deck's id") }),
      async ({ deckId }) => {
        const deck = await this.decks.get(user, deckId);
        const found = check(readDeckDocument(deck.document), deck.brand);
        return { check: found.length ? found : ["Nothing found"], ...url(deckId) };
      },
    );

    tool(
      "list_slide_layouts",
      "List slide layouts",
      "The layouts a slide can be made from (create_deck, add_slides): each one's places for words (slot and what goes there, list: bullets) and how many picture places it has. And the fonts a text can use besides the brand's.",
      z.strictObject({}),
      async () => ({ layouts: deckOutlineLayouts(templateWords(await locale())), fonts: DECK_FONT_CHOICES }),
    );

    if (!scopes.includes(AGENT_WRITE_SCOPE)) return;

    tool(
      "create_deck",
      "Create a slide deck",
      "Makes a deck in Oneverse Slides, the person's own or a team's or organisation's they're an admin of, in its owner's brand. Each slide starts from a layout (list_slide_layouts) with words in its places, or holds elements you place yourself: text, shapes, buttons. With canvas, its topics are laid out on one big canvas and the view flies from slide to slide. Pictures go on once it's made (add_free_picture). For a long deck, make the first slides here and the rest with add_slides. The answer's check says what to put right.",
      z.strictObject({
        name: z.string().trim().min(1).max(120),
        teamId: id("A team to own it (its admins change it); left out, it's the person's own").optional(),
        organizationId: id("An organisation to own it (its admins change it); not with teamId").optional(),
        canvas: canvasLayout.optional(),
        light: lightSchema.optional(),
        overviews: overviewsSchema.optional(),
        size: z.strictObject({ width: z.number().int().min(320).max(8000), height: z.number().int().min(320).max(8000) }).optional().describe("Its slides' size; 1920 × 1080 left out"),
        slides: z.array(slideSchema).min(1).max(200),
      }),
      async ({ name, teamId, organizationId, canvas, light, overviews, size, slides: drafts }) => {
        // The brand the deck will have: its owner's default (DecksService.create picks the same).
        const brand = await this.decks.brandOf({ ownerTeamId: teamId ?? null, ownerOrganizationId: organizationId ?? null });
        const empty: DeckDocument = { ...emptyDeckDocument(size), ...(canvas && { canvas: { layout: canvas } }) };
        const input = await drawing(empty, brand);
        const { deck: made, ids } = outlined(() => deckWithDrafts(empty, drafts as DeckSlideDraft[], input));
        const kept = new Set(ids.filter((_, index) => drafts[index]!.background !== undefined));
        const lit = light ? relit(made, (deck) => deckLit(deck, light, input.brandColors), kept) : made;
        const document = overviews ? await withOverviews(lit, overviews) : lit;
        const deck = await this.decks.create(user, CreateDeckSchema.parse({ name, ...(teamId && { teamId }), ...(organizationId && { organizationId }), document }));
        return { ...deckAnswer(deck), check: check(readDeckDocument(deck.document), deck.brand) };
      },
      WRITES,
    );

    tool(
      "add_slides",
      "Add slides to a deck",
      "Adds slides to a deck the person may change (get_deck's canEdit), after one of its slides or at the end, made as create_deck's are, in the deck's brand. The answer's check says what to put right on them.",
      z.strictObject({
        deckId: id("The deck's id"),
        revision,
        slides: z.array(slideSchema).min(1).max(200),
        after: z.number().int().min(0).optional().describe("After this slide number (0: at the start); left out, at the end"),
      }),
      async ({ deckId, revision, slides: drafts, after }) => {
        const { document, brand } = await current(deckId, revision);
        const input = await drawing(document, brand);
        const { deck, ids } = outlined(() => deckWithDrafts(document, drafts as DeckSlideDraft[], input, after));
        return save(deckId, deck, ids);
      },
      WRITES,
    );

    tool(
      "update_slide",
      "Change a slide",
      "Changes one slide of a deck the person may change, only in what's given: words in its places, elements added, changed or taken off, background, transition, animations, topic, place on the canvas, notes, whether it's skipped. The deck's history keeps the save before. The answer's check says what to put right on it.",
      z.strictObject({ deckId: id("The deck's id"), revision, slide: slideNumber.describe("The slide's number, from get_deck"), ...slideChanges }),
      async ({ deckId, revision, slide: number, ...changes }) => {
        const { document, brand } = await current(deckId, revision);
        const slide = at(document, number);
        const input = await drawing(document, brand);
        return save(deckId, outlined(() => deckWithSlideDraft(document, slide.id, changes as DeckSlideDraft, input)), [slide.id]);
      },
      { ...WRITES, idempotentHint: true },
    );

    tool(
      "arrange_deck",
      "Arrange a deck",
      "Changes a deck as a whole: its name, its slides' order, its topics' names, places and covers, how they're laid out on the canvas, the light or the background behind all its slides, overview slides. Done in that order, only what's given.",
      z.strictObject({
        deckId: id("The deck's id"),
        revision,
        name: z.string().trim().min(1).max(120).optional(),
        order: z.array(slideNumber).max(500).optional().describe("Every slide's number once, in the new order"),
        topics: z
          .array(z.strictObject({ topic: z.string().trim().min(1).max(120).describe("Its name now"), name: z.string().trim().min(1).max(120).optional().describe("Its new name"), place: placeSchema.nullable().optional(), cover: backgroundSchema.nullable().optional().describe("What an overview shows in place of its slides; null: its slides") }))
          .max(200)
          .optional(),
        canvas: canvasLayout.nullable().optional().describe("Lays its topics out again, places given by hand going, and has the view fly to each slide; null: no topics on the canvas"),
        light: lightSchema.optional(),
        background: backgroundSchema.optional().describe("The same behind every slide, in place of light: the view flies over it"),
        overviews: overviewsSchema.optional(),
      }),
      async ({ deckId, revision, name, order, topics, canvas, light, background, overviews }) => {
        const { document, brand } = await current(deckId, revision);
        const colors = deckBrandColors(brand);
        let next = document;
        if (order) {
          if (order.length !== next.slides.length || new Set(order).size !== order.length) throw new BadRequestException([`order must have each of the ${next.slides.length} slides' numbers once`]);
          next = { ...next, slides: order.map((number) => at(document, number)) };
        }
        const readBackground = (value: z.output<typeof backgroundSchema>) => {
          const given = typeof value === "string" ? { color: value } : value;
          return DeckBackgroundSchema.parse(given.file && !given.kind ? { ...given, kind: "picture" } : given);
        };
        if (canvas !== undefined) {
          next = deckLayOut(next, canvas);
          if (canvas) next = { ...next, slides: next.slides.map((slide, index) => (index === 0 || slide.transition ? slide : { ...slide, transition: { effect: "canvas", duration: DECK_FLIGHT_SECONDS } })) };
        }
        for (const change of topics ?? []) {
          const named = next.sections?.filter((one) => one.id === change.topic || one.name.toLowerCase() === change.topic.toLowerCase()) ?? [];
          if (named.length !== 1) throw new BadRequestException([named.length ? `Several topics are called "${change.topic}"` : `No topic is called "${change.topic}". There's ${next.sections?.map((one) => one.name).join(", ") || "none yet: update_slide gives a slide its topic"}`]);
          const { place, cover, ...section } = named[0]!;
          const placed = change.place === undefined ? place : change.place === null ? undefined : DeckPlaceSchema.parse(change.place);
          const covered = change.cover === undefined ? cover : change.cover === null ? undefined : readBackground(change.cover);
          next = { ...next, sections: next.sections!.map((one) => (one.id === section.id ? { ...section, name: change.name ?? section.name, ...(placed && { place: placed }), ...(covered && { cover: covered }) } : one)) };
        }
        if (light) next = deckLit(next, light, colors);
        if (background !== undefined) next = deckOnBackground(next, readBackground(background), colors);
        if (overviews) next = await withOverviews(next, overviews);
        return save(deckId, next, next.slides.map((slide) => slide.id), name);
      },
      { ...WRITES, idempotentHint: true },
    );

    tool(
      "remove_slides",
      "Take slides out of a deck",
      "Takes slides out of a deck the person may change. Ask first when the person made them. The deck's history keeps the save before.",
      z.strictObject({ deckId: id("The deck's id"), revision, slides: z.array(slideNumber).min(1).max(500).describe("Their numbers, from get_deck") }),
      async ({ deckId, revision, slides: numbers }) => {
        const { document } = await current(deckId, revision);
        const gone = new Set(numbers.map((number) => at(document, number).id));
        // Buttons that opened them are what may be wrong now.
        const opening = document.slides.filter((slide) => !gone.has(slide.id) && slide.elements.some((element) => element.goTo && gone.has(element.goTo)));
        return save(deckId, deckTidySections({ ...document, slides: document.slides.filter((slide) => !gone.has(slide.id)) }), opening.map((slide) => slide.id));
      },
      REMOVES,
    );

    tool(
      "search_free_pictures",
      "Search free pictures",
      "Finds free photographs for slides at Pexels or Pixabay, whichever this server is set up for. add_free_picture puts one on a slide.",
      z.strictObject({
        query: FreePictureSearchSchema.shape.q.describe("What the picture shows, in a few English words"),
        orientation: z.enum(["landscape", "portrait", "square"]).optional(),
        provider: z.enum(FREE_PICTURE_PROVIDERS).optional(),
        page: z.number().int().min(1).max(50).optional(),
      }),
      async ({ query, orientation, provider, page }) => {
        const available = await this.freePictures.available();
        const from = provider ?? FREE_PICTURE_PROVIDERS.find((one) => available[one]);
        if (!from || !available[from]) throw new BadRequestException([`Free pictures${provider ? ` from ${provider}` : ""} aren't set up on this server: an admin adds a key in Admin`]);
        const found = await this.freePictures.search(FreePictureSearchSchema.parse({ q: query, provider: from, orientation, page }));
        return { pictures: found.pictures.map(({ id: picture, provider: at, width, height, author, alt }) => ({ id: picture, provider: at, shows: alt, width, height, author })), more: found.more };
      },
      { ...READ_ONLY, openWorldHint: true },
    );

    tool(
      "add_free_picture",
      "Put a free picture on a slide",
      "Downloads a picture search_free_pictures found into the deck and puts it on a slide, with who took it written on it: in a layout's picture place (in), in a box (x, y, w, h), or, left out, behind the whole slide. Its file can then be used again on other slides, its credit following.",
      z.strictObject({
        deckId: id("The deck's id"),
        revision,
        slide: slideNumber.describe("The slide's number, from get_deck"),
        id: z.string().regex(/^\d{1,20}$/).describe("The picture's id, from search_free_pictures"),
        provider: z.enum(FREE_PICTURE_PROVIDERS).describe("search_free_pictures' provider"),
        in: z.string().max(120).optional().describe("A picture place's or a picture's name on the slide (get_slides), taken by this one"),
        name: z.string().trim().min(1).max(120).optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        w: z.number().optional(),
        h: z.number().optional(),
        radius: z.number().optional().describe("Rounded corners"),
        round: z.boolean().optional().describe("Cut to an ellipse"),
        opacity: z.number().min(0).max(1).optional(),
        under: z.string().max(120).optional().describe('Drawn just under this element; "": under them all'),
      }),
      async ({ deckId, revision, slide: number, id: picture, provider, in: place, ...look }) => {
        const { document, brand } = await current(deckId, revision);
        const slide = at(document, number);
        const input = await drawing(document, brand);
        const box = [look.x, look.y, look.w, look.h];
        if (box.some((one) => one !== undefined) && box.some((one) => one === undefined)) throw new BadRequestException(["Give x, y, w and h together, or none of them"]);
        const whole = place === undefined && look.x === undefined;
        const draft = (file: string, credit: string): DeckSlideDraft => ({
          elements: [{ ...(place === undefined ? { kind: "picture" } : {}), ...(whole ? { x: 0, y: 0, w: document.size.width, h: document.size.height, under: "" } : {}), ...look, ...(place === undefined ? {} : { name: place }), file, credit }],
        });
        // Tried first, so nothing is downloaded for a mistake.
        if (place !== undefined && !deckSlideDraft(slide, document).elements!.some((one) => one.name?.toLowerCase() === place.toLowerCase() || one.id === place)) throw new BadRequestException([`Slide ${number} has no place called "${place}"`]);
        outlined(() => deckWithSlideDraft(document, slide.id, draft("file", "credit"), input));
        const { file, credit } = await this.decks.addFreePicture(user, deckId, provider, picture);
        return { file: file.id, credit, ...(await save(deckId, outlined(() => deckWithSlideDraft(document, slide.id, draft(file.id, credit), input)), [slide.id])) };
      },
      { ...WRITES, openWorldHint: true },
    );
  }
}
