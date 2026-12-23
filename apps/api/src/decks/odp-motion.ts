import type { OdpProps } from "./odp-styles.js";
import { allOf, childOf, elementsOf, millisecondsOf, type OdpNode } from "./odp-xml.js";

// Transitions ----------------------------------------------------------------

/** The side a transition comes from in its subtype, as the way a .pptx's moves. */
function wayOf(subtype: string): string {
  if (/fromTop|topToBottom|fromTopLeft/.test(subtype)) return "d";
  if (/fromBottom|bottomToTop/.test(subtype)) return "u";
  if (/fromRight|rightToLeft/.test(subtype)) return "l";
  return "r";
}
const OPPOSITE: Record<string, string> = { d: "u", u: "d", l: "r", r: "l" };

/** Old OpenOffice's names for them (`presentation:transition-style`), as the animation standard's. */
function olderTransition(style: string): { type: string; subtype: string } | null {
  if (!style || style === "none") return null;
  const side = /from-(left|top|right|bottom)/.exec(style)?.[1];
  const subtype = side ? `from${side[0]!.toUpperCase()}${side.slice(1)}` : "";
  if (style.startsWith("fade")) return { type: "barWipe", subtype };
  if (style.startsWith("move")) return { type: "slideWipe", subtype };
  if (style.startsWith("uncover")) return { type: "slideWipe", subtype: `${subtype} reverse` };
  if (style === "dissolve") return { type: "dissolve", subtype };
  return { type: "fade", subtype };
}

/** How a slide comes in and moves on, and whether the show leaves it out. */
export function transitionXml(page: OdpProps, slide: OdpNode): { xml: string; hidden: boolean } {
  // Newer files say it beside the slide's animations, with how long it takes.
  const first = elementsOf(childOf(slide, "anim:par")).flatMap((one) => (one.attrs["smil:begin"]?.endsWith(".begin") ? elementsOf(one) : [])).find((one) => one.name === "anim:transitionFilter")?.attrs;
  const older = page["smil:type"] ? null : olderTransition(page["presentation:transition-style"] ?? "");
  const type = first?.["smil:type"] ?? page["smil:type"] ?? older?.type;
  const subtype = first?.["smil:subtype"] ?? page["smil:subtype"] ?? older?.subtype ?? "";
  const reversed = (first?.["smil:direction"] ?? page["smil:direction"]) === "reverse" || subtype.endsWith("reverse");
  const way = wayOf(subtype);
  let effect = "";
  if (type === "fade") effect = "<p:fade/>";
  else if (type === "dissolve") effect = "<p:dissolve/>";
  else if (type === "pushWipe") effect = `<p:push dir="${way}"/>`;
  else if (type === "slideWipe") effect = reversed ? `<p:pull dir="${OPPOSITE[way]}"/>` : `<p:cover dir="${way}"/>`;
  else if (type === "barWipe") effect = `<p:wipe dir="${reversed ? OPPOSITE[way] : way}"/>`;
  else if (type === "irisWipe" || type === "zoom") effect = "<p:zoom/>";
  // One Slides has nothing like comes in as a fade.
  else if (type) effect = "<p:random/>";
  const speed = { slow: "slow", fast: "fast" }[page["presentation:transition-speed"] ?? ""] ?? "med";
  const duration = millisecondsOf(first?.["smil:dur"]);
  const after = page["presentation:transition-type"] === "automatic" ? (millisecondsOf(page["presentation:duration"]) ?? 0) : null;
  const timed = after === null ? "" : ` advTm="${Math.min(3_600_000, after)}"`;
  return { xml: effect || timed ? `<p:transition spd="${speed}"${duration ? ` xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" p14:dur="${Math.min(10_000, duration)}"` : ""}${timed}>${effect}</p:transition>` : "", hidden: page["presentation:visibility"] === "hidden" };
}

// Animations -----------------------------------------------------------------

/** Where an animation's shape or paragraph is on the slide written. */
export interface OdpTarget {
  shape: number;
  paragraph?: number;
}

const STARTS: Record<string, string> = { "on-click": "clickEffect", "with-previous": "withEffect", "after-previous": "afterEffect" };
const CLASSES: Record<string, string> = { entrance: "entr", exit: "exit", emphasis: "emph", "motion-path": "path" };
/** LibreOffice's names for the effects Slides has, as PowerPoint's numbers. */
const PRESETS: Record<string, number> = {
  appear: 1, "fly-in": 2, "fly-in-slow": 2, "fly-out": 2, "crawl-in": 2, "crawl-out": 2, "peek-in": 22, "peek-out": 22, disappear: 1, "fade-in": 10, "fade-out": 10, wipe: 22, zoom: 23, "basic-zoom": 23, "fade-in-and-zoom": 53, "fade-out-and-zoom": 53,
  ascend: 42, descend: 47, "rise-up": 42, float: 30, "turn-and-grow": 31, "turns-and-shrink": 31, spin: 8, "grow-and-shrink": 6, teeter: 32, "flash-bulb": 26,
};
const SIDES: [RegExp, number][] = [[/top/, 1], [/bottom/, 4], [/left/, 8], [/right/, 2]];

/** A slide's animations as a .pptx's timing: each effect in the run and at the time it has here. `targets`: what each id is on the slide. */
export function timingXml(slide: OdpNode, targets: Map<string, OdpTarget>): string {
  const sequences = allOf(childOf(slide, "anim:par"), "anim:seq");
  const main = sequences.find((one) => one.attrs["presentation:node-type"] === "main-sequence");
  const isEffect = (node: OdpNode) => !!CLASSES[node.attrs["presentation:preset-class"] ?? ""] && !!STARTS[node.attrs["presentation:node-type"] ?? ""];
  const effects = (node: OdpNode): string =>
    elementsOf(node)
      .map((one) => {
        if (one.name !== "anim:par" && one.name !== "anim:iterate" && one.name !== "anim:seq") return "";
        if (isEffect(one)) return effectXml(one, targets);
        const inside = effects(one);
        return inside && `<p:par><p:cTn><p:stCondLst><p:cond delay="${millisecondsOf(one.attrs["smil:begin"]) ?? 0}"/></p:stCondLst><p:childTnLst>${inside}</p:childTnLst></p:cTn></p:par>`;
      })
      .join("");
  const runs = main ? effects(main) : "";
  // Those a click on a shape starts: said, so they're counted among what's left out.
  const others = sequences.filter((one) => one !== main).map(effects).join("");
  if (!runs && !others) return "";
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn id="2" nodeType="mainSeq"><p:childTnLst>${runs}</p:childTnLst></p:cTn></p:seq>${others}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}

function effectXml(effect: OdpNode, targets: Map<string, OdpTarget>): string {
  const { attrs } = effect;
  const inside = [effect, ...["anim:set", "anim:animate", "anim:animateTransform", "anim:animateMotion", "anim:animateColor", "anim:transitionFilter", "anim:iterate"].flatMap((name) => allOf(effect, name))];
  const named = inside.map((one) => targets.get(one.attrs["smil:targetElement"] ?? "")).find((one) => one);
  const part = inside.map((one) => one.attrs["anim:sub-item"]).find((one) => one);
  const target = `<p:tgtEl><p:spTgt spid="${named?.shape ?? 0}">${named?.paragraph !== undefined ? `<p:txEl><p:pRg st="${named.paragraph}" end="${named.paragraph}"/></p:txEl>` : part === "background" ? "<p:bg/>" : ""}</p:spTgt></p:tgtEl>`;
  const kind = CLASSES[attrs["presentation:preset-class"]!]!;
  const name = (attrs["presentation:preset-id"] ?? "").replace(/^ooo-(entrance|exit|emphasis|motionpath)-/, "");
  const sides = (attrs["presentation:preset-sub-type"] ?? "").toLowerCase();
  const side = SIDES.reduce((sum, [word, value]) => (word.test(sides) ? sum + value : sum), 0);
  const twice = attrs["smil:autoReverse"] === "true" ? ' autoRev="1"' : "";
  const timed = (one: OdpNode) => `<p:cBhvr><p:cTn dur="${Math.max(1, millisecondsOf(one.attrs["smil:dur"]) ?? 1)}"${twice}><p:stCondLst><p:cond delay="${millisecondsOf(one.attrs["smil:begin"]) ?? 0}"/></p:stCondLst></p:cTn>${target}`;
  const behaviours = inside.slice(1).map((one) => {
    const attribute = one.attrs["smil:attributeName"] ?? "";
    switch (one.name) {
      case "anim:transitionFilter":
        return `<p:animEffect transition="${kind === "exit" ? "out" : "in"}" filter="${one.attrs["smil:type"] === "barWipe" ? `wipe(${wipedFrom(one)})` : "fade"}">${timed(one)}</p:cBhvr></p:animEffect>`;
      case "anim:animate":
        return /^[xy](,[xy])?$/.test(attribute) ? `<p:anim>${timed(one)}<p:attrNameLst><p:attrName>ppt_${attribute[0]}</p:attrName></p:attrNameLst></p:cBhvr></p:anim>` : /^(width|height)/.test(attribute) ? `<p:animScale>${timed(one)}</p:cBhvr></p:animScale>` : "";
      case "anim:animateTransform": {
        const by = (one.attrs["smil:by"] ?? "").split(",").map(Number);
        if (one.attrs["svg:type"] === "rotate") return `<p:animRot by="${Math.round((by[0] || 360) * 60000)}">${timed(one)}</p:cBhvr></p:animRot>`;
        if (one.attrs["svg:type"] !== "scale") return "";
        // What it grows by, on top of the size it has.
        const [x, y] = by[0] ? [1 + by[0], 1 + (by[1] ?? by[0])] : (one.attrs["smil:to"] ?? "1.5,1.5").split(",").map((value) => Number(value) || 1.5);
        return `<p:animScale>${timed(one)}</p:cBhvr><p:by x="${Math.round(x! * 100000)}" y="${Math.round((y ?? x!) * 100000)}"/></p:animScale>`;
      }
      case "anim:animateMotion": {
        const path = (one.attrs["svg:path"] ?? "").replace(/[^\w\s.,+-]/g, "");
        return `<p:animMotion path="${path}">${timed(one)}</p:cBhvr></p:animMotion>`;
      }
      default:
        return "";
    }
  });
  // What only shows it once the rest is over says how long that is, when nothing else does.
  const waits = Math.max(0, ...inside.map((one) => (one.name === "anim:set" ? (millisecondsOf(one.attrs["smil:begin"]) ?? 0) : 0)));
  if (kind === "exit" && waits && !behaviours.some((one) => one)) behaviours.push(`<p:set><p:cBhvr><p:cTn dur="${waits}"/>${target}</p:cBhvr></p:set>`);
  return `<p:par><p:cTn presetID="${PRESETS[name] ?? 0}" presetClass="${kind}" presetSubtype="${side}" nodeType="${STARTS[attrs["presentation:node-type"]!]}"><p:stCondLst><p:cond delay="${millisecondsOf(attrs["smil:begin"]) ?? 0}"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn dur="1"/>${target}</p:cBhvr></p:set>${behaviours.join("")}</p:childTnLst></p:cTn></p:par>`;
}

/** The way a wipe moves, as a .pptx's filter names it. */
function wipedFrom(filter: OdpNode): string {
  const back = filter.attrs["smil:direction"] === "reverse";
  if (/topToBottom/.test(filter.attrs["smil:subtype"] ?? "")) return back ? "up" : "down";
  return back ? "left" : "right";
}
