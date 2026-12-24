import { type DeckFlying, deckAnimationApplied, deckBuildStates, deckCanBounce, deckPressCounts, deckPressPlayed, deckCountText, deckFlight, deckSeenFrom, deckStateKey, type DeckBuild, type DeckElementState, type DeckPlace, type DeckPress, type DeckScheduledAnimation, type DeckTransition } from "@oneverse/core";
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
/** Whether what moves by itself does here: not where people ask for less motion. */
export const deckMoves = () => canAnimate() && !reduced();

/**
 * An arrival that goes a little past its place and settles (issue #862): a
 * spring as an easing. A browser without `linear()` (a TV's older one) goes
 * past once and comes back.
 */
const SPRING = `linear(${Array.from({ length: 31 }, (_, index) => {
  const t = index / 30;
  return t === 1 ? 1 : Math.round((1 - Math.exp(-7.5 * t) * Math.cos(3.3 * Math.PI * t)) * 1000) / 1000;
}).join(", ")})`;
const bouncy = () => (typeof CSS !== "undefined" && CSS.supports?.("transition-timing-function", "linear(0, 1)") ? SPRING : "cubic-bezier(0.3, 1.5, 0.5, 1)");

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
    // Faded in by the time it's there, so only its move goes past its place.
    if (animation.bounce && deckCanBounce(animation)) easing = bouncy();
    // An exit is the same, played backwards: it ends gone (faded, off the slide, wiped or shrunk away).
    return { frames: entering ? [from, to] : [to, from], easing };
  }
  if (animation.kind === "path") return { frames: [frame(before, { dx: animation.from?.[0] ?? 0, dy: animation.from?.[1] ?? 0 }), frame(after)], easing: animation.bounce ? bouncy() : "ease-in-out" };
  if (animation.effect === "confetti") return { frames: [frame(before), frame(before)], easing: "linear" };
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
export function useDeckBuild(canvas: RefObject<HTMLElement | null>, build: DeckBuild | null, step: number | undefined, size: { width: number; height: number }, animate: boolean, wait: number, pressed: readonly DeckPress[]) {
  // The step shown before this one; kept when only the wait changes (a transition found after the slide was first drawn).
  const last = useRef<{ step: number | undefined; before: number | undefined; seen: boolean; pressed: number; touched: boolean }>({ step: undefined, before: undefined, seen: false, pressed: 0, touched: false });
  useLayoutEffect(() => {
    const root = canvas.current;
    // Something pressed on it since (issue #832): what that starts, rather than the step.
    const tapped = last.current.seen && last.current.step === step && pressed.length === last.current.pressed + 1;
    if (!last.current.seen || last.current.step !== step) last.current = { step, before: last.current.step, seen: true, pressed: pressed.length, touched: false };
    else if (pressed.length !== last.current.pressed) Object.assign(last.current, { pressed: pressed.length, touched: true });
    const before = last.current.before;
    if (!root || !build || step === undefined || !canAnimate()) return;
    const moves = animate && !reduced();
    const playing = moves && !last.current.touched && (before === undefined ? step === 0 : step === before + 1);
    const running: Animation[] = [];
    const stops: (() => void)[] = [];
    const { plays, states } =
      moves && tapped ? deckPressPlayed(build, step, pressed) : { plays: playing ? build.scheduled.filter((one) => one.step === step) : [], states: deckBuildStates(build, step, !playing, pressed) };
    // What's there as the step starts (or ends), held until something moves it.
    for (const [key, state] of states) for (const node of nodesOf(root, key)) running.push(node.animate([frame(state)], { duration: 0, fill: "forwards" }));
    if (plays.length) {
      const offset = before === undefined && !tapped ? wait : 0;
      for (const one of plays) {
        if (one.animation.kind === "loop") continue;
        for (const element of one.elements) {
          const key = deckStateKey(element, one.paragraph);
          const state = states.get(key);
          if (!state) continue;
          const { frames, easing } = deckAnimationKeyframes(one, state, size);
          // Forwards only: an animation waiting for its turn leaves the one before it (or the hold) showing.
          for (const node of nodesOf(root, key)) {
            const playing = node.animate(frames, { delay: offset + one.at * 1000, duration: Math.max(1, one.animation.duration * 1000), easing, fill: "forwards" });
            running.push(playing);
            if (one.animation.effect === "count") stops.push(countUp(node, playing, one.animation));
          }
          states.set(key, deckAnimationApplied(state, one));
        }
        if (one.animation.effect === "confetti") running.push(...throwConfetti(root, one, size, offset, stops));
      }
    }
    return () => {
      running.forEach((animation) => animation.cancel());
      stops.forEach((stop) => stop());
    };
  }, [build, step, animate, wait, pressed]);
}

/** Its numbers counting while an animation plays (issue #862), in the words as drawn; what's written is back when it ends or stops. */
function countUp(node: HTMLElement, playing: Animation, { duration, amount }: DeckScheduledAnimation["animation"]): () => void {
  const texts: { node: Text; written: string }[] = [];
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (/\d/.test(walk.currentNode.nodeValue ?? "")) texts.push({ node: walk.currentNode as Text, written: walk.currentNode.nodeValue! });
  let frame = 0;
  const show = (t: number) => {
    for (const text of texts) {
      const now = deckCountText(text.written, t, amount);
      if (text.node.nodeValue !== now) text.node.nodeValue = now;
    }
  };
  const tick = () => {
    const delay = Number(playing.effect?.getTiming().delay ?? 0);
    const t = Math.min(1, Math.max(0, (Number(playing.currentTime ?? 0) - delay) / Math.max(1, duration * 1000)));
    // Quick at first, then slower and slower up to the number.
    show(1 - (1 - t) ** 3);
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  node.style.fontVariantNumeric = "tabular-nums";
  tick();
  return () => {
    cancelAnimationFrame(frame);
    node.style.fontVariantNumeric = "";
    show(1);
  };
}

const CONFETTI = { pieces: 70, colors: ["#e3b04b", "#7fb7a3", "#d9785f", "#6f93c4", "#efe3c8", "#a487b8"] } as const;

/** Paper thrown up from an element, falling over the slide (issue #862): the same throw on every screen. */
function throwConfetti(root: HTMLElement, one: DeckScheduledAnimation, size: { width: number; height: number }, offset: number, stops: (() => void)[]): Animation[] {
  const layer = document.createElement("div");
  layer.dataset.confetti = "";
  layer.style.cssText = "position: absolute; inset: 0; overflow: hidden; pointer-events: none";
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const from = { x: one.box.x + one.box.w / 2, y: one.box.y + one.box.h / 2 };
  const unit = size.height / 100;
  const FRAMES = 12;
  const running = Array.from({ length: CONFETTI.pieces }, (_, index) => {
    const piece = document.createElement("i");
    const wide = (1 + random()) * unit;
    piece.style.cssText = `position: absolute; left: ${from.x}px; top: ${from.y}px; width: ${wide}px; height: ${wide * (0.4 + random() * 0.5)}px; border-radius: ${index % 3 === 0 ? "50%" : "1px"}; background: ${CONFETTI.colors[index % CONFETTI.colors.length]}; opacity: 0`;
    layer.append(piece);
    // Up and out, slowed by the air, then down to below the slide.
    const across = (random() - 0.5) * size.width * 1.1;
    const up = (0.35 + random() * 0.55) * size.height;
    const fall = size.height - from.y + up + 10 * unit;
    const [spin, flips, sway] = [(random() - 0.5) * 900, 2 + random() * 5, random() * 6];
    const top = 0.18 + random() * 0.08;
    const frames = Array.from({ length: FRAMES + 1 }, (_, step): Keyframe => {
      const t = step / FRAMES;
      const y = t < top ? -up * (1 - (1 - t / top) ** 2) : -up + fall * ((t - top) / (1 - top)) ** 1.35;
      const x = across * (1 - (1 - t) ** 3) + Math.sin(sway + t * 9) * 2.5 * unit * t;
      return { offset: t, transform: `translate(${round(x)}px, ${round(y)}px) rotate(${round(spin * t)}deg) scaleY(${round(Math.cos(flips * Math.PI * t))})`, opacity: t > 0.9 ? (1 - t) * 10 : 1 };
    });
    return piece.animate(frames, { delay: offset + one.at * 1000 + random() * 160, duration: Math.max(1, one.animation.duration * 1000 * (0.8 + random() * 0.2)), easing: "linear", fill: "none" });
  });
  root.append(layer);
  stops.push(() => layer.remove());
  void Promise.allSettled(running.map((animation) => animation.finished)).then(() => layer.remove());
  return running;
}

/** One round of a loop as transforms about its target's middle, starting and ending at rest; `far` is how far it goes. */
export function deckLoopKeyframes({ animation, box }: Pick<DeckScheduledAnimation, "animation" | "box">, size: { height: number }): Keyframe[] {
  const far = animation.amount ?? 1;
  const reach = far * size.height * 0.014;
  // About its own middle, whatever box it's drawn in.
  const [x, y] = [box.x + box.w / 2, box.y + box.h / 2];
  const about = (inner: string) => `translate(${round(x)}px, ${round(y)}px) ${inner} translate(${round(-x)}px, ${round(-y)}px)`;
  const wave = (frames: number, at: (angle: number) => string) => Array.from({ length: frames + 1 }, (_, index) => ({ offset: index / frames, transform: at((index / frames) * 2 * Math.PI) }));
  switch (animation.effect) {
    case "drift":
      // A slow wander: across once while it goes down and up twice.
      return wave(24, (a) => about(`translate(${round(Math.sin(a) * reach * 2.4)}px, ${round(Math.sin(2 * a) * reach * 0.9)}px) rotate(${round(Math.sin(a) * far)}deg)`));
    case "pulse":
      return wave(12, (a) => about(`scale(${round(1 + ((1 - Math.cos(a)) / 2) * 0.06 * far, 4)})`));
    case "sway":
      return wave(16, (a) => about(`rotate(${round(Math.sin(a) * 2.5 * far)}deg)`));
    case "spin":
      return [0, 1].map((offset) => ({ offset, transform: about(`rotate(${offset * 360 * (far < 0 ? -1 : 1)}deg)`) }));
    default:
      return wave(16, (a) => about(`translate(0px, ${round(-Math.sin(a) * reach)}px) rotate(${round(Math.sin(a + 0.8) * 0.6 * far - Math.sin(0.8) * 0.6 * far)}deg)`));
  }
}

/** When each loop began, by its slide and itself: a slide drawn again to go out (or for its next step) goes on from where it was. */
const loopsBegan = new Map<string, number>();

/**
 * What keeps moving while a slide is shown (issue #862), from its step on, on
 * top of what its other animations do (`data-loop`, inside `data-anim`).
 * Still with reduced motion, and wherever nothing plays (`animate` false).
 */
export function useDeckLoops(canvas: RefObject<HTMLElement | null>, slideId: string, build: DeckBuild | null, step: number | undefined, size: { width: number; height: number }, animate: boolean, leaving: boolean, wait: number, pressed: readonly DeckPress[]) {
  const mine = useRef(new Set<string>());
  const arrived = useRef(step);
  useLayoutEffect(() => {
    const root = canvas.current;
    if (!root || !build || step === undefined || !(animate || leaving) || !canAnimate() || reduced()) return;
    const running: Animation[] = [];
    const counts = deckPressCounts(pressed, step);
    for (const one of build.scheduled) {
      if (one.animation.kind !== "loop" || (one.press ? (counts.get(one.press.on) ?? 0) <= one.press.turn : one.step > step)) continue;
      const key = `${slideId} ${one.animation.id}`;
      const now = Number(document.timeline.currentTime ?? 0);
      const began = leaving || mine.current.has(key) ? loopsBegan.get(key) : undefined;
      // Once the slide is in, like its other animations; one still to begin is timed again (its transition found after it was first drawn).
      const start = began !== undefined && began < now ? began : now + (one.press ? one.at * 1000 : (arrived.current === step ? wait : 0) + (one.step === step ? one.at * 1000 : 0));
      loopsBegan.set(key, start);
      mine.current.add(key);
      const frames = deckLoopKeyframes(one, size);
      const duration = Math.max(200, one.animation.duration * 1000);
      for (const element of one.elements) {
        const node = root.querySelector<HTMLElement>(`[data-anim="${element}"] > [data-loop]`);
        if (!node) continue;
        const loop = node.animate(frames, { duration, iterations: Infinity, easing: "linear", composite: "add" });
        loop.startTime = start;
        running.push(loop);
      }
    }
    return () => running.forEach((animation) => animation.cancel());
  }, [build, step, animate, leaving, wait, pressed]);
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
export function useDeckCanvas(canvas: RefObject<HTMLElement | null>, phase: "in" | "out" | "still" | undefined, transition: DeckTransition | null | undefined, places: { from: DeckPlace; to: DeckPlace } | null, size: { width: number; height: number }, depths?: ReadonlyMap<string, number>) {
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
    const frames = deckCanvasKeyframes(places, phase, size, transition);
    // The slide the view comes to a detail of is gone when it's there: the detail fills the screen.
    const under = frames.map((frame) => ({ ...frame, opacity: Math.min(Number(frame.opacity), Math.max(0, (0.9 - Number(frame.offset)) / 0.3)) }));
    for (const world of worlds) running.push(world.animate(world.dataset.canvasAround === "under" ? under : frames, timing));
    // What's nearer or farther than its slide goes by faster or slower (issue #862).
    for (const [element, depth] of depths ?? []) {
      const near = worlds[0]?.querySelector<HTMLElement>(`[data-depth="${element}"]`);
      if (near) running.push(near.animate(deckDepthKeyframes(places, phase, size, depth, transition), timing));
    }
    if (ground) running.push(ground.animate([{ opacity: ground.style.opacity || 1 }, { opacity: ground.style.opacity || 1, offset: 0.15 }, { opacity: 0, offset: 0.85 }, { opacity: 0 }], timing));
    return () => running.forEach((animation) => animation.cancel());
  }, [phase, places]);
}

/** A slide's keyframes in a flight: where the view sees it, the one going gone as the view arrives, the one coming there soon after it leaves. */
export function deckCanvasKeyframes({ from, to }: { from: DeckPlace; to: DeckPlace }, phase: "in" | "out", size: { width: number; height: number }, flight?: DeckFlying): Keyframe[] {
  return Array.from({ length: FLIGHT_FRAMES + 1 }, (_, index) => {
    const offset = index / FLIGHT_FRAMES;
    const opacity = Math.min(1, Math.max(0, phase === "in" ? (offset - 0.1) / 0.3 : (0.9 - offset) / 0.3));
    return { offset, opacity, transform: deckSeenFrom(deckFlight(from, to, size, offset, flight), phase === "in" ? to : from, size) };
  });
}

/** How far an element at a depth of 1 is from its place, for each slide's width the view is from it; and the most, in slides' widths. */
const DEPTH = { share: 0.22, most: 0.45 } as const;

/** An element at its own depth in a flight (issue #862), in its slide's units: away from its place as far as the view is, the nearer the more, and in it when the view is. */
export function deckDepthKeyframes({ from, to }: { from: DeckPlace; to: DeckPlace }, phase: "in" | "out", size: { width: number; height: number }, depth: number, flight?: DeckFlying): Keyframe[] {
  const place = phase === "in" ? to : from;
  const angle = (-place.turn * Math.PI) / 180;
  return Array.from({ length: FLIGHT_FRAMES + 1 }, (_, index) => {
    const offset = index / FLIGHT_FRAMES;
    const view = deckFlight(from, to, size, offset, flight);
    const [dx, dy] = [((place.x - view.x) * size.width) / place.scale, ((place.y - view.y) * size.height) / place.scale];
    const far = Math.hypot(dx, dy);
    // Easing off to the most it goes, so a long flight doesn't throw it out of sight.
    const share = far > 0 ? (depth * DEPTH.most * size.width * Math.tanh((far * DEPTH.share) / (DEPTH.most * size.width))) / far : 0;
    return { offset, transform: `translate(${round((dx * Math.cos(angle) - dy * Math.sin(angle)) * share)}px, ${round((dx * Math.sin(angle) + dy * Math.cos(angle)) * share)}px)` };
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
