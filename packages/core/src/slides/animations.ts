import { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import { HtmlActSchema } from "./html.js";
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

/** How the view flies over the canvas (issue #862): straight there, backing off as far as is easy to follow (left out), high enough to see all around, or swinging round as it goes. */
export const DECK_FLIGHTS = ["direct", "glide", "high", "swoop"] as const;
export type DeckFlightStyle = (typeof DECK_FLIGHTS)[number];

/** How a slide comes in. Left out: as the screen's template says (a fade, or a cut). */
export const DeckTransitionSchema = z.strictObject({
  /** `morph`: what's on both slides moves, turns and changes size from one to the other, the rest fades (PowerPoint's Morph, see morph.ts). */
  /** `dissolve`: the new slide shows in small squares, at random (PowerPoint's Dissolve). */
  /** `canvas`: the slides are on one map, and the view flies from the one before to this one (issue #831, canvas.ts). */
  effect: z.enum(["none", "fade", "push", "wipe", "cover", "uncover", "zoom", "dissolve", "morph", "canvas"]),
  /** Where it comes in from (push, wipe, cover, uncover); left out, from the right. */
  direction: DeckDirectionSchema.optional(),
  /** Canvas: how the view flies there; left out, `glide`. */
  flight: z.enum(DECK_FLIGHTS).optional(),
  /** Canvas: how far the view backs off on the way, and how far it leans (degrees), in place of its flight's own (issue #889). */
  curve: z.number().min(0.3).max(3).optional(),
  lean: z.number().min(-45).max(45).optional(),
  duration: z.number().min(0).max(10).default(0.7),
  /** The slide's animations start with it rather than once it's over (issue #884). */
  overlap: z.literal(true).optional(),
});
export type DeckTransition = z.infer<typeof DeckTransitionSchema>;
/** How long a slide's first animations wait as it comes in, in seconds. */
export function deckArrivalWait(transition: DeckTransition | null | undefined): number {
  return !transition || transition.overlap || transition.effect === "none" ? 0 : transition.duration;
}

/** The effects of each kind of animation. */
export const DECK_EFFECTS = {
  entrance: ["appear", "fade", "fly", "float", "wipe", "zoom", "grow", "count"],
  emphasis: ["pulse", "spin", "grow", "teeter", "confetti"],
  exit: ["disappear", "fade", "fly", "float", "wipe", "zoom", "shrink"],
  path: ["line"],
  /** Moves for as long as the slide is shown, round after round (issue #862). */
  loop: ["float", "drift", "pulse", "sway", "spin"],
} as const;
/** The effects that can bounce into place (issue #862): the entrances that move or grow, and a path. */
const DECK_BOUNCES: Record<string, readonly string[]> = { entrance: ["fly", "float", "zoom", "grow"], path: ["line"] };
export const deckCanBounce = ({ kind, effect }: Pick<DeckAnimation, "kind" | "effect">) => !!DECK_BOUNCES[kind]?.includes(effect);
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
    /** On a click, of this element or group rather than the next one (issue #832): what's after it, up to the next click, goes with it. */
    press: targetId.optional(),
    delay: z.number().min(0).max(60).default(0),
    duration: z.number().min(0).max(60).default(0.5),
    /** Fly, float and wipe: where it comes from (entrance) or goes (exit). Left out: fly from below, float up, wipe from the left. */
    direction: DeckDirectionSchema.optional(),
    /** A text box's paragraphs one after the other, each its own click when it starts on one. */
    byParagraph: z.boolean().optional(),
    /** An entrance or a path that goes a little past its place and settles (issue #862). */
    bounce: z.boolean().optional(),
    /** Spin: degrees (360 left out); grow: how much bigger it gets (1.5 left out); count: the number it counts from (0 left out); a loop: how far it goes, 1 left out (a spin turns the other way below 0). */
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
  /** Its step; Infinity for one that waits for something on the slide to be pressed. */
  step: number;
  /** What it waits for a press of, and which of its presses plays it, from 0 (issue #832). */
  press?: { on: string; turn: number };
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

/** Something pressed on a slide, at one of its steps (issue #832); with an `act`, what was done inside an HTML piece on it. */
export const DeckPressSchema = z.object({ on: targetId, step: z.number().int().min(0).max(9_999), act: HtmlActSchema.optional() });
export type DeckPress = z.infer<typeof DeckPressSchema>;
/** The most presses of a slide kept while it's shown. */
export const DECK_PRESSES_MAX = 200;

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
 * after its own delay. A loop holds nothing up: what follows it is timed from
 * the animation before it. A text box by paragraph is one animation a paragraph
 * (its empty ones skipped), the others clicks of their own when it starts on
 * one, else each after the one before. One that waits for a press of something
 * on the slide is out of the steps, and what follows it is with it, until the
 * next click.
 */
export function deckSlideBuild(slide: Pick<DeckSlide, "elements" | "animations">): DeckBuild {
  const scheduled: DeckScheduledAnimation[] = [];
  let step = 0;
  let previous = { at: 0, end: 0 };
  let press: DeckScheduledAnimation["press"];
  const turns = new Map<string, number>();
  for (const animation of slide.animations ?? []) {
    const elements = deckAnimationElements(slide, animation.target);
    if (elements.length === 0) continue;
    const box = boxOf(elements);
    const only = elements.length === 1 ? elements[0]! : null;
    const paragraphs =
      animation.byParagraph && animation.kind !== "loop" && only?.kind === "text"
        ? only.paragraphs.flatMap((paragraph, index) => (paragraph.runs.some((run) => run.text.trim()) ? [index] : []))
        : [undefined];
    paragraphs.forEach((paragraph, index) => {
      const on = animation.start === "click" && animation.press && deckAnimationElements(slide, animation.press).length ? animation.press : undefined;
      // Its paragraphs are one press's.
      const start = index === 0 ? animation.start : animation.start === "click" && !on ? "click" : "after";
      if (start === "click") {
        if (on) {
          press = { on, turn: turns.get(on) ?? 0 };
          turns.set(on, press.turn + 1);
        } else {
          press = undefined;
          step += 1;
        }
        previous = { at: 0, end: 0 };
      }
      const at = (start === "with" ? previous.at : start === "after" ? previous.end : 0) + animation.delay;
      const one: DeckScheduledAnimation = { animation, elements: elements.map((element) => element.id), step: press ? Infinity : step, at, end: at + animation.duration, box };
      if (paragraph !== undefined) one.paragraph = paragraph;
      if (press) one.press = press;
      scheduled.push(one);
      if (animation.kind !== "loop") previous = { at, end: one.end };
    });
  }
  return { steps: step + 1, scheduled };
}

/** How many steps a slide has: 1 when none of its animations waits for a click. */
export function deckSlideSteps(slide: Pick<DeckSlide, "elements" | "animations">): number {
  // An HTML presentation's pages are its slide's steps (issue #768).
  const html = slide.elements.find((element) => element.kind === "html" && !element.box);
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
 * no animation moves isn't in it: drawn as it is. `pressed` is what was
 * pressed on it by then, in order.
 */
export function deckBuildStates(build: DeckBuild, step: number, played: boolean, pressed: readonly DeckPress[] = []): Map<string, DeckElementState> {
  return replayed(build, step, played, pressed).states;
}

/** What the last press of a slide plays, and how its elements are as it starts; pressed again after its last turn, it starts over from the first. */
export function deckPressPlayed(build: DeckBuild, step: number, pressed: readonly DeckPress[]): { plays: DeckScheduledAnimation[]; states: Map<string, DeckElementState> } {
  return replayed(build, step, true, pressed, true);
}

/** What's on the slide to press, by its element's or group's id. */
export const deckPressables = (build: DeckBuild): string[] => [...new Set(build.scheduled.flatMap((one) => (one.press ? [one.press.on] : [])))];

/** How many of each thing's presses had been by a step: `turn` plays once it's been pressed more times than it. */
export function deckPressCounts(pressed: readonly DeckPress[], step: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const one of pressed) if (one.step <= step) counts.set(one.on, (counts.get(one.on) ?? 0) + 1);
  return counts;
}

function replayed(build: DeckBuild, step: number, played: boolean, pressed: readonly DeckPress[], holdLast = false): { plays: DeckScheduledAnimation[]; states: Map<string, DeckElementState> } {
  const states = new Map<string, DeckElementState>();
  const keysOf = (one: DeckScheduledAnimation) => one.elements.map((element) => deckStateKey(element, one.paragraph));
  // A loop changes nothing for good: it moves what's there, on top of its state.
  const scheduled = build.scheduled.filter((one) => one.animation.kind !== "loop");
  // As the slide arrives: what comes in first isn't there yet.
  for (const one of scheduled) for (const key of keysOf(one)) if (!states.has(key)) states.set(key, { ...STILL, shown: one.animation.kind !== "entrance" });
  const apply = (one: DeckScheduledAnimation) => {
    for (const key of keysOf(one)) states.set(key, deckAnimationApplied(states.get(key)!, one));
  };
  // Pressed after the slide went back to an earlier step: not yet.
  const presses = pressed.filter((one) => one.step <= step);
  const counts = new Map<string, number>();
  const first = new Map<string, Map<string, DeckElementState>>();
  let plays: DeckScheduledAnimation[] = [];
  let at = 0;
  const press = ({ on }: DeckPress, last: boolean) => {
    const own = build.scheduled.filter((one) => one.press?.on === on);
    if (!own.length) return;
    const count = counts.get(on) ?? 0;
    counts.set(on, count + 1);
    const turn = count % (own.at(-1)!.press!.turn + 1);
    if (count === 0) first.set(on, new Map(states));
    // From the first again: where they were, so nothing goes farther and farther.
    else if (turn === 0) for (const one of own) for (const key of one.animation.kind === "loop" ? [] : keysOf(one)) states.set(key, { ...first.get(on)!.get(key)!, shown: states.get(key)!.shown });
    const run = own.filter((one) => one.press!.turn === turn);
    if (last) plays = run;
    if (!last || !holdLast) for (const one of run) if (one.animation.kind !== "loop") apply(one);
  };
  for (let now = 0; now <= step; now++) {
    if (now < step || played) for (const one of scheduled) if (one.step === now) apply(one);
    for (; at < presses.length && presses[at]!.step <= now; at++) press(presses[at]!, at === presses.length - 1);
  }
  return { plays, states };
}

/**
 * The step a slide shows when it's drawn once and still (issue #844: a
 * thumbnail, a printed page): the one with the most on it, the last of them.
 * Undefined, to draw it as made, when nothing on it leaves or waits to be
 * pressed: every step's elements fit together then.
 */
export function deckSlideFace(slide: Pick<DeckSlide, "elements" | "animations" | "quiz">): number | undefined {
  if (slide.quiz || !slide.animations?.some((animation) => animation.kind === "exit" || animation.press)) return undefined;
  const build = deckSlideBuild(slide);
  let face = { step: 0, shown: -1 };
  for (let step = 0; step < build.steps; step++) {
    const shown = [...deckBuildStates(build, step, true).values()].filter((state) => state.shown).length;
    if (shown >= face.shown) face = { step, shown };
  }
  return face.step;
}

/** How long an effect lasts when it's added, in seconds: half a second but for these. A loop's is one round. */
const LASTS: Partial<Record<DeckEffect, number>> = { count: 1.6, confetti: 3 };
const ROUND = 6;

/** An animation's defaults when it's added in the editor: on a click, half a second; a loop goes on its own, from when its target is there. */
export function deckNewAnimation(target: string, kind: DeckAnimationKind, effect: DeckEffect): DeckAnimation {
  const own = kind === "loop" ? { start: "with", duration: ROUND } : { duration: LASTS[effect] ?? 0.5 };
  return DeckAnimationSchema.parse({ id: generateId(ID_PREFIXES.deckAnimation), target, kind, effect, ...own, ...(kind === "path" ? { to: [200, 0] } : {}) });
}

/** A slide with an animation added at the end of its order; a loop, right after what brings its target in, or first when it's there from the start. */
export function deckAddAnimation<T extends Pick<DeckSlide, "animations">>(slide: T, animation: DeckAnimation): T {
  const all = slide.animations ?? [];
  if (animation.kind !== "loop") return { ...slide, animations: [...all, animation] };
  const at = all.findIndex((one) => one.target === animation.target && one.kind === "entrance") + 1;
  return { ...slide, animations: [...all.slice(0, at), animation, ...all.slice(at)] };
}

/** An animation with another effect of its kind: as long as that one lasts when it had its own effect's length, and without what the new one has no use for. */
export function deckWithEffect(animation: DeckAnimation, effect: DeckEffect): DeckAnimation {
  const [was, now] = [animation.effect, effect].map((one) => deckNewAnimation(animation.target, animation.kind, one));
  const next = { ...animation, effect, duration: animation.duration === was!.duration ? now!.duration : animation.duration };
  if (!["fly", "float", "wipe"].includes(effect)) delete next.direction;
  if (!deckCanBounce(next)) delete next.bounce;
  if (animation.kind !== "loop") delete next.amount;
  return next;
}

/** A number in a text: its digits, with the marks between them (1 250, 1,250.50, 12,5). */
const NUMBER = /\d{1,3}(?:[ \u00a0\u202f,.'’]\d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;

/** Whether a text has a number to count up to. */
export const deckCounts = (element: DeckElement) => element.kind === "text" && element.paragraphs.some((paragraph) => paragraph.runs.some((run) => /\d/.test(run.text)));

/**
 * A text on its way to its numbers (issue #862), at `t` (0 to 1): each counts
 * from `from` to what's written, written the same way - as many decimals, the
 * same marks between its thousands.
 */
export function deckCountText(text: string, t: number, from = 0): string {
  if (t >= 1) return text;
  return text.replace(NUMBER, (written) => {
    // Its last mark is a decimal one unless exactly three digits follow it, or it's the same as one before it.
    const marks: string[] = written.match(/\D/g) ?? [];
    const last = marks.at(-1);
    const tail = last ? written.length - written.lastIndexOf(last) - 1 : 0;
    const decimal = (last === "." || last === ",") && tail !== 3 && marks.indexOf(last) === marks.length - 1;
    const places = decimal ? tail : 0;
    const mark = marks.find((_, index) => !decimal || index < marks.length - 1) ?? "";
    const end = Number(written.replace(/\D/g, "")) / 10 ** places;
    const [whole, rest] = Math.abs(from + (end - from) * Math.max(0, t)).toFixed(places).split(".") as [string, string?];
    const grouped = mark ? whole.replace(/\B(?=(\d{3})+$)/g, mark) : whole;
    return rest ? `${grouped}${last}${rest}` : grouped;
  });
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

/** A slide without the animations of elements and groups it no longer has (one deleted, a group taken apart); what waited for a press of one is on a click again. */
export function deckTidyAnimations<T extends Pick<DeckSlide, "animations" | "elements">>(slide: T): T {
  if (!slide.animations) return slide;
  const kept = slide.animations
    .filter((animation) => deckAnimationElements(slide, animation.target).length > 0)
    .map((animation) => {
      if (!animation.press || deckAnimationElements(slide, animation.press).length > 0) return animation;
      const rest = { ...animation };
      delete rest.press;
      return rest;
    });
  if (kept.length === slide.animations.length && kept.every((animation, index) => animation === slide.animations![index])) return slide;
  const next = { ...slide, animations: kept };
  if (kept.length === 0) delete (next as { animations?: unknown }).animations;
  return next;
}
