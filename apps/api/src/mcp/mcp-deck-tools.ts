import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { CreateDeckSchema, DECK_DEFAULT_SIZE, DECK_DOCUMENT_SCHEMA, DeckOutlineError, UpdateDeckSchema, deckOutlineLayouts, deckOutlineSlides, deckSlideWithTexts, deckTemplateLook, readDeckDocument, textBoxText, type DeckBrandView, type DeckDocument, type DeckSlide, type DeckTemplateInput } from "@oneverse/core";
import en from "@oneverse/core/i18n/locales/en";
import fr from "@oneverse/core/i18n/locales/fr";
import type { McpServer } from "@modelcontextprotocol/server";
import { PrismaService } from "../prisma/prisma.service.js";
import { slidesUrl } from "../common/utils/web-apps.js";
import { DecksService } from "../decks/decks.service.js";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import type { AgentCaller } from "./mcp-tools.js";
import { WRITES, toolMaker } from "./tool-kit.js";

const id = (what: string) => z.string().trim().min(1).max(100).describe(what);

/** One slide of an outline, as the tools take it. */
const outlineSlide = z.strictObject({
  layout: z.string().trim().max(40).optional().describe("A layout's id, from list_slide_layouts; title-text when left out"),
  texts: z.record(z.string().regex(/^[a-z0-9-_]{1,60}$/), z.string().max(5000)).optional().describe('The words for its places, by slot: {"title": "…", "body": "First point\\nSecond point"}. New lines make paragraphs (bullets where the place is a list)'),
  notes: z.string().max(10000).optional().describe("The speaker's notes"),
  hidden: z.boolean().optional().describe("Skipped when the deck is shown"),
});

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

/**
 * Oneverse Slides' tools (issue #751, step 5), while Admin > Features keeps
 * Slides to some (its routes' @Feature("slides")): reading decks, and - with
 * `oneverse:write` - making one from an outline, adding slides and changing
 * a slide's words, each slide drawn from the page templates (layouts) with
 * the deck's brand. Saves go through DecksService, from the revision the
 * agent read (a stale one is refused, as in the editor), into the deck's
 * history marked "via" the app.
 */
@Injectable()
export class McpDeckTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly decks: DecksService,
  ) {}

  register(server: McpServer, { user, scopes }: AgentCaller): void {
    const tool = toolMaker(server);
    const slides = slidesUrl();
    const url = (deckId: string) => (slides ? { url: `${slides}/decks/${deckId}` } : {});
    const locale = async () => (await this.prisma.client.user.findUnique({ where: { id: user.id }, select: { locale: true } }))?.locale ?? "en";

    /** A deck as get_deck gives it: its outline, each slide's places with their words. */
    const deckAnswer = (deck: { id: string; name: string; document: unknown; canEdit?: boolean }) => {
      const document = readDeckDocument(deck.document);
      return {
        id: deck.id,
        name: deck.name,
        revision: document.revision,
        canEdit: deck.canEdit,
        slides: document.slides.map((slide, index) => ({
          number: index + 1,
          layout: slide.layout,
          hidden: slide.hidden || undefined,
          texts: slide.elements.flatMap((element) => (element.kind === "text" ? [{ place: element.slot ?? element.id, text: textBoxText(element.paragraphs) }] : [])),
          notes: slide.notes || undefined,
        })),
        ...url(deck.id),
      };
    };

    /** The deck, if it's still at `revision`. */
    const current = async (deckId: string, revision: number): Promise<{ document: DeckDocument; brand: DeckBrandView | null }> => {
      const deck = await this.decks.get(user, deckId);
      const document = readDeckDocument(deck.document);
      if (document.revision !== revision) throw new ConflictException({ code: "DECK_CHANGED", message: "Someone saved this deck since you read it: get_deck again to see their changes" });
      return { document, brand: deck.brand };
    };
    const save = async (deckId: string, document: DeckDocument) => deckAnswer(await this.decks.update(user, deckId, UpdateDeckSchema.parse({ document })));
    /** How a deck's slides are drawn: its size, its brand's look, the person's language. */
    const drawing = async (size: DeckDocument["size"], brand: DeckBrandView | null): Promise<DeckTemplateInput> => ({ size, look: deckTemplateLook(brand), words: templateWords(await locale()) });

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
      "One deck's outline, in order: each slide's layout, its places (by slot, or an id) with their words, and its speaker notes - and the deck's revision, for add_slides and update_slide.",
      z.strictObject({ deckId: id("The deck's id, from list_decks or get_set") }),
      async ({ deckId }) => deckAnswer(await this.decks.get(user, deckId)),
    );

    tool(
      "list_slide_layouts",
      "List slide layouts",
      "The layouts a slide can be made from (create_deck, add_slides): each one's places for words (slot and what goes there, list: bullets) and how many picture places it leaves for the person to fill in Oneverse Slides.",
      z.strictObject({}),
      async () => ({ layouts: deckOutlineLayouts(templateWords(await locale())) }),
    );

    if (!scopes.includes(AGENT_WRITE_SCOPE)) return;

    tool(
      "create_deck",
      "Create a slide deck",
      "Makes a deck in Oneverse Slides from an outline: a slide for each entry, from one of the layouts (list_slide_layouts), with words in its places, drawn in its owner's brand. The person's own, or a team's or organisation's they're an admin of. They add pictures and polish it in Oneverse Slides.",
      z.strictObject({
        name: z.string().trim().min(1).max(120),
        teamId: id("A team to own it (its admins change it); left out, it's the person's own").optional(),
        organizationId: id("An organisation to own it (its admins change it); not with teamId").optional(),
        slides: z.array(outlineSlide).min(1).max(200),
      }),
      async ({ name, teamId, organizationId, slides: outline }) => {
        const size = DECK_DEFAULT_SIZE;
        // The brand the deck will have: its owner's default (DecksService.create picks the same).
        const input = await drawing(size, await this.decks.brandOf({ ownerTeamId: teamId ?? null, ownerOrganizationId: organizationId ?? null }));
        const document: DeckDocument = { $schema: DECK_DOCUMENT_SCHEMA, revision: 0, size: { ...size }, slides: outlined(() => deckOutlineSlides(outline, input)) };
        const deck = await this.decks.create(user, CreateDeckSchema.parse({ name, ...(teamId && { teamId }), ...(organizationId && { organizationId }), document }));
        return deckAnswer(deck);
      },
      WRITES,
    );

    tool(
      "add_slides",
      "Add slides to a deck",
      "Adds slides from an outline to a deck the person may change (get_deck's canEdit), after one of its slides or at the end, drawn in the deck's brand. Give get_deck's revision.",
      z.strictObject({
        deckId: id("The deck's id"),
        revision: z.number().int().min(0).describe("get_deck's revision: refused if the deck was saved since"),
        slides: z.array(outlineSlide).min(1).max(200),
        after: z.number().int().min(0).optional().describe("After this slide number (0: at the start); left out, at the end"),
      }),
      async ({ deckId, revision, slides: outline, after }) => {
        const { document, brand } = await current(deckId, revision);
        const input = await drawing(document.size, brand);
        const made = outlined(() => deckOutlineSlides(outline, input));
        const at = Math.min(after ?? document.slides.length, document.slides.length);
        return save(deckId, { ...document, slides: [...document.slides.slice(0, at), ...made, ...document.slides.slice(at)] });
      },
      WRITES,
    );

    tool(
      "update_slide",
      "Change a slide",
      "Changes one slide of a deck the person may change: the words in its places (by get_deck's place names), its speaker notes, or whether it's skipped. Give get_deck's revision. The deck's history keeps the save before.",
      z.strictObject({
        deckId: id("The deck's id"),
        revision: z.number().int().min(0).describe("get_deck's revision: refused if the deck was saved since"),
        slide: z.number().int().min(1).describe("The slide's number, from get_deck"),
        texts: outlineSlide.shape.texts.describe("New words for its places, by get_deck's place names; places left out keep theirs"),
        notes: z.string().max(10000).optional().describe("Replaces its speaker notes"),
        hidden: z.boolean().optional().describe("true: skipped when the deck is shown"),
      }),
      async ({ deckId, revision, slide: number, texts, notes, hidden }) => {
        const { document } = await current(deckId, revision);
        const slide = document.slides[number - 1];
        if (!slide) throw new BadRequestException([`slide must be between 1 and ${document.slides.length}`]);
        const changed: DeckSlide = { ...outlined(() => deckSlideWithTexts(slide, texts ?? {})), ...(notes !== undefined && { notes }), ...(hidden !== undefined && { hidden }) };
        return save(deckId, { ...document, slides: document.slides.map((one, index) => (index === number - 1 ? changed : one)) });
      },
      { ...WRITES, idempotentHint: true },
    );
  }
}
