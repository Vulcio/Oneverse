import { deckAnimationApplied, deckBuildStates, deckFlight, deckSeenFrom, deckStateKey, type DeckBuild, type DeckElementState, type DeckPlace, type DeckScheduledAnimation, type DeckTransition } from "@oneverse/core";
import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A deck's motion on screens (issue #652): its slides' transitions and their
 * elements' animations, played with the Web Animations API - no library, the
 * same on a TV, Pulse, the stage view and Play. Each animated element is drawn
 * in a box the size of what it animates (`data-anim`, its element's or its
 * group's), so it grows and turns about its middle and wipes across itself.
 */

const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const canAnimate = () => typeof Element !== "undefined" && typeof Element.prototype.animate === "function";

/** A state as a keyframe: shown or not, moved, grown and turned. */
function frame(state: DeckElementState, extra: { opacity?: number; dx?: number; dy?: number; scale?: number; rotate?: number; clip?: string } = {}): Keyframe {
  const one: Keyframe = {
    opacity: extra.opacity ?? (state.shown ? 1 : 0),
    translate: `${state.dx + (extra.dx ?? 0)}px ${state.dy + (extra.dy ?? 0)}px`,
    scale: `${state.scale * (extra.scale ?? 1)}`,
    rotate: `${state.rotate + (extra.rotate ?? 0)}deg`,
  };
  if (extra.clip) one.clipPath = extra.clip;
  return one;
}

/** Where a fly starts (entrance) or ends (exit): just off the slide, on the side it comes from or goes to. */
function offSlide(one: DeckScheduledAnimation, size: { width: number; height: number }) {
  const { x, y, w, h } = one.box;
  const direction = one.animation.direction ?? "down";
  if (direction === "left") return { dx: -(x + w), dy: 0 };
  if (direction === "right") return { dx: size.width - x, dy: 0 };
  if (direction === "up") return { dx: 0, dy: -(y + h) };
  return { dx: 0, dy: size.height - y };
}

/** A wipe's hidden end: the box cut to nothing from the side it comes from (a little wider, for a turned element). */
const CLIP_OPEN = "inset(-25% -25% -25% -25%)";
function clipShut(direction: string | undefined): string {
  if (direction === "right") return "inset(-25% -25% -25% 125%)";
  if (direction === "up") return "inset(-25% -25% 125% -25%)";
  if (direction === "down") return "inset(125% -25% -25% -25%)";
  return "inset(-25% 125% -25% -25%)";
}

/** An animation's keyframes, from the state before it to the state after. */
export function deckAnimationKeyframes(one: DeckScheduledAnimation, before: DeckElementState, size: { width: number; height: number }): { frames: Keyframe[]; easing: string } {
  const after = deckAnimationApplied(before, one);
  const { animation } = one;
  const float = Math.max(40, size.height * 0.06) * (animation.direction === "down" ? -1 : 1);
  if (animation.kind === "entrance" || animation.kind === "exit") {
    const entering = animation.kind === "entrance";
    const visible = entering ? after : before;
    const hidden = (extra: Parameters<typeof frame>[1]) => frame(visible, { opacity: 0, ...extra });
    let from: Keyframe;
    let to: Keyframe = frame(visible, { opacity: 1 });
    let easing = entering ? "cubic-bezier(0.2, 0.7, 0.3, 1)" : "cubic-bezier(0.5, 0, 0.8, 0.4)";
    switch (animation.effect) {
      case "appear":
      case "disappear":
        from = hidden({});
        easing = "steps(1, jump-start)";
        break;
      case "fly":
        from = frame(visible, { opacity: 1, ...offSlide(one, size) });
        break;
      case "float":
        from = hidden({ dy: entering ? float : -float });
        break;
      case "wipe":
        from = frame(visible, { opacity: 1, clip: clipShut(animation.direction) });
        to = frame(visible, { opacity: 1, clip: CLIP_OPEN });
        easing = "linear";
        break;
      case "zoom":
        from = hidden({ scale: 0.3 });
        break;
      case "grow":
      case "shrink":
        from = frame(visible, { opacity: 1, scale: 0 });
        break;
      default:
        from = hidden({});
    }
    // An exit is the same, played backwards: it ends gone (faded, off the slide, wiped or shrunk away).
    return { frames: entering ? [from, to] : [to, from], easing };
  }
  if (animation.kind === "path") return { frames: [frame(before, { dx: animation.from?.[0] ?? 0, dy: animation.from?.[1] ?? 0 }), frame(after)], easing: "ease-in-out" };
  if (animation.effect === "pulse") return { frames: [frame(before), frame(before, { scale: 1.1 }), frame(before)], easing: "ease-in-out" };
  if (animation.effect === "teeter") return { frames: [0, 6, -6, 6, -6, 0].map((rotate) => frame(before, { rotate })), easing: "ease-in-out" };
  if (animation.effect === "spin") return { frames: [frame(before), frame(before, { rotate: animation.amount ?? 360 })], easing: "ease-in-out" };
  return { frames: [frame(before), frame(after)], easing: "ease-in-out" };
}

/** The boxes an animated element is drawn in: what its first animation moves (its own, or its group's). */
export function deckAnimatedBoxes(build: DeckBuild | null): Map<string, DeckScheduledAnimation["box"]> {
  const boxes = new Map<string, DeckScheduledAnimation["box"]>();
  for (const one of build?.scheduled ?? []) for (const element of one.elements) if (!boxes.has(element)) boxes.set(element, one.box);
  return boxes;
}

/** The nodes a state's key names: an element's box, or one of its paragraphs. */
function nodesOf(canvas: HTMLElement, key: string): HTMLElement[] {
  const [element, paragraph] = key.split("#");
  const box = canvas.querySelector<HTMLElement>(`[data-anim="${element}"]`);
  if (!box) return [];
  if (paragraph === undefined) return [box];
  const node = box.querySelectorAll<HTMLElement>('[data-element="text"] > p')[Number(paragraph)];
  return node ? [node] : [];
}

/**
 * A slide's build at a step: what's shown, and - when `animate` and the
 * step is the next one (or the slide just arrived at its first) - its
 * animations playing, after `wait` ms (the slide's transition). Going back,
 * or a screen joining mid-slide, shows the step as it ends without playing it.
 */
export function useDeckBuild(canvas: RefObject<HTMLElement | null>, build: DeckBuild | null, step: number | undefined, size: { width: number; height: number }, animate: boolean, wait: number) {
  // The step shown before this one; kept when only the wait changes (a transition found after the slide was first drawn).
  const last = useRef<{ step: number | undefined; before: number | undefined; seen: boolean }>({ step: undefined, before: undefined, seen: false });
  useLayoutEffect(() => {
    const root = canvas.current;
    if (!last.current.seen || last.current.step !== step) last.current = { step, before: last.current.step, seen: true };
    const before = last.current.before;
    if (!root || !build || step === undefined || !canAnimate()) return;
    const playing = animate && !reduced() && (before === undefined ? step === 0 : step === before + 1);
    const running: Animation[] = [];
    const states = deckBuildStates(build, step, !playing);
    // What's there as the step starts (or ends), held until something moves it.
    for (const [key, state] of states) for (const node of nodesOf(root, key)) running.push(node.animate([frame(state)], { duration: 0, fill: "forwards" }));
    if (playing) {
      const offset = before === undefined ? wait : 0;
      for (const one of build.scheduled) {
        if (one.step !== step) continue;
        for (const element of one.elements) {
          const key = deckStateKey(element, one.paragraph);
          const state = states.get(key);
          if (!state) continue;
          const { frames, easing } = deckAnimationKeyframes(one, state, size);
          // Forwards only: an animation waiting for its turn leaves the one before it (or the hold) showing.
          for (const node of nodesOf(root, key)) running.push(node.animate(frames, { delay: offset + one.at * 1000, duration: Math.max(1, one.animation.duration * 1000), easing, fill: "forwards" }));
          states.set(key, deckAnimationApplied(state, one));
        }
      }
    }
    return () => running.forEach((animation) => animation.cancel());
  }, [build, step, animate, wait]);
}

/** A slide's own transition (issue #652), on its whole box: the one coming in, and the one it replaces going out. */
export function useDeckTransition(root: RefObject<HTMLElement | null>, phase: "in" | "out" | "still" | undefined, transition: DeckTransition | null | undefined) {
  useLayoutEffect(() => {
    const node = root.current;
    if (!node || !transition || (phase !== "in" && phase !== "out") || !canAnimate() || reduced()) return;
    const frames = deckTransitionKeyframes(transition, phase, { w: node.offsetWidth, h: node.offsetHeight });
    if (!frames) return;
    const animation = node.animate(frames, { duration: transition.duration * 1000, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "both" });
    return () => animation.cancel();
  }, [phase]);
}

/** A transition's keyframes for the slide coming in or the one going out; null when that one doesn't move. */
export function deckTransitionKeyframes(transition: DeckTransition, phase: "in" | "out", size?: { w: number; h: number }): Keyframe[] | null {
  const direction = transition.direction ?? "right";
  // Where the new slide comes from, as a translate of the whole slide.
  const from = { left: "-100% 0", right: "100% 0", up: "0 -100%", down: "0 100%" }[direction];
  const away = { left: "100% 0", right: "-100% 0", up: "0 100%", down: "0 -100%" }[direction];
  switch (transition.effect) {
    case "fade":
      return phase === "in" ? [{ opacity: 0 }, { opacity: 1 }] : null;
    case "push":
      return phase === "in" ? [{ translate: from }, { translate: "0 0" }] : [{ translate: "0 0" }, { translate: away }];
    case "cover":
      return phase === "in" ? [{ translate: from }, { translate: "0 0" }] : null;
    case "uncover":
      return phase === "out" ? [{ translate: "0 0", zIndex: 1 }, { translate: away, zIndex: 1 }] : null;
    case "wipe": {
      const shut = { left: "inset(0 100% 0 0)", right: "inset(0 0 0 100%)", up: "inset(0 0 100% 0)", down: "inset(100% 0 0 0)" }[direction];
      return phase === "in" ? [{ clipPath: shut }, { clipPath: "inset(0 0 0 0)" }] : null;
    }
    case "zoom":
      return phase === "in" ? [{ opacity: 0, scale: "0.6" }, { opacity: 1, scale: "1" }] : [{ opacity: 1 }, { opacity: 0 }];
    case "dissolve":
      return phase === "in" && size ? dissolveKeyframes(size) : null;
    default:
      return null;
  }
}

const DISSOLVE = { columns: 32, rows: 18, stages: 12 };

/**
 * PowerPoint's Dissolve: the new slide shows in small squares, at random. One
 * clip-path holds every square, the ones not shown yet shrunk to their middle;
 * each stage grows another twelfth of them, in an order that's the same every
 * time so every screen plays the same. In pixels of the slide's box (`size`),
 * as `path()` takes no percentages.
 */
export function dissolveKeyframes(size: { w: number; h: number }): Keyframe[] {
  const { columns, rows, stages } = DISSOLVE;
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const stageOf = Array.from({ length: columns * rows }, () => Math.floor(random() * stages));
  const [w, h] = [size.w / columns, size.h / rows];
  const path = (shown: (index: number) => boolean) => {
    const squares = stageOf.map((_, index) => {
      const x = (index % columns) * w;
      const y = Math.floor(index / columns) * h;
      // A hair over, so neighbours overlap and no seam shows between them.
      const [left, top, right, bottom] = shown(index) ? [x - 0.5, y - 0.5, x + w + 0.5, y + h + 0.5] : [x + w / 2, y + h / 2, x + w / 2, y + h / 2];
      return `M${round(left)} ${round(top)}H${round(right)}V${round(bottom)}H${round(left)}Z`;
    });
    return `path("${squares.join("")}")`;
  };
  // All shown, then no clip at all (the same look).
  const frames: Keyframe[] = Array.from({ length: stages + 1 }, (_, stage) => ({ offset: (stage / stages) * 0.99, clipPath: path((index) => stageOf[index]! < stage) }));
  return [...frames, { offset: 1, clipPath: "inset(0 0 0 0)" }];
}

/** Moments the flight is worked out at: straight between them, too close to tell from the curve. */
const FLIGHT_FRAMES = 40;

/**
 * The canvas transition (issue #831): the view flies from the slide going to
 * the one coming over the deck's map. Both slides' elements (their
 * `data-canvas-world`) move as the view sees them; their backgrounds stay
 * still, the old one's light fading into the new one's (`data-canvas-ground`).
 * With reduced motion, or nothing to animate with, a cut.
 */
export function useDeckCanvas(canvas: RefObject<HTMLElement | null>, phase: "in" | "out" | "still" | undefined, transition: DeckTransition | null | undefined, places: { from: DeckPlace; to: DeckPlace } | null, size: { width: number; height: number }) {
  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node || !places || (phase !== "in" && phase !== "out")) return;
    // Its own, not those of the slides drawn around it.
    const own = (name: string) => [...node.children].filter((one): one is HTMLElement => one instanceof HTMLElement && one.hasAttribute(name));
    const worlds = [...own("data-canvas-world"), ...own("data-canvas-around")];
    const [ground] = own("data-canvas-ground");
    const still = !transition || !canAnimate() || reduced();
    if (still) {
      // Those passed on the way are only for the way.
      for (const world of worlds) if (phase === "out" || ["under", "beside"].includes(world.dataset.canvasAround ?? "")) world.style.visibility = "hidden";
      if (ground) ground.style.visibility = "hidden";
      return;
    }
    const timing: KeyframeAnimationOptions = { duration: transition.duration * 1000, easing: "linear", fill: "both" };
    const running: Animation[] = [];
    const frames = deckCanvasKeyframes(places, phase, size);
    // The slide the view comes to a detail of is gone when it's there: the detail fills the screen.
    const under = frames.map((frame) => ({ ...frame, opacity: Math.min(Number(frame.opacity), Math.max(0, (0.9 - Number(frame.offset)) / 0.3)) }));
    for (const world of worlds) running.push(world.animate(world.dataset.canvasAround === "under" ? under : frames, timing));
    if (ground) running.push(ground.animate([{ opacity: ground.style.opacity || 1 }, { opacity: ground.style.opacity || 1, offset: 0.15 }, { opacity: 0, offset: 0.85 }, { opacity: 0 }], timing));
    return () => running.forEach((animation) => animation.cancel());
  }, [phase, places]);
}

/** A slide's keyframes in a flight: where the view sees it, the one going gone as the view arrives, the one coming there soon after it leaves. */
export function deckCanvasKeyframes({ from, to }: { from: DeckPlace; to: DeckPlace }, phase: "in" | "out", size: { width: number; height: number }): Keyframe[] {
  return Array.from({ length: FLIGHT_FRAMES + 1 }, (_, index) => {
    const offset = index / FLIGHT_FRAMES;
    const opacity = Math.min(1, Math.max(0, phase === "in" ? (offset - 0.1) / 0.3 : (0.9 - offset) / 0.3));
    return { offset, opacity, transform: deckSeenFrom(deckFlight(from, to, size, offset), phase === "in" ? to : from, size) };
  });
}

type Box = { x: number; y: number; w: number; h: number; rotate?: number };

/**
 * A Morph's move for one element (issue #652), as a transform of its full-slide
 * box about the element's middle: from `other` to where it is (coming in), or
 * from where it is to `other` (going out).
 */
export function deckMorphTransform(own: Box, other: Box): string {
  const dx = other.x + other.w / 2 - (own.x + own.w / 2);
  const dy = other.y + other.h / 2 - (own.y + own.h / 2);
  const sx = own.w > 0 && other.w > 0 ? other.w / own.w : 1;
  const sy = own.h > 0 && other.h > 0 ? other.h / own.h : 1;
  const turn = (other.rotate ?? 0) - (own.rotate ?? 0);
  return `translate(${round(dx)}px, ${round(dy)}px) rotate(${round(turn)}deg) scale(${round(sx, 4)}, ${round(sy, 4)})`;
}

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

/**
 * A Morph on screens (issue #652). The slide going stays on top of the one
 * coming, its background fading out (at once when both slides have the same).
 * Each element on both moves from its place on the old slide to its place on
 * the new one: the new one under, showing in the first half; the old one over
 * it, going along and fading in the second half, so their looks blend. The rest of the old slide
 * fades out in the first half, the rest of the new one in, in the second -
 * as PowerPoint does. `plan` gives each element drawn (in a `data-morph` box)
 * its place on the other slide, or null.
 */
export function useDeckMorph(canvas: RefObject<HTMLElement | null>, phase: "in" | "out" | "still" | undefined, transition: DeckTransition | null | undefined, plan: Map<string, { own: Box; other: Box | null }> | null) {
  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node || !plan || transition?.effect !== "morph" || (phase !== "in" && phase !== "out") || !canAnimate() || reduced()) return;
    const timing: KeyframeAnimationOptions = { duration: transition.duration * 1000, easing: "cubic-bezier(0.45, 0, 0.55, 1)", fill: "both" };
    const running: Animation[] = [];
    const ground = node.querySelector<HTMLElement>("[data-morph-bg]");
    if (ground && phase === "out") running.push(ground.animate([{ opacity: ground.style.opacity || 1 }, { opacity: 0 }], timing));
    for (const box of node.querySelectorAll<HTMLElement>("[data-morph]")) {
      const place = plan.get(box.dataset.morph ?? "");
      if (!place) continue;
      box.style.transformOrigin = `${place.own.x + place.own.w / 2}px ${place.own.y + place.own.h / 2}px`;
      const moved = place.other ? deckMorphTransform(place.own, place.other) : null;
      const frames: Keyframe[] =
        phase === "in"
          ? moved
            ? [{ transform: moved, opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: "none", opacity: 1 }]
            : [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }]
          : moved
            ? [{ transform: "none", opacity: 1 }, { opacity: 1, offset: 0.5 }, { transform: moved, opacity: 0 }]
            : [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }];
      running.push(box.animate(frames, timing));
    }
    return () => running.forEach((animation) => animation.cancel());
  }, [phase, plan]);
}
