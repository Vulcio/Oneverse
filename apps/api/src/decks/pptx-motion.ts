import { DeckAnimationSchema, deckNewAnimation, generateId, ID_PREFIXES, type DeckAnimation, type DeckAnimationKind, type DeckDirection, type DeckEffect, type DeckElement, type DeckSlide, type DeckTransition } from "@oneverse/core";

/**
 * A PowerPoint slide's transition and animations read into ours (issue #652,
 * part 3). PowerPoint names an effect by its preset (presetClass, presetID,
 * presetSubtype for its direction) and plays it with behaviours; the presets
 * we have are taken as they are, the rest by what their behaviours do (a
 * fade, a wipe, a fly, a zoom), or left out when nothing of ours is close.
 * The main sequence only: an effect started by clicking a shape (a trigger)
 * is left out.
 */

/** One XML element: its name as written (`p:cTn`), its attributes, its elements. */
interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** The words directly in it (`<p:attrName>ppt_x</p:attrName>`). */
  text: string;
}

/** Enough of an XML reader for a slide's parts: elements, attributes and their words; comments skipped. */
export function readXml(xml: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  const tags = /<(\/)?([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>/g;
  let after = 0;
  for (const match of xml.matchAll(tags)) {
    stack.at(-1)!.text += xml.slice(after, match.index).trim();
    after = match.index + match[0].length;
    const [, closing, name, attributes, empty] = match;
    if (!name) continue;
    if (closing) {
      let at = stack.length - 1;
      while (at > 0 && stack[at]!.name !== name) at -= 1;
      if (at > 0) stack.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, key, double, single] of (attributes ?? "").matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[key!] = double ?? single ?? "";
    const node: XmlNode = { name, attrs, children: [], text: "" };
    stack.at(-1)!.children.push(node);
    if (!empty) stack.push(node);
  }
  return root;
}

const local = (node: XmlNode) => node.name.slice(node.name.indexOf(":") + 1);
function first(node: XmlNode, name: string): XmlNode | undefined {
  for (const one of node.children) {
    if (one.name === name) return one;
    const found = first(one, name);
    if (found) return found;
  }
  return undefined;
}
function all(node: XmlNode, name: string, into: XmlNode[] = []): XmlNode[] {
  for (const one of node.children) {
    if (one.name === name) into.push(one);
    all(one, name, into);
  }
  return into;
}
const child = (node: XmlNode | undefined, name: string) => node?.children.find((one) => one.name === name);
const ms = (value: string | undefined) => (value && /^\d+$/.test(value) ? Number(value) : 0);

/** What an effect moves: a shape by its id on the slide, some of its paragraphs, or only its background. */
export interface PptxTarget {
  spid: string;
  paragraphs?: [number, number];
  background?: boolean;
}

/** An effect read into ours, before its shape is found among the slide's elements. */
export interface PptxEffect {
  target: PptxTarget;
  kind: DeckAnimationKind;
  effect: DeckEffect;
  start: DeckAnimation["start"];
  delay: number;
  duration: number;
  direction?: DeckDirection;
  amount?: number;
  bounce?: boolean;
  /** A motion path's end, and its start when it isn't where the shape is, as shares of the slide's width and height. */
  to?: [number, number];
  from?: [number, number];
}

/** A slide's transition and effects, and how many effects it has that ours can't play. */
export interface PptxMotion {
  transition: DeckTransition | null;
  effects: PptxEffect[];
  skipped: number;
  /** Its "After": the seconds until it moves on by itself (`advTm`); null, on a click. */
  advance?: number | null;
  /** Left out of the slide show (`show="0"`). */
  hidden?: boolean;
  /** Its videos' and sounds' playing (issue #722), by their shape's id: over and over, or with no sound. */
  media?: Record<string, { loop: boolean; muted: boolean }>;
}

/** A slide's motion, from its XML. */
export function motionOf(xml: string): PptxMotion {
  const root = readXml(xml);
  const { effects, skipped } = effectsOf(root);
  const timed = all(root, "p:transition").find((transition) => transition.attrs.advTm !== undefined);
  const advance = timed ? Math.min(3600, Math.max(0, ms(timed.attrs.advTm!) / 1000)) : null;
  const hidden = all(root, "p:sld")[0]?.attrs.show === "0";
  return { transition: transitionOf(root), effects, skipped, advance: advance === null || Number.isNaN(advance) ? null : advance, hidden, media: mediaOf(root) };
}

/** How each video and sound plays (`p:video`, `p:audio` in its timing): `repeatCount="indefinite"` loops, `mute="1"` is silent. */
function mediaOf(root: XmlNode): Record<string, { loop: boolean; muted: boolean }> {
  const found: Record<string, { loop: boolean; muted: boolean }> = {};
  for (const node of [...all(root, "p:video"), ...all(root, "p:audio")]) {
    const media = child(node, "p:cMediaNode");
    const spid = media ? first(media, "p:spTgt")?.attrs.spid : undefined;
    if (!media || !spid) continue;
    found[spid] = { loop: child(media, "p:cTn")?.attrs.repeatCount === "indefinite", muted: media.attrs.mute === "1" };
  }
  return found;
}

// Transitions --------------------------------------------------------------

/** PowerPoint's side (the way the slide moves) as ours (the side it comes from). */
const COMES_FROM: Record<string, DeckDirection> = { l: "right", r: "left", u: "down", d: "up" };
const TRANSITIONS: Record<string, DeckTransition["effect"]> = { fade: "fade", cut: "none", push: "push", wipe: "wipe", cover: "cover", pull: "uncover", zoom: "zoom", dissolve: "dissolve" };
const SPEEDS: Record<string, number> = { slow: 1, med: 0.75, fast: 0.5 };

/**
 * A slide's transition: the first of its own we have (PowerPoint writes newer
 * ones with an older one to fall back on), else a fade for one we don't.
 * Morph is ours (deckMorphPairs pairs its elements). None for a transition that only
 * times the slide or plays a sound.
 */
function transitionOf(root: XmlNode): DeckTransition | null {
  const candidates = all(root, "p:transition").flatMap((transition) => transition.children.filter((one) => !["p:sndAc", "p:extLst"].includes(one.name) && !one.name.endsWith(":sndAc")).map((effect) => ({ transition, effect })));
  if (candidates.length === 0) return null;
  // Morph (PowerPoint 2019's p159:morph) before the fade it falls back to elsewhere.
  const morph = candidates.find(({ effect }) => local(effect) === "morph");
  const known = morph ?? candidates.find(({ effect }) => effect.name.startsWith("p:") && TRANSITIONS[local(effect)]);
  const { transition, effect } = known ?? candidates[0]!;
  const kind = morph ? "morph" : known ? TRANSITIONS[local(effect)]! : "fade";
  const speed = Object.entries(transition.attrs).find(([key]) => key.endsWith(":dur"))?.[1];
  const duration = Math.min(10, speed ? ms(speed) / 1000 : (SPEEDS[transition.attrs.spd ?? "fast"] ?? 0.5));
  const direction = ["push", "wipe", "cover", "uncover"].includes(kind) ? COMES_FROM[(effect.attrs.dir ?? "l").charAt(0)] : undefined;
  return { effect: kind, duration, ...(direction && direction !== "right" ? { direction } : {}) };
}

// Animations ---------------------------------------------------------------

const STARTS: Record<string, DeckAnimation["start"]> = { clickEffect: "click", withEffect: "with", afterEffect: "after" };
const CLASSES: Record<string, DeckAnimationKind> = { entr: "entrance", exit: "exit", emph: "emphasis", path: "path" };
/** presetSubtype's sides (8 left, 2 right, 1 top, 4 bottom; corners by their top or bottom). */
function sideOf(subtype: number): DeckDirection | undefined {
  if (subtype & 1) return "up";
  if (subtype & 4) return "down";
  if (subtype & 8) return "left";
  if (subtype & 2) return "right";
  return undefined;
}

/**
 * The main sequence's effects, in order; the others (triggers, sounds, media)
 * counted. PowerPoint times a click's effects from the click: its "with"
 * effects each wait their own delay from where their run starts, not from
 * the effect before as ours do. So each effect's time from its click is
 * worked out, and the click's effects are put in that order, each "with" or
 * "after" the one before by what's left between them: they play when they
 * did in PowerPoint.
 */
function effectsOf(root: XmlNode): { effects: PptxEffect[]; skipped: number } {
  const timing = first(root, "p:timing");
  if (!timing) return { effects: [], skipped: 0 };
  const clicks: { effect: PptxEffect; at: number; order: number }[][] = [];
  let skipped = 0;
  let order = 0;
  /** `click`: the main sequence's run it's in (-1 outside it); `at`: its runs' delays added up, in ms. */
  const visit = (node: XmlNode, click: number, at: number, depth: number) => {
    for (const one of node.children) {
      if (one.name !== "p:cTn") {
        visit(one, click, at, depth);
        continue;
      }
      if (one.attrs.nodeType === "mainSeq") {
        // Its runs: each a click (or one starting by itself after the one before).
        for (const run of child(one, "p:childTnLst")?.children ?? []) {
          clicks.push([]);
          visit(run, clicks.length - 1, 0, 0);
        }
        continue;
      }
      const kind = CLASSES[one.attrs.presetClass ?? ""];
      if (kind && STARTS[one.attrs.nodeType ?? ""]) {
        const read = click >= 0 ? effectOf(one, kind) : null;
        if (read) clicks[click]!.push({ effect: read, at: at + read.delay * 1000, order: order++ });
        else skipped += 1;
        continue;
      }
      // A run inside a click starts after its own delay; the click itself waits for one.
      const wait = depth > 0 ? ms(child(child(one, "p:stCondLst"), "p:cond")?.attrs.delay) : 0;
      visit(one, click, at + wait, depth + 1);
    }
  };
  visit(timing, -1, 0, 0);

  const effects: PptxEffect[] = [];
  for (const run of clicks) {
    const timed = [...run].sort((a, b) => a.at - b.at || a.order - b.order);
    timed.forEach(({ effect, at }, index) => {
      if (index === 0) {
        // How the click starts: by a click, or by itself with or after the one before.
        const how = run.reduce((earliest, one) => (one.order < earliest.order ? one : earliest)).effect.start;
        effects.push({ ...effect, start: how, delay: seconds(at) });
        return;
      }
      // What plays on and on holds nothing up (issue #862): the one before it is what this one's timed from.
      const before = timed.slice(0, index).filter((one) => one.effect.kind !== "loop").at(-1) ?? { at: 0, effect: { duration: Infinity } };
      const end = before.at + before.effect.duration * 1000;
      effects.push(at >= end ? { ...effect, start: "after", delay: seconds(at - end) } : { ...effect, start: "with", delay: seconds(at - before.at) });
    });
  }
  return { effects, skipped };
}

const seconds = (value: number) => Math.min(60, Math.round(value / 10) / 100);

/** One effect, or null when nothing of ours is close to it. */
function effectOf(node: XmlNode, kind: DeckAnimationKind): PptxEffect | null {
  const read = readEffect(node, kind);
  if (!read) return null;
  // Repeated until the slide ends (or the next click): ours that keep going (issue #862).
  const loop = node.attrs.repeatCount === "indefinite" && kind === "emphasis" ? LOOPS[read.effect] : undefined;
  if (loop) return { ...read, kind: "loop", effect: loop, amount: loop === "spin" && (read.amount ?? 1) < 0 ? -1 : undefined };
  // Its "Bounce end", on what flies in or along a path.
  const bounce = Object.entries(node.attrs).some(([name, value]) => name.endsWith(":presetBounceEnd") && Number(value) > 0);
  return bounce && (kind === "entrance" || kind === "path") ? { ...read, bounce } : read;
}
const LOOPS: Partial<Record<DeckEffect, DeckEffect>> = { pulse: "pulse", spin: "spin", teeter: "sway" };

function readEffect(node: XmlNode, kind: DeckAnimationKind): PptxEffect | null {
  const behaviours = child(node, "p:childTnLst")?.children ?? [];
  const spTgt = first(node, "p:spTgt");
  if (!spTgt?.attrs.spid) return null;
  const range = first(spTgt, "p:pRg");
  const target: PptxTarget = { spid: spTgt.attrs.spid };
  if (range) target.paragraphs = [ms(range.attrs.st), ms(range.attrs.end)];
  else if (child(spTgt, "p:bg")) target.background = true;

  const id = Number(node.attrs.presetID ?? 0);
  const subtype = Number(node.attrs.presetSubtype ?? 0);
  const delay = ms(child(child(node, "p:stCondLst"), "p:cond")?.attrs.delay) / 1000;
  let duration = 0;
  for (const behaviour of behaviours) {
    const timed = first(behaviour, "p:cTn");
    const each = ms(timed?.attrs.dur) * (timed?.attrs.autoRev === "1" ? 2 : 1) + ms(child(child(timed, "p:stCondLst"), "p:cond")?.attrs.delay);
    if (each > 1) duration = Math.max(duration, each);
  }
  const filters = behaviours.filter((one) => one.name === "p:animEffect").map((one) => one.attrs.filter ?? "");
  const moves = behaviours.filter((one) => one.name === "p:anim" && all(one, "p:attrName").some((name) => /^ppt_[xy]$/.test(name.text)));
  const scale = behaviours.find((one) => one.name === "p:animScale");
  const turn = behaviours.find((one) => one.name === "p:animRot");
  const motion = behaviours.find((one) => one.name === "p:animMotion");
  // Appear and disappear take no time; the others half a second when PowerPoint doesn't say.
  const instant = (kind === "entrance" || kind === "exit") && [1].includes(id) && duration === 0;
  const base = { target, start: STARTS[node.attrs.nodeType ?? ""]!, delay: Math.min(60, delay), duration: instant ? 0 : seconds(duration || 500) };

  if (kind === "path") {
    const ends = motion ? pathEnds(motion.attrs.path ?? "") : null;
    return ends ? { ...base, kind, effect: "line", ...ends } : null;
  }
  if (kind === "emphasis") {
    if (turn) {
      if (id === 32) return { ...base, kind, effect: "teeter" };
      const degrees = Math.round(Number(turn.attrs.by ?? 21600000) / 60000);
      return { ...base, kind, effect: "spin", ...(degrees !== 360 ? { amount: Math.max(-3600, Math.min(3600, degrees)) } : {}) };
    }
    if (scale) {
      if (first(scale, "p:cTn")?.attrs.autoRev === "1" || id === 26) return { ...base, kind, effect: "pulse" };
      const by = Number(child(scale, "p:by")?.attrs.x ?? 150000) / 100000;
      return { ...base, kind, effect: "grow", ...(by !== 1.5 && by > 0 ? { amount: Math.round(by * 100) / 100 } : {}) };
    }
    return null;
  }

  // An entrance or an exit.
  const entering = kind === "entrance";
  const named = presetEffect(id, entering);
  // Peek In slides in behind an edge: closest to a wipe from the same side.
  const wipe = filters.find((filter) => /^(wipe|slide)\(/.test(filter));
  const effect: DeckEffect = named ?? (wipe ? "wipe" : moves.length ? "fly" : filters.some((filter) => filter) ? "fade" : scale ? "zoom" : entering ? "appear" : "disappear");
  let direction: DeckDirection | undefined;
  if (effect === "fly") direction = sideOf(subtype) ?? "down";
  if (effect === "wipe") direction = sideOf(subtype) ?? WIPES[/\((\w+)\)/.exec(wipe ?? "")?.[1] ?? ""] ?? "left";
  if (effect === "float" && id === 47) direction = "down";
  const kept = direction && !(effect === "fly" && direction === "down") && !(effect === "wipe" && direction === "left") ? { direction } : {};
  return { ...base, kind, effect, ...kept };
}

/** A filter's wipe (the way it moves) as the side it comes from. */
const WIPES: Record<string, DeckDirection> = { right: "left", left: "right", down: "up", up: "down", fromLeft: "left", fromRight: "right", fromTop: "up", fromBottom: "down" };

/** The presets of ours, by PowerPoint's number: Appear, Fly, Fade, Wipe, Zoom, Grow/Shrink & Turn, Float (Ascend, Descend). */
function presetEffect(id: number, entering: boolean): DeckEffect | undefined {
  switch (id) {
    case 1:
      return entering ? "appear" : "disappear";
    case 2:
      return "fly";
    case 10:
      return "fade";
    case 22:
      return "wipe";
    case 23:
    case 53:
      return "zoom";
    case 31:
      return entering ? "grow" : "shrink";
    case 30:
    case 42:
    case 47:
      return "float";
    default:
      return undefined;
  }
}

/** Where a motion path ends, and starts when it isn't where the shape is, as shares of the slide (PowerPoint writes "M 0 0 L 0.25 0 E"). */
export function pathEnds(path: string): { to: [number, number]; from?: [number, number] } | null {
  const numbers = path.match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) ?? [];
  if (numbers.length < 4 || !numbers.every(Number.isFinite)) return null;
  const round = (value: number) => Math.round(value * 10000) / 10000 || 0;
  const to: [number, number] = [round(numbers.at(-2)!), round(numbers.at(-1)!)];
  const from: [number, number] = [round(numbers[0]!), round(numbers[1]!)];
  return Math.abs(from[0]) < 0.001 && Math.abs(from[1]) < 0.001 ? { to } : { to, from };
}

// Onto the slide -----------------------------------------------------------

/**
 * A slide's motion put on the slide read from the same PowerPoint: each
 * effect on the elements its shape became (`shapes`: a shape's id to theirs).
 * A shape that became more than one element (a filled box and its words, a
 * group) is grouped to move as one. A text box's paragraphs played one at a
 * time become one animation by paragraph. `size` is the slide in canvas units.
 * Returns the slide, and how many effects were left out.
 */
export function withMotion(slide: DeckSlide, motion: PptxMotion | undefined, shapes: Map<string, string[]>, size: { width: number; height: number }): { slide: DeckSlide; left: number } {
  if (!motion) return { slide, left: 0 };
  let left = motion.skipped;
  const elements = new Map(slide.elements.map((element) => [element.id, element]));
  const groups = new Map<string, string>();
  const regrouped = new Map<string, string>();
  const animations: DeckAnimation[] = [];

  /** The element or group an effect moves; null when its shape isn't on the slide. */
  const targetOf = (target: PptxTarget): { id: string; text?: DeckElement } | null => {
    const ids = (shapes.get(target.spid) ?? []).filter((id) => elements.has(id));
    if (ids.length === 0) return null;
    const words = ids.map((id) => elements.get(id)!).filter((element) => element.kind === "text");
    if (target.paragraphs && words.length === 1) return { id: words[0]!.id, text: words[0] };
    const chosen = target.background ? ids.filter((id) => elements.get(id)!.kind !== "text") : ids;
    if (chosen.length === 0) return null;
    if (chosen.length === 1) return { id: chosen[0]! };
    const key = chosen.join(" ");
    let group = groups.get(key);
    if (!group) {
      // Its elements' own group when they already make one, else a new one.
      const own = new Set(chosen.map((id) => elements.get(id)!.group));
      const shared = own.size === 1 ? [...own][0] : undefined;
      group = shared && slide.elements.filter((element) => element.group === shared).length === chosen.length ? shared : generateId(ID_PREFIXES.slideGroup);
      groups.set(key, group);
      for (const id of chosen) regrouped.set(id, group);
    }
    return { id: group };
  };

  for (let index = 0; index < motion.effects.length; index += 1) {
    const effect = motion.effects[index]!;
    const target = targetOf(effect.target);
    if (!target) {
      left += 1;
      continue;
    }
    // The same effect on the next paragraphs of the same words, each on a click or after the one before: one animation by paragraph.
    let byParagraph = false;
    if (target.text && effect.target.paragraphs) {
      let next = index + 1;
      while (next < motion.effects.length) {
        const after = motion.effects[next]!;
        if (after.target.spid !== effect.target.spid || !after.target.paragraphs || after.kind !== effect.kind || after.effect !== effect.effect || after.start === "with") break;
        next += 1;
      }
      const paragraphs = target.text.kind === "text" ? target.text.paragraphs.filter((paragraph) => paragraph.runs.some((run) => run.text.trim())).length : 0;
      byParagraph = next - index > 1 && next - index === paragraphs;
      if (next - index > 1) index = next - 1;
    }
    const made = deckNewAnimation(target.id, effect.kind, effect.effect);
    const animation = DeckAnimationSchema.safeParse({
      ...made,
      start: effect.start,
      delay: effect.delay,
      duration: effect.duration,
      ...(effect.direction ? { direction: effect.direction } : {}),
      ...(effect.amount !== undefined ? { amount: effect.amount } : {}),
      ...(effect.bounce ? { bounce: true } : {}),
      ...(effect.to ? { to: [Math.round(effect.to[0] * size.width), Math.round(effect.to[1] * size.height)] } : {}),
      ...(effect.from ? { from: [Math.round(effect.from[0] * size.width), Math.round(effect.from[1] * size.height)] } : {}),
      ...(byParagraph ? { byParagraph } : {}),
    });
    if (animation.success) animations.push(animation.data);
    else left += 1;
  }

  // Its videos and sounds play as they did: over and over, or silent.
  const playing = new Map<string, { loop: boolean; muted: boolean }>();
  for (const [spid, how] of Object.entries(motion.media ?? {})) for (const id of shapes.get(spid) ?? []) playing.set(id, how);
  const placed = slide.elements.map((element): DeckElement => {
    const grouped = regrouped.has(element.id) ? { ...element, group: regrouped.get(element.id)! } : element;
    const how = playing.get(element.id);
    if (!how) return grouped;
    if (grouped.kind === "video") return { ...grouped, loop: how.loop, muted: how.muted };
    if (grouped.kind === "sound") return { ...grouped, loop: how.loop };
    return grouped;
  });
  return {
    slide: {
      ...slide,
      elements: placed,
      ...(motion.transition ? { transition: motion.transition } : {}),
      ...(animations.length ? { animations } : {}),
      ...(typeof motion.advance === "number" ? { seconds: motion.advance } : {}),
      ...(motion.hidden ? { hidden: true } : {}),
    },
    left,
  };
}
