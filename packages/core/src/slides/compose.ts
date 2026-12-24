import type { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import { DECK_EFFECTS, DeckAnimationSchema, DeckTransitionSchema, deckAddAnimation, deckNewAnimation, deckTidyAnimations, type DeckAnimation, type DeckAnimationKind, type DeckEffect } from "./animations.js";
import { DeckPlaceSchema } from "./canvas.js";
import { DECK_FLIGHT_SECONDS } from "./fly-through.js";
import { DECK_SHADOWS, DeckBackgroundSchema, DeckElementSchema, copyDeckSlide, deckColor, deckSlideName, newDeckSlide, type DeckBackground, type DeckDocument, type DeckElement, type DeckParagraph, type DeckSlide } from "./index.js";
import { DECK_CONTRAST, deckTextContrast } from "./contrast.js";
import { contrastRatio } from "../screens/theme.js";
import { deckSlideOn } from "./light.js";
import { DECK_OUTLINE_DEFAULT_LAYOUT, DeckOutlineError, deckOutlineSlides, deckSlideWithTexts } from "./outline.js";
import { deckTidySections } from "./sections.js";
import { deckTextSize } from "./text-size.js";
import { deckFillHolder, type DeckTemplateInput } from "./templates.js";

/**
 * Slides written by hand rather than drawn (issue #860): what an AI agent
 * sends to build a deck of its own design. Things are called by names it
 * chooses ("title", "card") instead of ids: an element's name is kept on it
 * (`morph`), so it can be changed later by the same name, and pairs it with
 * the one so named on the slide before for a Morph. A mistake is a
 * DeckOutlineError, saying where it is and what was expected.
 */

/** An element: a DeckElement's own fields, and shorter ways to say some. */
export interface DeckElementDraft {
  /** Its name on the slide; an element there has it already: that one is changed. */
  name?: string;
  /** An element of the slide, by id, to change. */
  id?: string;
  /** A DeckElement's kind, or `button`: a filled shape with words on it, as one. */
  kind?: string;
  /** A text box's words: a line each, one starting "- " a bullet, **these** bold. */
  text?: string;
  /** Moves and comes in with the others so named. */
  group?: string | null;
  /** The slide it opens when pressed, by its name or id. */
  goTo?: string | null;
  shadow?: unknown;
  /** Put just under this element rather than on top of everything ("" for under them all). */
  under?: string;
  [field: string]: unknown;
}

export interface DeckAnimationDraft {
  /** The element, or the group, by its name, place or id. */
  on: string;
  effect: string;
  kind?: string;
  /** What's pressed to play it, named the same way, in place of the next click. */
  press?: string;
  [field: string]: unknown;
}

/** A slide to make, or what to change of one. `null` takes something away. */
export interface DeckSlideDraft {
  name?: string | null;
  topic?: string | null;
  layout?: string;
  /** Another slide to start from, by its name or id: everything on it, its animations too. */
  copyOf?: string;
  texts?: Record<string, string>;
  elements?: DeckElementDraft[];
  /** Elements and groups to take off, by name, place or id. */
  remove?: string[];
  background?: unknown;
  transition?: unknown;
  /** All of its animations, in order. */
  animations?: DeckAnimationDraft[] | null;
  place?: unknown;
  overview?: boolean;
  notes?: string;
  hidden?: boolean;
  seconds?: number | null;
}

/** How slides are drawn from their drafts: the deck's look, its brand's colours, and who took its pictures, by file. */
export interface DeckDraftInput extends DeckTemplateInput {
  brandColors?: Record<string, string>;
  credits?: Record<string, string>;
}

const fail = (where: string, problem: string): never => {
  throw new DeckOutlineError(`${where}: ${problem}`);
};

/** `value` as `schema` reads it, or what's wrong with it, field by field. */
function read<S extends z.ZodType>(schema: S, value: unknown, where: string): z.output<S> {
  const found = schema.safeParse(value);
  if (found.success) return found.data;
  return fail(where, found.error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; "));
}

const without = <T extends object, K extends keyof T>(one: T, ...keys: K[]): Omit<T, K> => Object.fromEntries(Object.entries(one).filter(([key]) => !keys.includes(key as K))) as Omit<T, K>;
const same = (a: string | null | undefined, b: string) => a?.trim().toLowerCase() === b.trim().toLowerCase();
/** A name as part of an id: a group's, which is only its slide's. */
const slug = (name: string) => name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "group";
const groupId = (name: string) => (name.startsWith(ID_PREFIXES.slideGroup) ? name : `${ID_PREFIXES.slideGroup}${slug(name)}`);

/** A group's name, as it was given or can be: its id without its prefix. */
export const deckGroupName = (group: string) => group.slice(ID_PREFIXES.slideGroup.length);

/** An element's name on its slide: the one it was given, its place in the layout, or its id. */
export const deckElementName = (element: Pick<DeckElement, "id" | "morph" | "slot">) => (element.morph && !element.morph.startsWith(ID_PREFIXES.slideElement) ? element.morph : (element.slot ?? element.id));

function find(slide: Pick<DeckSlide, "elements">, name: string): DeckElement | undefined {
  return slide.elements.find((one) => one.id === name) ?? slide.elements.find((one) => same(one.morph, name)) ?? slide.elements.find((one) => same(one.slot, name));
}

/** The elements a name stands for: a group's, else the one so named. */
function findAll(slide: Pick<DeckSlide, "elements">, name: string): DeckElement[] {
  const group = slide.elements.filter((one) => one.group === groupId(name));
  const one = find(slide, name);
  return group.length ? group : one ? [one] : [];
}

const known = (slide: Pick<DeckSlide, "elements">) => [...new Set([...slide.elements.map(deckElementName), ...slide.elements.flatMap((one) => (one.group ? [deckGroupName(one.group)] : []))])].join(", ") || "nothing yet";

/** Words as paragraphs: a line each, "- " a bullet, **these** bold; in the look `like` had. */
function paragraphs(text: string, align: unknown, like?: DeckParagraph): DeckParagraph[] {
  const { runs, ...look } = like ?? { runs: [] };
  const style = runs[0] ? { ...runs[0], text: "" } : null;
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      const bullet = /^\s*[-•]\s+(.*)$/.exec(line);
      const words = (bullet ? bullet[1]! : line).split(/\*\*(.+?)\*\*/g);
      return {
        ...look,
        ...(align ? { align: align as DeckParagraph["align"] } : {}),
        ...(bullet ? { list: "bullet" as const } : {}),
        runs: words.flatMap((part, index) => (part ? [{ ...style, text: part, ...(index % 2 ? { bold: true } : {}) }] : [])),
      };
    });
}

const PLAIN_INK = "#23262d";

/** An element from its draft, or `was` with what the draft says changed. Its goTo is still a name. */
function element(draft: DeckElementDraft, before: DeckElement | undefined, where: string, input: DeckDraftInput): DeckElement {
  // A layout's place for a picture or a video, filled: in its place and outline.
  const was =
    before?.kind === "shape" && before.holds && (draft.file || draft.video)
      ? deckFillHolder(before, draft.video ? { youtube: String(draft.video) } : { id: String(draft.file), kind: draft.kind === "video" ? "video" : "picture" })
      : before;
  const { name, text, group, goTo, shadow, align, ...given } = draft;
  const fields: Record<string, unknown> = without(given, "id", "under");
  const kind = was?.kind ?? draft.kind ?? (draft.file ? "picture" : text !== undefined ? "text" : draft.shape ? "shape" : undefined);
  if (!kind) return fail(where, "say its kind: text, shape, button, picture, video, sound, youtube, passage or widget");
  if (was && draft.kind && draft.kind !== was.kind) return fail(where, `it's a ${was.kind}: take it off (remove) to put a ${draft.kind} there`);
  const next: Record<string, unknown> = { ...was, ...fields, kind, id: was?.id ?? generateId(ID_PREFIXES.slideElement) };
  if (name) next.morph = name;
  if (group !== undefined) next.group = group === null ? undefined : groupId(group);
  if (goTo !== undefined) next.goTo = goTo ?? undefined;
  if (shadow !== undefined) next.shadow = typeof shadow === "string" ? (DECK_SHADOWS[shadow as keyof typeof DECK_SHADOWS] ?? fail(where, `shadow: ${Object.keys(DECK_SHADOWS).join(", ")}, or its own fields`)) : (shadow ?? undefined);
  if (kind === "text") {
    if (text !== undefined) next.paragraphs = paragraphs(text, align, was?.kind === "text" ? was.paragraphs[0] : undefined);
    else if (align !== undefined) next.paragraphs = ((next.paragraphs as DeckParagraph[] | undefined) ?? []).map((one) => ({ ...one, align }));
    next.paragraphs ??= [];
  } else if (text !== undefined) fail(where, `a ${kind} has no words: use a button, or a text box over it`);
  else if (align !== undefined) next.align = align;
  if (kind === "picture" && !next.credit && typeof next.file === "string" && input.credits?.[next.file]) next.credit = input.credits[next.file];
  // A field sent as null goes back to what it is when left out.
  for (const [key, value] of Object.entries(next)) if (value === null || value === undefined) delete next[key];
  // A text box as high as its words, when its height isn't said.
  if (kind === "text" && next.h === undefined && typeof next.w === "number") {
    const box = read(DeckElementSchema, { ...next, h: 0, goTo: undefined }, where);
    if (box.kind === "text") next.h = Math.ceil(deckTextSize(box).h);
  }
  const { goTo: to, ...rest } = next;
  const made = read(DeckElementSchema, rest, where);
  return to ? { ...made, goTo: to as string } : made;
}

/** A button's two parts: its shape, and its words over it, as a group with its name. */
function button(draft: DeckElementDraft, index: number): DeckElementDraft[] {
  const { name = `button-${index + 1}`, text = "", fill = "#ffffff", gradient, stroke, strokeWidth, radius, shadow, size, color, font, bold = true, ...others } = draft;
  const both: DeckElementDraft = without(others, "kind");
  const box = { ...both, group: both.group ?? name };
  return [
    { ...box, name: `${name} shape`, kind: "shape", shape: "rect", fill, gradient, stroke, strokeWidth, shadow, radius: radius ?? (typeof both.h === "number" ? both.h / 2 : undefined) },
    { ...box, name, kind: "text", text, align: "center", valign: "middle", size, color, font, bold },
  ];
}

/** Words whose colour wasn't said, dark where white can't be read. */
function inked(slide: DeckSlide, plain: ReadonlySet<string>, size: DeckDocument["size"], brandColors: Record<string, string>): DeckSlide {
  if (!plain.size) return slide;
  return {
    ...slide,
    elements: slide.elements.map((one) => {
      const seen = plain.has(one.id) ? deckTextContrast(slide, one, size, brandColors) : null;
      return seen && seen.ratio < DECK_CONTRAST.text && seen.under.every((under) => contrastRatio(PLAIN_INK, under) > contrastRatio("#ffffff", under)) ? ({ ...one, color: PLAIN_INK } as DeckElement) : one;
    }),
  };
}

function background(value: unknown, where: string): DeckBackground {
  if (typeof value === "string") return read(DeckBackgroundSchema, { color: value }, `${where}, background`);
  const given = value as Record<string, unknown> | null;
  return read(DeckBackgroundSchema, given?.file && !given.kind ? { ...given, kind: "picture" } : (given ?? {}), `${where}, background`);
}

/** Its animations from their drafts, in order; a loop with no start goes right after what brings its target in. */
function animated(slide: DeckSlide, drafts: DeckAnimationDraft[], where: string): DeckSlide {
  let next: DeckSlide = { ...slide, animations: [] };
  drafts.forEach(({ on, effect, kind, press, ...fields }, index) => {
    const at = `${where}, animation ${index + 1} (${effect} on "${on}")`;
    const targets = findAll(slide, on);
    if (!targets.length) return fail(at, `nothing on the slide has this name. There's ${known(slide)}`);
    const kinds = (Object.keys(DECK_EFFECTS) as DeckAnimationKind[]).filter((one) => (DECK_EFFECTS[one] as readonly string[]).includes(effect));
    if (!kinds.length || (kind && !kinds.includes(kind as DeckAnimationKind))) return fail(at, `effects are ${Object.entries(DECK_EFFECTS).map(([one, effects]) => `${one}: ${effects.join(", ")}`).join("; ")}`);
    const idOf = (found: DeckElement[]) => (found.length > 1 ? found[0]!.group! : found[0]!.id);
    const pressed = press ? findAll(slide, press) : [];
    if (press && !pressed.length) return fail(at, `nothing on the slide to press is called "${press}". There's ${known(slide)}`);
    if (press && fields.start !== undefined && fields.start !== "click") return fail(at, "press goes with start click: what follows a pressed one, with or after it, plays with it");
    const plain = deckNewAnimation(idOf(targets), (kind as DeckAnimationKind | undefined) ?? kinds[0]!, effect as DeckEffect);
    const animation: DeckAnimation = read(DeckAnimationSchema, { ...plain, ...(press ? { start: "click", press: idOf(pressed) } : {}), ...fields }, at);
    next = animation.kind === "loop" && fields.start === undefined && !press ? deckAddAnimation(next, animation) : { ...next, animations: [...next.animations!, animation] };
  });
  if (!next.animations?.length) delete next.animations;
  return next;
}

/** A slide as its draft changes it. Buttons still open slides by name (deckLinked), and its topic isn't set (withTopic). */
function drawn(was: DeckSlide, draft: DeckSlideDraft, where: string, deck: Pick<DeckDocument, "size">, input: DeckDraftInput): DeckSlide {
  let slide: DeckSlide = { ...was };
  if (draft.name !== undefined) slide.name = draft.name?.trim() || null;
  if (draft.notes !== undefined) slide.notes = draft.notes;
  if (draft.hidden !== undefined) slide.hidden = draft.hidden;
  if (draft.seconds !== undefined) slide.seconds = draft.seconds;
  if (draft.background !== undefined) slide.background = background(draft.background, where);
  if (draft.overview !== undefined) {
    if (draft.overview) slide.overview = true;
    else delete slide.overview;
  }
  if (draft.place === null) delete slide.place;
  else if (draft.place !== undefined) slide.place = read(DeckPlaceSchema, draft.place, `${where}, place`);
  if (draft.transition === null) delete slide.transition;
  else if (draft.transition !== undefined) {
    const given = typeof draft.transition === "string" ? { effect: draft.transition } : (draft.transition as Record<string, unknown>);
    slide.transition = read(DeckTransitionSchema, { ...(given.effect === "canvas" ? { duration: DECK_FLIGHT_SECONDS } : {}), ...given }, `${where}, transition`);
  }
  for (const name of draft.remove ?? []) {
    const gone = new Set(findAll(slide, name));
    if (!gone.size) fail(where, `nothing to remove is called "${name}". There's ${known(slide)}`);
    slide.elements = slide.elements.filter((one) => !gone.has(one));
  }
  if (draft.texts) {
    try {
      slide = deckSlideWithTexts(slide, draft.texts);
    } catch (error) {
      throw error instanceof DeckOutlineError ? new DeckOutlineError(`${where}: ${error.message}`) : error;
    }
  }
  const plain = new Set<string>();
  (draft.elements ?? [])
    .flatMap((one, index) => (one.kind === "button" ? button(one, index) : [one]))
    .forEach((one, index) => {
      const at = `${where}, element ${one.name ? `"${one.name}"` : (one.id ?? index + 1)}`;
      const before = one.id ? find(slide, one.id) : one.name ? find(slide, one.name) : undefined;
      if (one.id && !before) fail(at, `the slide has no such element. There's ${known(slide)}`);
      const made = element(one, before, at, input);
      if (!before && made.kind === "text" && one.color === undefined) plain.add(made.id);
      const rest = before ? slide.elements.map((other) => (other === before ? made : other)) : [...slide.elements, made];
      if (one.under === undefined) slide.elements = rest;
      else {
        const others = rest.filter((other) => other !== made);
        const over = one.under ? find({ elements: others }, one.under) : others[0];
        if (!over && one.under) fail(at, `under: nothing is called "${one.under}". There's ${known(slide)}`);
        const place = over ? others.indexOf(over) : 0;
        slide.elements = [...others.slice(0, place), made, ...others.slice(place)];
      }
    });
  slide = inked(slide, plain, deck.size, input.brandColors ?? {});
  if (draft.animations !== undefined) slide = animated(slide, draft.animations ?? [], where);
  return deckTidyAnimations(slide);
}

/** A slide of the deck by its name (or its first words) or id. */
export function deckSlideNamed(slides: DeckSlide[], name: string, where: string): DeckSlide {
  const byId = slides.find((one) => one.id === name);
  if (byId) return byId;
  const own = slides.filter((one) => same(one.name, name));
  const found = own.length ? own : slides.filter((one) => same(deckSlideName(one, ""), name));
  if (found.length === 1) return found[0]!;
  return fail(where, found.length ? `${found.length} slides are called "${name}": use the slide's id` : `no slide is called "${name}"`);
}

/** Every button's slide by its id, once all the slides are there. */
function linked(slides: DeckSlide[], made: ReadonlySet<string>): DeckSlide[] {
  return slides.map((slide) => {
    if (!made.has(slide.id)) return slide;
    const where = `Slide "${deckSlideName(slide, slide.id)}"`;
    // One opening a slide the deck no longer has does nothing, as in the editor.
    return { ...slide, elements: slide.elements.map((one) => (one.goTo && !one.goTo.startsWith(ID_PREFIXES.slide) ? { ...one, goTo: deckSlideNamed(slides, one.goTo, `${where}, "${deckElementName(one)}" goTo`).id } : one)) };
  });
}

/** The deck with a slide in the topic so named (null: in none); one it doesn't have yet is made. */
function withTopic(deck: DeckDocument, slideId: string, topic: string | null): DeckDocument {
  const name = topic?.trim();
  const sections = deck.sections ?? [];
  const had = name ? sections.find((one) => one.id === name || same(one.name, name)) : null;
  const section = had ?? (name ? { id: generateId(ID_PREFIXES.deckSection), name } : null);
  return {
    ...deck,
    ...(section && !had ? { sections: [...sections, section] } : {}),
    slides: deck.slides.map((slide) => {
      if (slide.id !== slideId) return slide;
      return section ? { ...slide, section: section.id } : without(slide, "section");
    }),
  };
}

/** The deck with drafted slides put in after `after` of its slides (all of them left out), in the topic of the one before unless they say. Gives the new ones' ids. */
export function deckWithDrafts(deck: DeckDocument, drafts: DeckSlideDraft[], input: DeckDraftInput, after = deck.slides.length): { deck: DeckDocument; ids: string[] } {
  const at = Math.min(Math.max(0, after), deck.slides.length);
  const flies = deck.canvas && (deck.slides.length === 0 || deck.slides.some((slide) => slide.transition?.effect === "canvas"));
  const made: DeckSlide[] = [];
  drafts.forEach((draft, index) => {
    const where = draft.name ? `Slide "${draft.name}"` : `Slide ${index + 1}`;
    let base: DeckSlide;
    let rest = draft;
    if (draft.copyOf) base = { ...copyDeckSlide(deckSlideNamed([...deck.slides, ...made], draft.copyOf, `${where}, copyOf`)), name: null };
    else if (draft.layout || (!draft.elements && !draft.overview)) {
      base = deckOutlineSlides([{ layout: draft.layout ?? DECK_OUTLINE_DEFAULT_LAYOUT, texts: draft.texts }], input)[0]!;
      rest = { ...draft, texts: undefined };
    } else base = newDeckSlide();
    // On the canvas, on what's behind the slide before it, unless it says or was drawn on another's.
    const before = made.at(-1) ?? deck.slides[at - 1];
    if (deck.canvas && before && draft.background === undefined && !draft.copyOf && !draft.overview) base = deckSlideOn(base, before.background, deck.size, input.brandColors);
    if (flies && at + index > 0 && draft.transition === undefined && !base.transition) base.transition = { effect: "canvas", duration: DECK_FLIGHT_SECONDS };
    made.push(drawn(base, rest, where, deck, input));
  });
  const ids = made.map((slide) => slide.id);
  let next: DeckDocument = { ...deck, slides: [...deck.slides.slice(0, at), ...made, ...deck.slides.slice(at)] };
  ids.forEach((id, index) => {
    const before = next.slides[at + index - 1]?.section;
    const topic = drafts[index]!.topic;
    next = withTopic(next, id, topic === undefined ? (before ?? null) : topic);
  });
  return { deck: { ...next, slides: linked(next.slides, new Set(ids)) }, ids };
}

/** The deck with one of its slides changed as its draft says. */
export function deckWithSlideDraft(deck: DeckDocument, slideId: string, draft: DeckSlideDraft, input: DeckDraftInput): DeckDocument {
  const number = deck.slides.findIndex((slide) => slide.id === slideId);
  const changed = drawn(deck.slides[number]!, draft, `Slide ${number + 1}`, deck, input);
  let next: DeckDocument = { ...deck, slides: deck.slides.map((slide) => (slide.id === slideId ? changed : slide)) };
  if (draft.topic !== undefined) next = deckTidySections(withTopic(next, slideId, draft.topic));
  return { ...next, slides: linked(next.slides, new Set([slideId])) };
}

/** The colours a brand's `brand:<id>` stand for on screens. */
export const deckBrandColors = (brand: { colors: { id: string; dark: string }[] } | null | undefined): Record<string, string> => Object.fromEntries((brand?.colors ?? []).map((color) => [color.id, deckColor(color.dark) ?? color.dark]));

/** Words as `text` says them, or null when they have a look it can't say (a colour, a size of their own). */
function plainText(all: DeckParagraph[]): { text: string; align?: DeckParagraph["align"] } | null {
  const align = all[0]?.align;
  const lines = all.map(({ runs, align: its, list, ...look }) => {
    if (its !== align || list === "number" || Object.values(look).some((value) => value !== undefined)) return null;
    const parts = runs.map(({ text, bold, ...style }) => (Object.values(style).some((value) => value !== undefined) || /\*\*|\n/.test(text) || (!list && /^\s*[-•]\s/.test(text)) ? null : bold ? `**${text}**` : text));
    return parts.includes(null) ? null : `${list ? "- " : ""}${parts.join("")}`;
  });
  return lines.includes(null) ? null : { text: lines.join("\n"), ...(align ? { align } : {}) };
}

/**
 * A slide as a draft says it: what an agent reads to change it, or to make
 * one like it. Names stand for ids where only one thing has them; `exact`
 * adds each element's id, and opens slides by theirs.
 */
export function deckSlideDraft(slide: DeckSlide, deck: Pick<DeckDocument, "slides" | "sections">, { exact = true }: { exact?: boolean } = {}): DeckSlideDraft {
  const names = slide.elements.map(deckElementName);
  const nameOf = (element: DeckElement) => (names.filter((name) => same(name, deckElementName(element))).length === 1 ? deckElementName(element) : element.id);
  const section = deck.sections?.find((one) => one.id === slide.section);
  return {
    ...(slide.name ? { name: slide.name } : {}),
    ...(section ? { topic: section.name } : {}),
    background: slide.background,
    ...(slide.transition ? { transition: slide.transition } : {}),
    ...(slide.place ? { place: slide.place } : {}),
    ...(slide.overview ? { overview: true } : {}),
    ...(slide.notes ? { notes: slide.notes } : {}),
    ...(slide.hidden ? { hidden: true } : {}),
    ...(slide.seconds === null ? {} : { seconds: slide.seconds }),
    elements: slide.elements.map((element) => {
      const { id, group, goTo, ...rest } = element;
      const words = element.kind === "text" ? plainText(element.paragraphs) : null;
      const opens = goTo && !exact ? deck.slides.find((one) => one.id === goTo)?.name : null;
      const draft: DeckElementDraft = { name: deckElementName(element), ...(exact ? { id } : {}), ...without(rest, "morph", "slot"), ...(group ? { group: deckGroupName(group) } : {}), ...(goTo ? { goTo: opens ?? goTo } : {}), ...words };
      if (words) delete draft.paragraphs;
      return draft;
    }),
    ...(slide.animations?.length
      ? {
          animations: slide.animations.map(({ target, press, ...animation }) => {
            const named = (id: string) => {
              const element = slide.elements.find((one) => one.id === id);
              return element ? nameOf(element) : deckGroupName(id);
            };
            return { on: named(target), ...without(animation, "id"), ...(press ? { press: named(press) } : {}) };
          }),
        }
      : {}),
  };
}
