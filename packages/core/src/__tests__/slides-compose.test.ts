import { describe, expect, it } from "vite-plus/test";
import { DECK_CANVAS_LAYOUTS, DECK_TEMPLATES, deckFlyThrough, deckOutlineSlides, deckProblems, deckSlideDraft, deckTextSize, deckTopics, deckWithDrafts, deckWithSlideDraft, emptyDeckDocument, newDeckSlide, readDeckDocument, textBoxText, type DeckDocument, type DeckElement, type DeckSlideDraft } from "../index.js";

const make = (drafts: DeckSlideDraft[], deck: DeckDocument = emptyDeckDocument()) => {
  const made = deckWithDrafts(deck, drafts, {}).deck;
  // What it gives can always be stored.
  readDeckDocument(made);
  return made;
};
const box = { x: 200, y: 200, w: 800 };
type Text = Extract<DeckElement, { kind: "text" }>;

describe("slides from an agent's drafts (issue #860)", () => {
  it("makes topics, buttons that open slides by name, and animations by names", () => {
    const deck = make(
      [
        {
          name: "Welcome",
          topic: "Start",
          background: "#101820",
          elements: [
            { name: "title", kind: "text", ...box, size: 120, text: "Hello **church**", align: "center" },
            { name: "go", kind: "button", x: 200, y: 600, w: 300, h: 90, text: "Teams", size: 40, goTo: "Teams" },
          ],
          animations: [
            { on: "title", effect: "count" },
            { on: "go", effect: "fly", bounce: true, start: "after" },
            { on: "title", effect: "sway" },
          ],
        },
        { name: "Teams", topic: "Monday", elements: [{ kind: "text", ...box, text: "- One\n- Two" }] },
      ],
      { ...emptyDeckDocument(), canvas: { layout: "center" } },
    );
    const [first, second] = deck.slides as [DeckDocument["slides"][number], DeckDocument["slides"][number]];
    expect(deckTopics(deck).map((topic) => topic.section?.name)).toEqual(["Start", "Monday"]);
    expect(first.elements).toHaveLength(3);
    const title = first.elements[0] as Text;
    expect(title.paragraphs).toEqual([{ align: "center", runs: [{ text: "Hello " }, { text: "church", bold: true }] }]);
    expect(title.h).toBeGreaterThan(120);
    // Both of the button's parts open the slide, and move as one.
    expect(first.elements.slice(1).map((one) => [one.kind, one.goTo])).toEqual([
      ["shape", second.id],
      ["text", second.id],
    ]);
    expect(first.animations!.map((one) => [one.kind, one.effect, one.target])).toEqual([
      ["entrance", "count", title.id],
      ["loop", "sway", title.id],
      ["entrance", "fly", first.elements[1]!.group],
    ]);
    expect((second.elements[0] as Text).paragraphs.map((one) => one.list)).toEqual(["bullet", "bullet"]);
    // The canvas flies on its own, over the same background, but not into the first slide.
    expect([first.transition, second.transition?.effect, second.background.color]).toEqual([undefined, "canvas", "#101820"]);
  });

  it("picks dark words on a light background unless a colour was given", () => {
    const [slide] = make([{ background: "#f4f4f1", elements: [{ kind: "text", ...box, text: "Dark" }, { kind: "text", ...box, y: 500, text: "Mine", color: "#ffffff" }] }]).slides;
    expect(slide!.elements.map((one) => (one as Text).color)).toEqual(["#23262d", "#ffffff"]);
  });

  it("changes only what's said, by name", () => {
    const deck = make([{ name: "A", elements: [{ name: "title", kind: "text", ...box, text: "Old", size: 90, color: "#ffcc00", font: "Inter" }, { name: "card", kind: "shape", shape: "rect", x: 0, y: 0, w: 100, h: 100, fill: "#ffffff" }], animations: [{ on: "card", effect: "fade" }] }]);
    const id = deck.slides[0]!.id;
    const changed = deckWithSlideDraft(deck, id, { elements: [{ name: "Title", text: "New", font: null }, { name: "back", kind: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10, fill: "#000000", under: "" }], remove: ["card"], topic: "One" }, {});
    const slide = changed.slides[0]!;
    expect(slide.elements.map((one) => one.kind)).toEqual(["shape", "text"]);
    const title = slide.elements[1] as Text;
    expect(title).toMatchObject({ id: deck.slides[0]!.elements[0]!.id, size: 90, color: "#ffcc00" });
    expect(title.font).toBeUndefined();
    expect(textBoxText(title.paragraphs)).toBe("New");
    expect(slide.animations).toBeUndefined();
    expect(changed.sections?.map((one) => one.name)).toEqual(["One"]);
    expect(deckWithSlideDraft(changed, id, { topic: null }, {}).sections).toBeUndefined();
  });

  it("copies a slide for a Morph, and fills a layout's picture place", () => {
    const deck = make([
      { name: "A", layout: "picture-words" },
      { copyOf: "A", name: "B", transition: "morph" },
    ]);
    const holder = deck.slides[0]!.elements.find((one) => one.kind === "shape" && one.holds)!;
    expect(deck.slides[1]!.elements.map((one) => one.morph)).toEqual(deck.slides[0]!.elements.map((one) => one.id));
    const filled = deckWithSlideDraft(deck, deck.slides[0]!.id, { elements: [{ name: holder.slot, file: "dkf_1" }] }, { credits: { dkf_1: "Ana / Pexels" } });
    expect(filled.slides[0]!.elements.find((one) => one.id === holder.id)).toMatchObject({ kind: "picture", file: "dkf_1", credit: "Ana / Pexels", x: holder.x, w: holder.w });
  });

  it("gives a slide back as it could be sent again", () => {
    const drafts: DeckSlideDraft[] = [
      { name: "A", topic: "One", background: "#101820", notes: "Hi", transition: { effect: "canvas", duration: 2, flight: "swoop" }, elements: [{ name: "t", kind: "text", ...box, text: "- One **two**\n- Three", size: 50 }, { name: "go", kind: "button", x: 0, y: 900, w: 200, h: 60, text: "B", goTo: "B" }], animations: [{ on: "go", effect: "fly", direction: "up" }] },
      { name: "B", elements: [{ name: "rich", kind: "text", ...box, paragraphs: [{ runs: [{ text: "Red", color: "#ff0000" }] }] }] },
    ];
    const deck = make(drafts);
    const again = make(deck.slides.map((slide) => JSON.parse(JSON.stringify(deckSlideDraft(slide, deck, { exact: false }))) as DeckSlideDraft));
    const plain = (one: DeckDocument) => JSON.stringify(one).replace(/(sld|el|anm|dsec)_[a-z0-9]+/g, "$1");
    expect(plain(again)).toBe(plain(deck));
    expect(deckSlideDraft(deck.slides[0]!, deck).elements![0]).toMatchObject({ name: "t", text: "- One **two**\n- Three" });
  });

  it("says what's wrong and where", () => {
    const wrong = (draft: DeckSlideDraft) => () => make([draft]);
    expect(wrong({ name: "A", elements: [{ name: "t", kind: "text", ...box, text: "x", colour: "#fff" }] })).toThrow(/Slide "A", element "t".*colour/);
    expect(wrong({ elements: [{ kind: "text", ...box, text: "x", goTo: "Nowhere" }] })).toThrow(/no slide is called "Nowhere"/);
    expect(wrong({ elements: [{ name: "t", kind: "text", ...box, text: "x" }], animations: [{ on: "u", effect: "fade" }] })).toThrow(/animation 1.*There's t/);
    expect(wrong({ elements: [{ name: "t", kind: "text", ...box, text: "x" }], animations: [{ on: "t", effect: "explode" }] })).toThrow(/entrance: appear/);
    expect(wrong({ layout: "nope" })).toThrow(/no layout "nope"/);
    expect(() => make([{ name: "A" }, { name: "A" }, { elements: [{ kind: "text", ...box, text: "x", goTo: "A" }] }])).toThrow(/2 slides are called/);
  });
});

describe("a deck's written check (issue #860)", () => {
  const found = (draft: DeckSlideDraft) => deckProblems(make([draft])).map((one) => one.what);

  it("finds words too long, off the slide, on top of each other, covered and hard to read", () => {
    const text = { kind: "text", ...box, size: 60, color: "#ffffff" };
    expect(found({ elements: [{ ...text, text: "Fine" }] })).toEqual([]);
    expect(found({ elements: [{ ...text, h: 80, text: "Far too many words for a box that only has room for a line of them" }] })).toEqual(["text-too-long"]);
    expect(found({ elements: [{ ...text, x: 1700, text: "Sunday morning" }] })).toEqual(["off-slide"]);
    expect(found({ elements: [{ ...text, text: "One" }, { ...text, y: 210, text: "Two" }] })).toEqual(["on-top"]);
    expect(found({ elements: [{ ...text, text: "One" }, { kind: "shape", shape: "rect", x: 100, y: 100, w: 900, h: 400, fill: "#334455" }] })).toEqual(["covered"]);
    expect(found({ background: "#eeeeee", elements: [{ ...text, text: "One" }] })).toEqual(["contrast"]);
    expect(found({ elements: [{ ...text, size: 14, text: "Tiny" }] })).toEqual(["small-text"]);
    expect(found({ layout: "title-text", texts: { title: "Only" } })).toEqual(["empty-place"]);
  });

  it("reads words on a rounded button or a circle against it alone, turned or not", () => {
    const button = { kind: "button", x: 200, y: 400, w: 500, h: 120, text: "Join", size: 48, fill: "#ffffff", color: "#23262d" };
    const circle = { kind: "shape", shape: "ellipse", x: 1000, y: 200, w: 500, h: 500, fill: "#ffffff" };
    const on = { kind: "text", x: 1000, y: 400, w: 500, h: 120, align: "center", valign: "middle", text: "10 am", size: 60, color: "#23262d" };
    expect(found({ background: "#101820", elements: [button, circle, on] })).toEqual([]);
    expect(found({ background: "#101820", elements: [{ ...button, rotate: 20 }, { ...circle, x: 1200 }, on] })).toEqual(["contrast"]);
  });

  it("lets things take each other's place from step to step", () => {
    const text = { kind: "text", ...box, size: 60, color: "#ffffff" };
    const elements = [{ ...text, name: "a", text: "One" }, { ...text, name: "b", text: "Two" }];
    expect(found({ elements, animations: [{ on: "a", effect: "disappear" }, { on: "b", effect: "appear", start: "with" }] })).toEqual([]);
    expect(found({ elements, animations: [{ on: "b", effect: "appear" }] })).toEqual(["on-top"]);
  });

  it("says where and when, in words an agent can act on", () => {
    const text = { kind: "text", ...box, size: 60, color: "#ffffff" };
    const says = (draft: DeckSlideDraft) => deckProblems(make([draft]));
    // Hard to read only once a panel comes in, at step 1: said once, at that step.
    const panel = { kind: "shape", shape: "rect", name: "panel", x: 0, y: 0, w: 1920, h: 1080, fill: "#f4f4f4" };
    expect(says({ elements: [panel, { ...text, name: "t", text: "Hello" }], animations: [{ on: "panel", effect: "appear" }] })).toEqual([
      { slide: 1, what: "contrast", says: expect.stringMatching(/^"t" \(Hello\): #ffffff on #f4f4f4 is 1\.1:1, it needs 4\.5:1 \(at step 1\)$/) },
    ]);
    // Small words: the first five named, then how many more.
    const tiny = Array.from({ length: 7 }, (_, n) => ({ ...text, name: `t${n}`, x: 100 + n * 250, w: 240, size: 12, text: `W${n}` }));
    const small = says({ elements: tiny }).find((one) => one.what === "small-text")!;
    expect(small.says).toMatch(/^"t0" \(W0\), .*"t4" \(W4\) and 2 more: words 12 high/);
    // A sign is drawn, not read: never too small or on top.
    expect(found({ elements: [{ ...text, size: 12, text: "“" }, { ...text, text: "Quote" }] })).toEqual([]);
  });

  it("finds a button to no slide", () => {
    const deck = make([{ name: "A", elements: [{ kind: "text", ...box, size: 60, color: "#ffffff", text: "Go", goTo: "A" }] }]);
    expect(deckProblems(deck).map((one) => one.what)).toEqual(["dead-button"]);
    expect(deckProblems({ ...deck, slides: [{ ...deck.slides[0]!, elements: deck.slides[0]!.elements.map((one) => ({ ...one, goTo: "slide_gone" })) }] }).map((one) => one.what)).toEqual(["dead-button"]);
  });

  it("finds slides on top of each other on the canvas, never in our own layouts", () => {
    for (const layout of DECK_CANVAS_LAYOUTS) {
      const start = deckFlyThrough({ size: { width: 1920, height: 1080 }, layout, topics: ["One", "Two", "Three", "Four", "Five"], light: "dusk" });
      const deck = make(Array.from({ length: 4 }, () => ({ topic: "Three", elements: [{ kind: "text", ...box, text: "More" }] })), start);
      expect([layout, deckProblems(deck).filter((one) => one.what === "canvas-overlap")]).toEqual([layout, []]);
    }
    const slides = [newDeckSlide({ place: { x: 0, y: 0, scale: 1, turn: 0 } }), newDeckSlide({ place: { x: 0.5, y: 0.2, scale: 1, turn: 0 }, transition: { effect: "canvas", duration: 1 } })];
    expect(deckProblems({ ...emptyDeckDocument(), slides })).toMatchObject([{ slide: 1, what: "canvas-overlap" }]);
  });

  it("finds nothing wrong with our own layouts, filled in", () => {
    for (const { id } of DECK_TEMPLATES.filter((one) => one.slides === 1)) {
      const [slide] = deckOutlineSlides([{ layout: id }], { words: (key) => key });
      const deck = { ...emptyDeckDocument(), slides: [{ ...slide!, elements: slide!.elements.map((one) => (one.kind === "text" && one.placeholder ? { ...one, paragraphs: [{ ...one.paragraphs[0], runs: [{ text: "Us" }] }] } : one)) }] };
      expect([id, deckProblems(deck).filter((one) => one.what !== "empty-place" && one.what !== "contrast")]).toEqual([id, []]);
    }
  });

  it("measures words near what a browser does", () => {
    // Widths measured in Chromium, Inter at 48.
    const measured: [string, boolean, number][] = [
      ["The quick brown fox jumps over the lazy dog", false, 1019],
      ["The quick brown fox jumps over the lazy dog", true, 1045],
      ["Bienvenue à l’église", false, 447],
      ["SUNDAY MORNING 10:30", true, 594],
    ];
    for (const [text, bold, width] of measured) {
      const size = deckTextSize({ id: "el_a", kind: "text", x: 0, y: 0, w: 5000, h: 0, size: 48, bold, color: "#ffffff", valign: "top", paragraphs: [{ runs: [{ text }] }] });
      expect(Math.abs(size.w / width - 1)).toBeLessThan(0.06);
      expect(size.h).toBeCloseTo(57.6);
    }
    const exact = deckTextSize({ id: "el_a", kind: "text", x: 0, y: 0, w: 5000, h: 0, size: 48, color: "#ffffff", valign: "top", paragraphs: [{ lineExact: 90, runs: [{ text: "One" }] }, { lineExact: 90, runs: [{ text: "Two" }] }] });
    expect(exact.h).toBe(180);
  });
});
