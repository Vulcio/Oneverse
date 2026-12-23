import { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import type { DeckElement, DeckSlide } from "./index.js";

/**
 * A slide's transition and its elements' animations (Oneverse Slides, issue
 * #652, docs/deck-document-v1.md). Our own model, which PowerPoint's are read
 * into and the editor makes: a slide comes in with its `transition`, then its
 * `animations` play in order, each starting on a click, with the one before
 * or after it. The clicks cut the slide into steps: step 0 is the slide as it
 * arrives (and what plays by itself then), each click the next one. Times are
 * in seconds.
 */

/** Where an effect comes from or goes to. */
export const DeckDirectionSchema = z.enum(["left", "right", "up", "down"]);
export type DeckDirection = z.infer<typeof DeckDirectionSchema>;

/** How a slide comes in. Left out: as the screen's template says (a fade, or a cut). */
export const DeckTransitionSchema = z.strictObject({
  /** `morph`: what's on both slides moves, turns and changes size from one to the other, the rest fades (PowerPoint's Morph, see morph.ts). */
  /** `dissolve`: the new slide shows in small squares, at random (PowerPoint's Dissolve). */
  /** `canvas`: the slides are on one map, and the view flies from the one before to this one (issue #831, canvas.ts). */
  effect: z.enum(["none", "fade", "push", "wipe", "cover", "uncover", "zoom", "dissolve", "morph", "canvas"]),
  /** Where it comes in from (push, wipe, cover, uncover); left out, from the right. */
  direction: DeckDirectionSchema.optional(),
  duration: z.number().min(0).max(10).default(0.7),
});
export type DeckTransition = z.infer<typeof DeckTransitionSchema>;

/** The effects of each kind of animation. */
export const DECK_EFFECTS = {
  entrance: ["appear", "fade", "fly", "float", "wipe", "zoom", "grow"],
  emphasis: ["pulse", "spin", "grow", "teeter"],
  exit: ["disappear", "fade", "fly", "float", "wipe", "zoom", "shrink"],
  path: ["line"],
} as const;
export type DeckAnimationKind = keyof typeof DECK_EFFECTS;
export type DeckEffect = (typeof DECK_EFFECTS)[DeckAnimationKind][number];
const ALL_EFFECTS = [...new Set(Object.values(DECK_EFFECTS).flat())] as [DeckEffect, ...DeckEffect[]];

/** What starts an animation: a click (the next step), the one before it starting, or the one before it ending. */
export const DeckAnimationStartSchema = z.enum(["click", "with", "after"]);
export type DeckAnimationStart = z.infer<typeof DeckAnimationStartSchema>;

const animationId = z.string().regex(new RegExp(`^${ID_PREFIXES.deckAnimation}[a-z0-9_-]{1,40}$`), `an id starting ${ID_PREFIXES.deckAnimation}`);
const targetId = z.string().regex(new RegExp(`^(${ID_PREFIXES.slideElement}|${ID_PREFIXES.slideGroup})[a-z0-9_-]{1,40}$`), "an element's or a group's id");

/** One animation of a slide's element, or of a group of them (moved, grown or turned about the group's middle). */
export const DeckAnimationSchema = z
  .strictObject({
    id: animationId,
    /** The element or group it moves, by its id; one the slide no longer has is skipped. */
    target: targetId,
    kind: z.enum(Object.keys(DECK_EFFECTS) as [DeckAnimationKind, ...DeckAnimationKind[]]),
    effect: z.enum(ALL_EFFECTS),
    start: DeckAnimationStartSchema.default("click"),
    delay: z.number().min(0).max(60).default(0),
    duration: z.number().min(0).max(60).default(0.5),
    /** Fly, float and wipe: where it comes from (entrance) or goes (exit). Left out: fly from below, float up, wipe from the left. */
    direction: DeckDirectionSchema.optional(),
    /** A text box's paragraphs one after the other, each its own click when it starts on one. */
    byParagraph: z.boolean().optional(),
    /** Spin: degrees (360 left out); grow: how much bigger it gets (1.5 left out). */
    amount: z.number().min(-3600).max(3600).optional(),
    /** A motion path's end, from where it is, in the deck's canvas units. */
    to: z.tuple([z.number().min(-100000).max(100000), z.number().min(-100000).max(100000)]).optional(),
    /** Where a motion path starts, from where it is (left out: where it is), as PowerPoint's may (issue #652). */
    from: z.tuple([z.number().min(-100000).max(100000), z.number().min(-100000).max(100000)]).optional(),
  })
  .refine((animation) => (DECK_EFFECTS[animation.kind] as readonly string[]).includes(animation.effect), { message: "an animation's effect must be one of its kind's", path: ["effect"] });
export type DeckAnimation = z.infer<typeof DeckAnimationSchema>;
export type DeckAnimationInput = z.input<typeof DeckAnimationSchema>;

/** An animation placed in its slide's steps: when it starts and ends, in seconds from its step's start. */
export interface DeckScheduledAnimation {
  animation: DeckAnimation;
  /** The elements it moves (a group's are all of them). */
  elements: string[];
  /** The paragraph it moves, of a text box animated by paragraph. */
  paragraph?: number;
  step: number;
  at: number;
  end: number;
  /** Its target's box in canvas units (its element's, or its group's): what it turns and grows about, and flies in and out of. */
  box: { x: number; y: number; w: number; h: number };
}

/** A slide's build: how many steps it has (1 when nothing waits for a click) and its animations in them. */
export interface DeckBuild {
  steps: number;
  scheduled: DeckScheduledAnimation[];
}

/** An element's box, turned or not: what its animations measure it by. */
function boxOf(elements: readonly Pick<DeckElement, "x" | "y" | "w" | "h">[]) {
  const left = Math.min(...elements.map((one) => one.x));
  const top = Math.min(...elements.map((one) => one.y));
  const right = Math.max(...elements.map((one) => one.x + one.w));
  const bottom = Math.max(...elements.map((one) => one.y + one.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** The elements an animation's target names: the element, or every element of the group. */
export function deckAnimationElements(slide: Pick<DeckSlide, "elements">, target: string): DeckElement[] {
  return target.startsWith(ID_PREFIXES.slideGroup) ? slide.elements.filter((element) => element.group === target) : slide.elements.filter((element) => element.id === target);
}

/**
 * A slide's animations placed in its steps. A click starts the next step;
 * "with" starts with the animation before it, "after" when it ends, each
 * after its own delay. A text box by paragraph is one animation a paragraph
 * (its empty ones skipped), the others clicks of their own when it starts on
 * one, else each after the one before.
 */
export function deckSlideBuild(slide: Pick<DeckSlide, "elements" | "animations">): DeckBuild {
  const scheduled: DeckScheduledAnimation[] = [];
  let step = 0;
  let previous = { at: 0, end: 0 };
  for (const animation of slide.animations ?? []) {
    const elements = deckAnimationElements(slide, animation.target);
    if (elements.length === 0) continue;
    const box = boxOf(elements);
    const only = elements.length === 1 ? elements[0]! : null;
    const paragraphs =
      animation.byParagraph && only?.kind === "text"
        ? only.paragraphs.flatMap((paragraph, index) => (paragraph.runs.some((run) => run.text.trim()) ? [index] : []))
        : [undefined];
    paragraphs.forEach((paragraph, index) => {
      const start = index === 0 ? animation.start : animation.start === "click" ? "click" : "after";
      if (start === "click") {
        step += 1;
        previous = { at: 0, end: 0 };
      }
      const at = (start === "with" ? previous.at : start === "after" ? previous.end : 0) + animation.delay;
      const one: DeckScheduledAnimation = { animation, elements: elements.map((element) => element.id), step, at, end: at + animation.duration, box };
      if (paragraph !== undefined) one.paragraph = paragraph;
      scheduled.push(one);
      previous = { at, end: one.end };
    });
  }
  return { steps: step + 1, scheduled };
}

/** How many steps a slide has: 1 when none of its animations waits for a click. */
export function deckSlideSteps(slide: Pick<DeckSlide, "elements" | "animations">): number {
  // An HTML presentation's pages are its slide's steps (issue #768).
  const html = slide.elements.find((element) => element.kind === "html");
  if (html?.kind === "html") return html.pages;
  return slide.animations?.length ? deckSlideBuild(slide).steps : 1;
}

/** An element (or one of its paragraphs) as its animations leave it. */
export interface DeckElementState {
  shown: boolean;
  /** Moved by a motion path, in canvas units. */
  dx: number;
  dy: number;
  /** Grown, and turned (degrees), about its target's middle. */
  scale: number;
  rotate: number;
}

/** An element's key in a build's states: its id, or `id#paragraph` for a paragraph animated on its own. */
export const deckStateKey = (element: string, paragraph?: number) => (paragraph === undefined ? element : `${element}#${paragraph}`);

const STILL: DeckElementState = { shown: true, dx: 0, dy: 0, scale: 1, rotate: 0 };

/** One animation's effect on a state: shown or not, moved, grown, turned. */
export function deckAnimationApplied(state: DeckElementState, scheduled: Pick<DeckScheduledAnimation, "animation">): DeckElementState {
  const { animation } = scheduled;
  if (animation.kind === "entrance") return { ...state, shown: true };
  if (animation.kind === "exit") return { ...state, shown: false };
  if (animation.kind === "path") return { ...state, dx: state.dx + (animation.to?.[0] ?? 0), dy: state.dy + (animation.to?.[1] ?? 0) };
  if (animation.effect === "grow") return { ...state, scale: state.scale * (animation.amount ?? 1.5) };
  if (animation.effect === "spin") return { ...state, rotate: (state.rotate + (animation.amount ?? 360)) % 360 };
  return state;
}

/**
 * Every animated element's state at a step: before it plays (`played`
 * false: what a screen shows as the step starts) or after. An element that
 * comes in is hidden until it does; one that goes out, gone after. An element
 * no animation moves isn't in it: drawn as it is.
 */
export function deckBuildStates(build: DeckBuild, step: number, played: boolean): Map<string, DeckElementState> {
  const states = new Map<string, DeckElementState>();
  const keysOf = (one: DeckScheduledAnimation) => one.elements.map((element) => deckStateKey(element, one.paragraph));
  // As the slide arrives: what comes in first isn't there yet.
  for (const one of build.scheduled) for (const key of keysOf(one)) if (!states.has(key)) states.set(key, { ...STILL, shown: one.animation.kind !== "entrance" });
  for (const one of build.scheduled) {
    if (one.step > step || (one.step === step && !played)) continue;
    for (const key of keysOf(one)) states.set(key, deckAnimationApplied(states.get(key)!, one));
  }
  return states;
}

/**
 * The step a slide shows when it's drawn once and still (issue #844: a
 * thumbnail, a printed page): the one with the most on it, the last of them.
 * Undefined, to draw it as made, when nothing on it leaves: every step's
 * elements fit together then.
 */
export function deckSlideFace(slide: Pick<DeckSlide, "elements" | "animations" | "quiz">): number | undefined {
  if (slide.quiz || !slide.animations?.some((animation) => animation.kind === "exit")) return undefined;
  const build = deckSlideBuild(slide);
  let face = { step: 0, shown: -1 };
  for (let step = 0; step < build.steps; step++) {
    const shown = [...deckBuildStates(build, step, true).values()].filter((state) => state.shown).length;
    if (shown >= face.shown) face = { step, shown };
  }
  return face.step;
}

/** An animation's defaults when it's added in the editor: on a click, half a second. */
export function deckNewAnimation(target: string, kind: DeckAnimationKind, effect: DeckEffect): DeckAnimation {
  return DeckAnimationSchema.parse({ id: generateId(ID_PREFIXES.deckAnimation), target, kind, effect, ...(kind === "path" ? { to: [200, 0] } : {}) });
}

/** A slide with an animation added at the end of its order. */
export function deckAddAnimation<T extends Pick<DeckSlide, "animations">>(slide: T, animation: DeckAnimation): T {
  return { ...slide, animations: [...(slide.animations ?? []), animation] };
}

/** A slide with one of its animations changed; an effect of another kind changes the kind too, and a direction an effect has no use for goes. */
export function deckChangeAnimation<T extends Pick<DeckSlide, "animations">>(slide: T, id: string, edit: (animation: DeckAnimation) => DeckAnimation): T {
  return { ...slide, animations: (slide.animations ?? []).map((animation) => (animation.id === id ? edit(animation) : animation)) };
}

/** A slide without one of its animations; none left, none at all. */
export function deckRemoveAnimation<T extends Pick<DeckSlide, "animations">>(slide: T, id: string): T {
  const animations = (slide.animations ?? []).filter((animation) => animation.id !== id);
  const next = { ...slide, animations };
  if (animations.length === 0) delete (next as { animations?: unknown }).animations;
  return next;
}

/** A slide with an animation moved before another (null: to the end). */
export function deckMoveAnimation<T extends Pick<DeckSlide, "animations">>(slide: T, id: string, beforeId: string | null): T {
  const all = slide.animations ?? [];
  const moving = all.find((animation) => animation.id === id);
  if (!moving || id === beforeId) return slide;
  const rest = all.filter((animation) => animation.id !== id);
  const at = beforeId ? rest.findIndex((animation) => animation.id === beforeId) : -1;
  return { ...slide, animations: at < 0 ? [...rest, moving] : [...rest.slice(0, at), moving, ...rest.slice(at)] };
}

/** A slide without the animations of elements and groups it no longer has (one deleted, a group taken apart). */
export function deckTidyAnimations<T extends Pick<DeckSlide, "animations" | "elements">>(slide: T): T {
  if (!slide.animations) return slide;
  const kept = slide.animations.filter((animation) => deckAnimationElements(slide, animation.target).length > 0);
  if (kept.length === slide.animations.length) return slide;
  const next = { ...slide, animations: kept };
  if (kept.length === 0) delete (next as { animations?: unknown }).animations;
  return next;
}
