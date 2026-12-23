import { deckSlideBuild, newDeckSlide, type DeckElement } from "@oneverse/core";
import { describe, expect, it } from "vite-plus/test";
import { motionOf, pathEnds, readXml, withMotion } from "./pptx-motion.js";

// A slide's timing as PowerPoint writes it: the main sequence, a group a click, each effect with its behaviours.
interface Effect {
  id: number;
  cls: string;
  node?: string;
  sub?: number;
  delay?: number;
  spid?: string;
  paragraph?: number;
  body?: string;
  /** More attributes on the effect itself. */
  attrs?: string;
}
const target = (one: Effect) => `<p:tgtEl><p:spTgt spid="${one.spid ?? "4"}">${one.paragraph === undefined ? "" : `<p:txEl><p:pRg st="${one.paragraph}" end="${one.paragraph}"/></p:txEl>`}</p:spTgt></p:tgtEl>`;
const behaviour = (one: Effect, inner: string) => inner.replaceAll("TARGET", target(one));
const effect = (one: Effect, index: number) =>
  `<p:par><p:cTn id="${10 + index}" presetID="${one.id}" presetClass="${one.cls}" presetSubtype="${one.sub ?? 0}"${one.attrs ? ` ${one.attrs}` : ""} fill="hold" nodeType="${one.node ?? "clickEffect"}"><p:stCondLst><p:cond delay="${one.delay ?? 0}"/></p:stCondLst><p:childTnLst>${behaviour(one, one.body ?? '<p:set><p:cBhvr><p:cTn dur="1"/>TARGET</p:cBhvr></p:set>')}</p:childTnLst></p:cTn></p:par>`;
const timing = (effects: Effect[], extra = "") =>
  `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${effects
    .map((one, index) => `<p:par><p:cTn id="${100 + index}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>${effect(one, index)}</p:childTnLst></p:cTn></p:par>`)
    .join("")}</p:childTnLst></p:cTn></p:seq>${extra}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
const slideXml = (inside: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:p="x"><p:cSld><p:spTree/></p:cSld>${inside}</p:sld>`;

const FADE = '<p:set><p:cBhvr><p:cTn dur="1"/>TARGET</p:cBhvr></p:set><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn dur="750"/>TARGET</p:cBhvr></p:animEffect>';
const FLY = '<p:set><p:cBhvr><p:cTn dur="1"/>TARGET</p:cBhvr></p:set><p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn dur="500" fill="hold"/>TARGET<p:attrNameLst><p:attrName>ppt_x</p:attrName></p:attrNameLst></p:cBhvr></p:anim>';

describe("an XML reader enough for a slide", () => {
  it("reads elements, attributes and their words", () => {
    const root = readXml('<?xml version="1.0"?><a:b x="1" y=\'2\'><!-- note --><a:c/><a:d>ppt_x</a:d></a:b>');
    expect(root.children[0]).toMatchObject({ name: "a:b", attrs: { x: "1", y: "2" }, children: [{ name: "a:c", children: [] }, { name: "a:d", text: "ppt_x" }] });
  });
});

describe("a PowerPoint slide's transition (issue #652)", () => {
  const transition = (inside: string) => motionOf(slideXml(inside)).transition;

  it("takes the ones we have, with their side and speed", () => {
    expect(transition('<p:transition spd="med"><p:fade/></p:transition>')).toEqual({ effect: "fade", duration: 0.75 });
    // PowerPoint writes the way the slide moves; ours, where it comes from.
    expect(transition('<p:transition spd="slow"><p:push dir="u"/></p:transition>')).toEqual({ effect: "push", duration: 1, direction: "down" });
    expect(transition('<p:transition><p:wipe dir="r"/></p:transition>')).toEqual({ effect: "wipe", duration: 0.5, direction: "left" });
    expect(transition("<p:transition><p:cover/></p:transition>")).toEqual({ effect: "cover", duration: 0.5 });
    expect(transition('<p:transition><p:pull dir="d"/></p:transition>')).toEqual({ effect: "uncover", duration: 0.5, direction: "up" });
    expect(transition('<p:transition xmlns:p14="y" p14:dur="1200"><p:zoom/></p:transition>')).toEqual({ effect: "zoom", duration: 1.2 });
    expect(transition("<p:transition><p:cut/></p:transition>")).toEqual({ effect: "none", duration: 0.5 });
  });

  it("falls back to PowerPoint's own fallback, else a fade", () => {
    expect(transition('<mc:AlternateContent><mc:Choice Requires="p14"><p:transition p14:dur="2000"><p14:vortex dir="r"/></p:transition></mc:Choice><mc:Fallback><p:transition><p:push dir="d"/></p:transition></mc:Fallback></mc:AlternateContent>')).toEqual({ effect: "push", duration: 0.5, direction: "up" });
    expect(transition('<p:transition spd="slow"><p:randomBar/></p:transition>')).toEqual({ effect: "fade", duration: 1 });
    // brice's "40 ans Emilie" deck: Dissolve, 1.5 s, written with a fade to fall back on.
    expect(transition('<mc:AlternateContent><mc:Choice Requires="p14"><p:transition spd="slow" advClick="1" p14:dur="1500"><p:dissolve/></p:transition></mc:Choice><mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>')).toEqual({ effect: "dissolve", duration: 1.5 });
    expect(transition('<mc:AlternateContent><mc:Choice Requires="p159"><p:transition spd="slow" p14:dur="2000"><p159:morph option="byObject"/></p:transition></mc:Choice><mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>')).toEqual({ effect: "morph", duration: 2 });
  });

  it("has none when the slide only times itself or plays a sound", () => {
    expect(transition('<p:transition advTm="3000"/>')).toBeNull();
    expect(transition('<p:transition><p:sndAc><p:stSnd><p:snd r:embed="rId2"/></p:stSnd></p:sndAc></p:transition>')).toBeNull();
    expect(transition("")).toBeNull();
  });
});

describe("a PowerPoint slide's timing and hiding", () => {
  it("reads After as the seconds it stays, wherever PowerPoint wrote it", () => {
    expect(motionOf(slideXml('<p:transition advTm="3000"/>')).advance).toBe(3);
    expect(motionOf(slideXml('<mc:AlternateContent><mc:Choice Requires="p14"><p:transition spd="slow" p14:dur="1500" advTm="2500"><p:dissolve/></p:transition></mc:Choice><mc:Fallback><p:transition spd="slow" advTm="2500"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>')).advance).toBe(2.5);
    expect(motionOf(slideXml('<p:transition advTm="0"/>')).advance).toBe(0);
    expect(motionOf(slideXml('<p:transition spd="slow"><p:fade/></p:transition>')).advance).toBeNull();
  });

  it("keeps a hidden slide hidden, and the time on the slide", () => {
    const hidden = motionOf(slideXml("").replace("<p:sld ", '<p:sld show="0" '));
    expect(hidden.hidden).toBe(true);
    expect(motionOf(slideXml("")).hidden).toBe(false);
    const slide = newDeckSlide();
    const { slide: made } = withMotion(slide, { ...hidden, advance: 4 }, new Map(), { width: 1920, height: 1080 });
    expect(made).toMatchObject({ hidden: true, seconds: 4 });
  });
});

describe("a PowerPoint slide's animations (issue #652)", () => {
  const effects = (list: Effect[], extra?: string) => motionOf(slideXml(timing(list, extra)));

  it("reads entrances and exits by their preset, their side from its subtype", () => {
    const read = effects([
      { id: 10, cls: "entr", body: FADE },
      { id: 2, cls: "entr", sub: 8, body: FLY, node: "afterEffect", delay: 250 },
      { id: 2, cls: "entr", sub: 4, body: FLY, node: "withEffect" },
      { id: 22, cls: "entr", sub: 1 },
      { id: 53, cls: "entr", sub: 16 },
      { id: 42, cls: "entr" },
      { id: 47, cls: "exit" },
      { id: 1, cls: "exit" },
      { id: 31, cls: "exit" },
    ]);
    expect(read.skipped).toBe(0);
    expect(read.effects.map(({ kind, effect, start, delay, duration, direction }) => [kind, effect, start, delay, duration, direction ?? null])).toEqual([
      ["entrance", "fade", "click", 0, 0.75, null],
      ["entrance", "fly", "after", 0.25, 0.5, "left"],
      // From the bottom is ours when left out.
      ["entrance", "fly", "with", 0, 0.5, null],
      ["entrance", "wipe", "click", 0, 0.5, "up"],
      ["entrance", "zoom", "click", 0, 0.5, null],
      ["entrance", "float", "click", 0, 0.5, null],
      ["exit", "float", "click", 0, 0.5, "down"],
      // Appear and disappear take no time.
      ["exit", "disappear", "click", 0, 0, null],
      ["exit", "shrink", "click", 0, 0.5, null],
    ]);
  });

  it("plays a click's effects when PowerPoint did: its delays are from where their run starts", () => {
    // One click: a run at once (a shape appears, then each 50 ms another blinks), then a run 1 s after it starts.
    const run = (delay: number, list: Effect[]) => `<p:par><p:cTn id="${200 + delay}" fill="hold"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst><p:childTnLst>${list.map(effect).join("")}</p:childTnLst></p:cTn></p:par>`;
    const click = `<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst>${run(0, [
      { id: 10, cls: "entr", node: "withEffect", body: FADE },
      { id: 1, cls: "entr", node: "withEffect", delay: 100, spid: "5" },
      { id: 1, cls: "exit", node: "withEffect", delay: 50, spid: "6" },
    ])}${run(1000, [{ id: 1, cls: "exit", node: "afterEffect", spid: "5" }])}</p:childTnLst></p:cTn></p:par>`;
    const read = motionOf(slideXml(`<p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn id="2" nodeType="mainSeq"><p:childTnLst>${click}</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`));
    expect(read.effects.map(({ target, effect, start, delay, duration }) => [target.spid, effect, start, delay, duration])).toEqual([
      ["4", "fade", "with", 0, 0.75],
      ["6", "disappear", "with", 0.05, 0],
      ["5", "appear", "after", 0.05, 0],
      // At 1 s: 0.9 s after the effect before it (whose own end is what ours wait for).
      ["5", "disappear", "after", 0.9, 0],
    ]);
  });

  it("reads a preset we don't have by what it does", () => {
    const read = effects([
      { id: 16, cls: "entr", body: '<p:animEffect transition="in" filter="barn(inVertical)"><p:cBhvr><p:cTn dur="500"/>TARGET</p:cBhvr></p:animEffect><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn dur="500"/>TARGET</p:cBhvr></p:animEffect>' },
      { id: 18, cls: "entr", body: '<p:animEffect transition="in" filter="wipe(down)"><p:cBhvr><p:cTn dur="500"/>TARGET</p:cBhvr></p:animEffect>' },
      { id: 37, cls: "exit", body: FLY },
      { id: 3, cls: "exit" },
    ]);
    expect(read.effects.map(({ effect, direction }) => [effect, direction ?? null])).toEqual([
      ["fade", null],
      ["wipe", "up"],
      ["fly", null],
      ["disappear", null],
    ]);
  });

  it("reads emphasis and motion paths, and leaves out what we have nothing close to", () => {
    const read = effects([
      { id: 8, cls: "emph", body: '<p:animRot by="-10800000"><p:cBhvr><p:cTn dur="2000"/>TARGET</p:cBhvr></p:animRot>' },
      { id: 6, cls: "emph", body: '<p:animScale><p:cBhvr><p:cTn dur="2000"/>TARGET</p:cBhvr><p:by x="200000" y="200000"/></p:animScale>' },
      { id: 26, cls: "emph", body: '<p:animScale><p:cBhvr><p:cTn dur="250" autoRev="1"/>TARGET</p:cBhvr><p:by x="105000" y="105000"/></p:animScale>' },
      { id: 32, cls: "emph", body: '<p:animRot by="120000"><p:cBhvr><p:cTn dur="100" autoRev="1"/>TARGET</p:cBhvr></p:animRot>' },
      { id: 1, cls: "emph", body: '<p:animClr clrSpc="rgb"><p:cBhvr><p:cTn dur="2000"/>TARGET</p:cBhvr><p:to><a:srgbClr val="FF0000"/></p:to></p:animClr>' },
      { id: 0, cls: "path", body: '<p:animMotion origin="layout" path="M 0 0 L 0.25 -0.1 E" pathEditMode="relative"><p:cBhvr><p:cTn dur="2000"/>TARGET</p:cBhvr></p:animMotion>' },
    ]);
    expect(read.skipped).toBe(1);
    expect(read.effects.map(({ kind, effect, duration, amount, to }) => [kind, effect, duration, amount ?? null, to ?? null])).toEqual([
      ["emphasis", "spin", 2, -180, null],
      ["emphasis", "grow", 2, 2, null],
      ["emphasis", "pulse", 0.5, null, null],
      ["emphasis", "teeter", 0.2, null, null],
      ["path", "line", 2, null, [0.25, -0.1]],
    ]);
  });

  it("keeps going what repeats until the slide ends, and bounces what has a bounce end (issue #862)", () => {
    const spin = (by: number) => `<p:animRot by="${by}"><p:cBhvr><p:cTn dur="4000"/>TARGET</p:cBhvr></p:animRot>`;
    const read = effects([
      { id: 8, cls: "emph", attrs: 'repeatCount="indefinite"', body: spin(21600000) },
      { id: 8, cls: "emph", attrs: 'repeatCount="indefinite"', body: spin(-21600000) },
      { id: 8, cls: "emph", attrs: 'repeatCount="3000"', body: spin(21600000) },
      { id: 32, cls: "emph", attrs: 'repeatCount="indefinite"', body: spin(120000) },
      { id: 2, cls: "entr", sub: 8, attrs: 'p14:presetBounceEnd="40000"', body: FLY },
    ]);
    expect(read.effects.map(({ kind, effect, duration, amount, bounce }) => [kind, effect, duration, amount ?? null, bounce ?? false])).toEqual([
      ["loop", "spin", 4, null, false],
      ["loop", "spin", 4, -1, false],
      ["emphasis", "spin", 4, null, false],
      ["loop", "sway", 4, null, false],
      ["entrance", "fly", 0.5, null, true],
    ]);
  });

  it("leaves out effects a click on a shape starts", () => {
    const trigger = `<p:seq concurrent="1" nextAc="seek"><p:cTn id="50" nodeType="interactiveSeq"><p:childTnLst>${effect({ id: 10, cls: "entr", body: FADE }, 40)}</p:childTnLst></p:cTn></p:seq>`;
    const read = effects([{ id: 10, cls: "entr", body: FADE }], trigger);
    expect(read.effects).toHaveLength(1);
    expect(read.skipped).toBe(1);
  });

  it("finds a motion path's end, and its start when it isn't where the shape is", () => {
    expect(pathEnds("M 0 0 L 0.25 0 E")).toEqual({ to: [0.25, 0] });
    expect(pathEnds("M 0 0 C 0.1 0.2 0.3 0.4 0.5 -0.6 E")).toEqual({ to: [0.5, -0.6] });
    expect(pathEnds("M 0 0 L 1.5e-2 3E-1 E")).toEqual({ to: [0.015, 0.3] });
    // Comes up into place from below, as PowerPoint writes it.
    expect(pathEnds("M -4.16667E-6 0.45787 L -4.16667E-6 -0.00139 ")).toEqual({ to: [0, -0.0014], from: [0, 0.4579] });
    expect(pathEnds("E")).toBeNull();
  });
});

describe("a PowerPoint slide's videos and sounds (issue #722)", () => {
  const media = (kind: string, spid: string, attributes: string, repeat = "") => `<p:${kind}><p:cMediaNode ${attributes}><p:cTn id="9" fill="hold"${repeat}/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cMediaNode></p:${kind}>`;
  const timing = (inner: string) => slideXml(`<p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`);

  it("reads whether each plays over and over, or silent", () => {
    const read = motionOf(timing(media("video", "3", 'vol="80000" mute="1"') + media("audio", "4", 'vol="80000"', ' repeatCount="indefinite"')));
    expect(read.media).toEqual({ "3": { loop: false, muted: true }, "4": { loop: true, muted: false } });
    expect(read.skipped).toBe(0);
  });

  it("plays them so on the elements they became", () => {
    const slide = newDeckSlide({
      elements: [
        { id: "el_clip", kind: "video", file: "file_clip", x: 0, y: 0, w: 100, h: 100, fit: "contain", loop: false, muted: false },
        { id: "el_bell", kind: "sound", file: "file_bell", x: 0, y: 0, w: 10, h: 10, loop: false },
      ],
    });
    const { slide: made } = withMotion(slide, motionOf(timing(media("video", "3", 'mute="1"', ' repeatCount="indefinite"') + media("audio", "4", "", ' repeatCount="indefinite"'))), new Map([["3", ["el_clip"]], ["4", ["el_bell"]]]), { width: 1920, height: 1080 });
    expect(made.elements).toMatchObject([{ kind: "video", loop: true, muted: true }, { kind: "sound", loop: true }]);
  });
});

describe("a PowerPoint slide's motion put on its elements (issue #652)", () => {
  const box = (id: string, kind: "text" | "shape", extra: object = {}) => ({ id, x: 0, y: 0, w: 100, h: 100, ...(kind === "text" ? { kind, paragraphs: [{ runs: [{ text: "One" }] }, { runs: [{ text: "Two" }] }, { runs: [{ text: " " }] }, { runs: [{ text: "Three" }] }] } : { kind, shape: "rect", fill: "#ff0000" }), ...extra }) as DeckElement;
  const slide = newDeckSlide({ elements: [box("el_fill", "shape"), box("el_words", "text"), box("el_alone", "shape")] });
  const shapes = new Map([
    ["4", ["el_fill", "el_words"]],
    ["5", ["el_alone"]],
  ]);
  const size = { width: 1920, height: 1080 };

  it("groups a shape that became more than one element, and moves a path in canvas units", () => {
    const { slide: moved, left } = withMotion(
      slide,
      {
        transition: { effect: "push", duration: 0.5 },
        effects: [
          { target: { spid: "4" }, kind: "entrance", effect: "fade", start: "click", delay: 0, duration: 0.5 },
          { target: { spid: "5" }, kind: "path", effect: "line", start: "with", delay: 0.5, duration: 1, to: [0.25, -0.1], from: [0, 0.5] },
          { target: { spid: "9" }, kind: "entrance", effect: "fade", start: "click", delay: 0, duration: 0.5 },
        ],
        skipped: 2,
      },
      shapes,
      size,
    );
    expect(left).toBe(3);
    expect(moved.transition).toEqual({ effect: "push", duration: 0.5 });
    const group = moved.elements[0]!.group!;
    expect(group).toMatch(/^grp_/);
    expect(moved.elements[1]!.group).toBe(group);
    expect(moved.elements[2]!.group).toBeUndefined();
    expect(moved.animations!.map(({ target, effect, start, delay, to }) => [target, effect, start, delay, to ?? null])).toEqual([
      [group, "fade", "click", 0, null],
      ["el_alone", "line", "with", 0.5, [480, -108]],
    ]);
    expect(moved.animations![1]!.from).toEqual([0, 540]);
  });

  it("makes paragraphs played one at a time one animation by paragraph, on the words alone", () => {
    const paragraph = (index: number, start: "click" | "after" = "click") => ({ target: { spid: "4", paragraphs: [index, index] as [number, number] }, kind: "entrance" as const, effect: "fly" as const, start, delay: 0, duration: 0.5 });
    const { slide: moved } = withMotion(slide, { transition: null, effects: [paragraph(0), paragraph(1), paragraph(3), { ...paragraph(0), effect: "fade" }], skipped: 0 }, shapes, size);
    expect(moved.animations!.map(({ target, effect, byParagraph }) => [target, effect, byParagraph ?? false])).toEqual([
      ["el_words", "fly", true],
      ["el_words", "fade", false],
    ]);
    expect(deckSlideBuild(moved).steps).toBe(5);
    // Some of its paragraphs only: the whole box.
    const some = withMotion(slide, { transition: null, effects: [paragraph(0), paragraph(1, "after")], skipped: 0 }, shapes, size).slide;
    expect(some.animations!.map(({ byParagraph }) => byParagraph ?? false)).toEqual([false]);
  });
});

describe("effects ours has nothing of its own for", () => {
  const filtered = (filter: string) => `<p:animEffect transition="in" filter="${filter}"><p:cBhvr><p:cTn dur="500"/>TARGET</p:cBhvr></p:animEffect>`;
  it("fade where a filter draws them, or wipe from the side they slide in from", () => {
    const { effects } = motionOf(slideXml(timing([{ id: 3, cls: "entr", body: filtered("blinds(horizontal)") }, { id: 9, cls: "exit", body: filtered("dissolve") }, { id: 12, cls: "entr", sub: 1, body: filtered("slide(fromTop)") }])));
    expect(effects.map((one) => [one.effect, one.direction])).toEqual([["fade", undefined], ["fade", undefined], ["wipe", "up"]]);
  });
});
