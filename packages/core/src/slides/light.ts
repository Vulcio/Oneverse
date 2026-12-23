import type { DeckBackground, DeckDocument, DeckSlide } from "./index.js";
import { DECK_CONTRAST, deckContrastFixes, deckFixContrast, deckTextContrast } from "./contrast.js";
import { contrastRatio } from "../screens/theme.js";
import { deckTopics } from "./canvas.js";

/**
 * The light of a deck's canvas (issue #859): what's behind its slides, set
 * for all of them at once. It's written on the slides' own backgrounds, so
 * each can still be changed: slides sharing one keep it still behind them as
 * the view flies, and those that differ blend.
 */
export const DECK_LIGHTS = ["bright", "dark", "dusk"] as const;
/** `bright` or `dark` all along, or `dusk`: from bright to dark and back, a topic at a time. */
export type DeckLight = (typeof DECK_LIGHTS)[number];

/** From bright to dark, muted; each takes a little of the deck's own colour. */
const TONES = ["#f4f4f1", "#d6dddd", "#4b616b", "#1c202a"] as const;
const TINTS = [0.03, 0.1, 0.25, 0.1] as const;

function mix(from: string, to: string, share: number): string {
  const part = (hex: string, at: number) => parseInt(hex.slice(1 + at * 2, 3 + at * 2), 16);
  return `#${[0, 1, 2].map((at) => Math.round(part(from, at) * (1 - share) + part(to, at) * share).toString(16).padStart(2, "0")).join("")}`;
}

/** The colour behind each of `count` topics, `tint` (the brand's main colour) felt in it. */
export function deckLightColors(light: DeckLight, count: number, tint?: string | null): string[] {
  const tones = TONES.map((tone, index) => (tint && /^#[0-9a-f]{6}$/i.test(tint) ? mix(tone, tint, TINTS[index]!) : tone));
  if (light !== "dusk") return Array.from({ length: count }, () => (light === "dark" ? tones[3]! : tones[0]!));
  return Array.from({ length: count }, (_, index) => {
    // Never between the two middle tones, where neither dark nor light words read well.
    const dark = count < 3 ? index : Math.sin((Math.PI * index) / (count - 1));
    return tones[Math.min(3, Math.round(dark * 3))]!;
  });
}

/** Words with no colour of their own become plainly dark or light, rather than a grey that only just reads. */
const INKS = ["#23262d", "#ffffff"] as const;
const isGrey = (hex: string) => {
  const parts = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return Math.max(...parts) - Math.min(...parts) < 24;
};

/** A slide on another background, the words that wouldn't be read on it made darker or lighter. Behind a picture or a video its colours are left alone: only the eye can tell. */
export function deckSlideOn(slide: DeckSlide, background: DeckBackground, size: DeckDocument["size"], brandColors: Record<string, string> = {}): DeckSlide {
  const next: DeckSlide = { ...slide, background };
  if (background.file) return next;
  return {
    ...next,
    elements: next.elements.map((element) => {
      const seen = deckTextContrast(next, element, size, brandColors);
      if (!seen || seen.ratio >= seen.needs) return element;
      const needs = Math.max(seen.needs, DECK_CONTRAST.text);
      const plain = isGrey(seen.colors[0]!) ? INKS.find((ink) => seen.under.every((under) => contrastRatio(ink, under) >= needs)) : undefined;
      const [fix] = plain ? [plain] : deckContrastFixes(seen.colors[0]!, seen.under, needs);
      return fix ? deckFixContrast(element, fix, seen.under, seen.needs, brandColors) : element;
    }),
  };
}

/** The deck with `light` behind its slides, a colour a topic (one for the whole deck when it isn't laid out by topics). An overview takes the one of the slide before it, or after it at the start. */
export function deckLit(deck: DeckDocument, light: DeckLight, brandColors: Record<string, string> = {}): DeckDocument {
  const topics = deckTopics(deck);
  const colors = deckLightColors(light, Math.max(1, topics.length), brandColors.primary ?? brandColors.accent);
  const topicOf = new Map(topics.flatMap((topic, index) => topic.slides.map((slide) => [slide.id, index] as const)));
  let last = 0;
  return onBackgrounds(deck, (slide) => ({ color: colors[(last = topicOf.get(slide.id) ?? last)]!, fit: "cover" }), brandColors);
}

/** The deck with the same background behind every slide: a colour, a gradient or a picture the view flies over. */
export function deckOnBackground(deck: DeckDocument, background: DeckBackground, brandColors: Record<string, string> = {}): DeckDocument {
  return onBackgrounds(deck, () => background, brandColors);
}

function onBackgrounds(deck: DeckDocument, of: (slide: DeckSlide) => DeckBackground, brandColors: Record<string, string>): DeckDocument {
  return { ...deck, slides: deck.slides.map((slide) => deckSlideOn(slide, of(slide), deck.size, brandColors)) };
}
