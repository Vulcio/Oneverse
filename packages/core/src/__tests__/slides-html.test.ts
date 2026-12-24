import { deckFlight } from "../slides/canvas.js";
import { describe, expect, it } from "vite-plus/test";
import { copyDeckSlide, deckFont, deckFontsWith, deckGoTos, deckSlides, deckSlidesFromHtml, deckSlideSteps, emptyDeckDocument, generateId, HTML_DECK_POLICY, htmlActsFollow, htmlActsSince, htmlDeckSource, HtmlPageFontSchema, htmlPageFonts, htmlPagePictures, HtmlPageMotionSchema, HtmlPageReadSchema, ID_PREFIXES, newDeckSlide, readDeckDocument, samePresenting, type DeckElement, type SyncPresenting } from "../index.js";

const html = (pages: number, titles: string[]): DeckElement => ({ id: generateId(ID_PREFIXES.slideElement), kind: "html", file: "file_1", x: 0, y: 0, w: 1920, h: 1080, pages, titles });

describe("HTML presentations (issue #768)", () => {
  it("puts its policy and bridge first in the page's head, wherever the head is", () => {
    const withHead = htmlDeckSource(`<!DOCTYPE html><html lang="fr"><head class="x"><title>Guide</title></head><body></body></html>`);
    expect(withHead.indexOf("Content-Security-Policy")).toBeGreaterThan(withHead.indexOf(`<head class="x">`));
    expect(withHead.indexOf("Content-Security-Policy")).toBeLessThan(withHead.indexOf("<title>"));
    expect(withHead).toContain(HTML_DECK_POLICY);
    expect(htmlDeckSource(`<html><body><p>Hi</p></body></html>`)).toMatch(/^<html><head><meta http-equiv="Content-Security-Policy"/);
    expect(htmlDeckSource(`<section class="slide">One</section>`)).toMatch(/^<!DOCTYPE html><html><head>.*<\/head><body><section class="slide">One<\/section><\/body><\/html>$/s);
  });

  it("fetches nothing and opens nothing", () => {
    expect(HTML_DECK_POLICY).toContain("default-src 'none'");
    expect(HTML_DECK_POLICY).toContain("connect-src 'none'");
    expect(HTML_DECK_POLICY).toContain("frame-src 'none'");
    expect(HTML_DECK_POLICY).toContain("form-action 'none'");
  });

  it("is one slide whose pages are its steps, each named by its title", () => {
    const slide = newDeckSlide({ name: "Guide", elements: [html(3, ["Welcome", "", "Quiz"])] });
    const document = readDeckDocument(JSON.parse(JSON.stringify({ ...emptyDeckDocument(), slides: [slide] })));
    expect(deckSlideSteps(document.slides[0]!)).toBe(3);
    const slides = deckSlides(document);
    expect(slides.map((one) => one.deck)).toEqual([0, 1, 2].map((step) => ({ slideId: slide.id, step })));
    expect(slides.map((one) => one.lines)).toEqual([["Welcome"], [], ["Quiz"]]);
  });

  it("replays taps only when they carry on from what was replayed", () => {
    const tap = { kind: "click", path: "#open" } as const;
    const typed = { kind: "input", path: "#name", value: "Ada" } as const;
    expect(htmlActsFollow([], [tap])).toBe(true);
    expect(htmlActsFollow([tap], [tap, typed])).toBe(true);
    expect(htmlActsFollow([tap, typed], [tap])).toBe(false);
    expect(htmlActsFollow([typed], [tap, typed])).toBe(false);
  });

  it("counts a new tap as a change to what the screens show", () => {
    const shown: SyncPresenting = { itemId: "item_1", slide: 1 };
    expect(samePresenting(shown, { ...shown, acts: [] })).toBe(true);
    expect(samePresenting(shown, { ...shown, acts: [{ kind: "click", path: "#open" }] })).toBe(false);
  });
});

describe("an HTML presentation made into slides (issue #768)", () => {
  const place = { x: 100, y: 80, w: 400, h: 60 };
  const run = { text: "Welcome", color: "#111111", size: 48, weight: 900, italic: false, underline: false, font: "Inter", spacing: 0 };
  const words = (runs: (typeof run)[], more = {}) => ({ kind: "text", ...place, lines: 1, align: "left", lineHeight: 1.2, paragraphs: [{ runs, list: null, after: 0 }], ...more });
  const shape = (more = {}) => ({ kind: "box", ...place, fill: "#ff0000", gradient: null, stroke: null, strokeWidth: 0, radius: 8, ...more });
  const page = (n: number, items: unknown[]) => HtmlPageReadSchema.parse({ page: n, background: { color: "#ffffff", gradient: null }, items, notes: n ? "" : "Say hello", outside: 0, working: 0 });
  const picture = "data:image/png;base64,AAAA";
  const pages = [
    page(0, [words([run, { ...run, text: " all", color: "#aa0000" }]), shape({ key: 0 }), words([{ ...run, text: "To the end", weight: 700 }], { key: 0 }), shape({ key: 1 })]),
    page(1, [shape({ w: 90, h: 90, radius: 45, rotate: 12 }), { kind: "picture", ...place, src: picture, fit: "cover", radius: 0 }, { kind: "picture", ...place, src: "data:image/png;base64,BBBB", fit: "fill", radius: 0 }, { kind: "picture", ...place, src: picture, fit: "cover", radius: 0 }]),
    page(2, [words([run])]),
  ];
  const made = () => deckSlidesFromHtml(pages, [{ page: 0, key: 0, to: 2 }], { name: "Guide.html", titles: ["Welcome", "Middle", ""], file: (src) => (src === picture ? "file_1" : null) });

  it("is a slide a page, named by its titles, that a deck can hold", () => {
    const slides = made();
    expect(slides.map((slide) => [slide.name, slide.source])).toEqual([["Welcome", { kind: "html", name: "Guide.html", page: 1 }], ["Middle", { kind: "html", name: "Guide.html", page: 2 }], [null, { kind: "html", name: "Guide.html", page: 3 }]]);
    expect(slides[0]!.notes).toBe("Say hello");
    expect(readDeckDocument(JSON.parse(JSON.stringify({ ...emptyDeckDocument(), slides }))).slides).toEqual(slides);
  });

  it("keeps what works on a page as a part of it, over its still elements (issue #897)", () => {
    const part = { page: 0, paths: ["/1/0/"], items: [0, 1], x: 100, y: 80, w: 400, h: 60 };
    const slides = deckSlidesFromHtml(pages, [], { name: "Guide.html", titles: [], file: () => null, parts: { file: "file_page", view: { width: 1920, height: 1080 }, list: [part] } });
    const [slide] = slides;
    const works = slide!.elements.at(-1)!;
    const at = { x: 100, y: 80, w: 400, h: 60 };
    expect(works).toMatchObject({ kind: "html", box: true, file: "file_page", ...at, part: { page: 0, paths: ["/1/0/"], view: { w: 1920, h: 1080 }, at } });
    const over = (one: DeckElement) => (one.kind === "html" ? one.part?.over : undefined);
    expect(over(works)).toEqual(slide!.elements.slice(0, 2).map((element) => element.id));
    expect(slides.slice(1).some((one) => one.elements.some((element) => element.kind === "html"))).toBe(false);
    expect(readDeckDocument(JSON.parse(JSON.stringify({ ...emptyDeckDocument(), slides }))).slides).toEqual(slides);
    // A copy's part is over the copy's own elements.
    const copy = copyDeckSlide(slide!);
    expect(over(copy.elements.at(-1)!)).toEqual(copy.elements.slice(0, 2).map((element) => element.id));
    // The page it runs is told which part to show; without one, it's shown whole.
    expect(htmlDeckSource("<p>Hi</p>", "", false, { page: 0, paths: ["/1/0/"] })).toContain("/1/0/");
    expect(htmlDeckSource("<p>Hi</p>")).not.toContain("/1/0/");
  });

  it("writes a text's look once, and only what differs on its runs", () => {
    const [title] = made()[0]!.elements;
    expect(title).toMatchObject({ kind: "text", font: "Inter Black", size: 48, color: "#111111", nowrap: true });
    expect(title!.kind === "text" && title!.paragraphs).toEqual([{ runs: [{ text: "Welcome" }, { text: " all", color: "#aa0000" }] }]);
  });

  it("links a button's box and words to the slide of the page it went to, grouped", () => {
    const slides = made();
    const [, box, label, other] = slides[0]!.elements;
    expect([box!.goTo, label!.goTo, other!.goTo]).toEqual([slides[2]!.id, slides[2]!.id, undefined]);
    expect(box!.group).toBeTruthy();
    expect(label!.group).toBe(box!.group);
    expect(other!.group).toBeUndefined();
    expect([...deckGoTos({ slides }, slides[0]!)]).toEqual([[box!.id, slides[2]!.id], [label!.id, slides[2]!.id]]);
  });

  it("goes to a hidden slide too (issue #844), and nowhere when the slide is gone", () => {
    const slides = made();
    expect(deckGoTos({ slides: slides.map((slide, index) => (index === 2 ? { ...slide, hidden: true } : slide)) }, slides[0]!).size).toBe(2);
    expect(deckGoTos({ slides: slides.slice(0, 2) }, slides[0]!).size).toBe(0);
  });

  it("makes a round box an ellipse, and leaves out a picture that couldn't be kept", () => {
    const [round, ...pictures] = made()[1]!.elements;
    expect(round).toMatchObject({ kind: "shape", shape: "ellipse", rotate: 12 });
    expect(pictures.map((one) => one.kind === "picture" && one.file)).toEqual(["file_1", "file_1"]);
    expect(htmlPagePictures(pages)).toEqual([picture, "data:image/png;base64,BBBB"]);
  });

  it("keeps what's drawn behind a page as its background, and a box's shadow (issue #833)", () => {
    const light = "data:image/jpeg;base64,AAAA";
    const shadow = { color: "#000000", alpha: 0.4, x: 0, y: 20, blur: 40 };
    const lit = HtmlPageReadSchema.parse({ page: 0, background: { color: "#101216", gradient: null, src: light }, items: [shape({ shadow }), shape()], notes: "", outside: 0, working: 0 });
    expect(htmlPagePictures([lit])).toEqual([light]);
    const make = (file: string | null) => deckSlidesFromHtml([lit], [], { name: "Guide.html", titles: [""], file: () => file })[0]!;
    expect(make("file_2").background).toMatchObject({ color: "#101216", file: "file_2", kind: "picture", fit: "cover" });
    expect(make("file_2").elements.map((one) => "shadow" in one && one.shadow)).toEqual([shadow, false]);
    // One that couldn't be kept leaves its colour.
    expect(make(null).background.file).toBeUndefined();
    expect(HtmlPageReadSchema.safeParse({ ...lit, background: { ...lit.background, src: "https://x.test/a.png" } }).success).toBe(false);
  });

  const lying = (n: number, before: object | null, after: object | null, items: unknown[] = []) => HtmlPageReadSchema.parse({ ...page(n, []), items, before, after });
  const at = (x: number, y: number, more = {}) => ({ x, y, scale: 1, turn: 0, ...more });
  const moving = (read: ReturnType<typeof lying>[], motion: unknown[] = []) => deckSlidesFromHtml(read, [], { name: "Guide.html", titles: [], file: () => null, motion: motion.map((one) => HtmlPageMotionSchema.parse(one)) });

  it("flies between pages that each have a place, pushes ones side by side, fades the others (issue #884)", () => {
    const map = moving([lying(0, null, at(1.5, 0.2)), lying(1, at(-1.5, -0.2), at(0, 1.5, { scale: 0.5 })), lying(2, at(0, -3, { scale: 2 }), null)]);
    expect(map.map((slide) => slide.place)).toEqual([at(0, 0), at(1.5, 0.2), at(1.5, 1.7, { scale: 0.5 })]);
    expect(map.map((slide) => slide.transition?.effect)).toEqual(["fade", "canvas", "canvas"]);
    const strip = moving([lying(0, null, at(1, 0)), lying(1, at(-1, 0), at(0, 1)), lying(2, at(0, -1), null)]);
    expect(strip.map((slide) => [slide.transition?.effect, slide.transition?.direction, slide.place])).toEqual([["fade", undefined, undefined], ["push", "right", undefined], ["push", "down", undefined]]);
    expect(moving([lying(0, null, null), lying(1, null, null)]).map((slide) => slide.transition?.effect)).toEqual(["fade", "fade"]);
    // Not asked for: still.
    expect(deckSlidesFromHtml([lying(0, null, at(1, 0)), lying(1, at(-1, 0), null)], [], { name: "Guide.html", titles: [], file: () => null }).some((slide) => slide.transition || slide.place || slide.animations)).toBe(false);
  });

  it("brings in what arrives, never stops, and comes and goes click by click (issue #884)", () => {
    const move = { kind: "entrance", effect: "fly", direction: "right", delay: 0, duration: 1, amount: null };
    const items = [shape(), shape(), shape({ off: 2 }), shape({ on: 1 }), shape({ to: [{ on: 2, x: 30, y: -10 }] })];
    const motion = { page: 0, moves: [{ ...move, items: [1], delay: 0.7 }, { ...move, items: [0], delay: 0.4 }, { ...move, items: [0, 1], kind: "loop", effect: "pulse", direction: null, duration: 4, amount: 2 }], other: 1 };
    const [slide] = moving([lying(0, null, null, items)], [motion]);
    const [first, second, going, coming, sliding] = slide!.elements;
    expect(first!.group).toBeTruthy();
    expect(second!.group).toBe(first!.group);
    expect(slide!.animations!.map(({ target, kind, effect, start, delay }) => [target, kind, effect, start, delay])).toEqual([
      [first!.id, "entrance", "fly", "with", 0.4],
      [second!.id, "entrance", "fly", "with", 0.3],
      [first!.group, "loop", "pulse", "with", 0],
      [coming!.id, "entrance", "fade", "click", 0],
      [going!.id, "exit", "fade", "click", 0],
      [sliding!.id, "path", "line", "with", 0],
    ]);
    // They arrive while it does.
    expect(slide!.transition).toEqual({ effect: "fade", duration: 0.5, overlap: true });
    expect(slide!.animations!.at(-1)!.to).toEqual([30, -10]);
    expect(deckSlideSteps(slide!)).toBe(3);
    expect(readDeckDocument(JSON.parse(JSON.stringify({ ...emptyDeckDocument(), slides: [slide] }))).slides).toEqual([slide]);
  });

  it("flies as the view was seen to, past what's drawn beside the pages (issue #889)", () => {
    const [from, to] = [at(0, 0), at(1.4, 0.2)];
    const flight = Array.from({ length: 21 }, (_, step) => {
      const view = deckFlight(from, to, { width: 16, height: 9 }, step / 20, { curve: 1.7, lean: -6 });
      return { t: (step / 20) * 1.9, x: view.x - to.x, y: view.y - to.y, scale: view.scale, turn: view.turn };
    });
    const word = { kind: "words", text: "Monday", x: 960, y: -122, size: 360, weight: 600, font: "Inter", color: "#8b929c", opacity: 0.32, far: true };
    const line = { kind: "line", points: [[-900, 800], [-400, 700], [0, 540]], color: "#8b929c", opacity: 0.8, width: 6 };
    const [first, second] = moving([lying(0, null, to), lying(1, at(-1.4, -0.2), null)], [{ page: 0, moves: [], other: 0, beside: [{ ...word, y: 1300 }] }, { page: 1, moves: [], other: 0, flight, beside: [word, line] }]);
    expect(second!.transition).toMatchObject({ effect: "canvas", duration: 1.9 });
    expect(second!.transition!.curve).toBeCloseTo(1.7, 1);
    expect(second!.transition!.lean).toBeCloseTo(-6, 0);
    // The word is beside the page it's nearest to, once, and none of it on the slide.
    expect(first!.elements).toEqual([]);
    const [monday, thread] = second!.elements;
    expect(monday!.y + monday!.h).toBeLessThanOrEqual(0);
    expect(monday!.depth).toBeLessThan(-0.1);
    expect(thread).toMatchObject({ kind: "shape", shape: "path", x: -900, y: 540, w: 900, h: 260, path: "M0 260 L500 160 L900 0" });
    readDeckDocument(JSON.parse(JSON.stringify({ ...emptyDeckDocument(), slides: [first, second] })));
  });

  it("unfolds what goes on by itself after a press, at its pace (issue #889)", () => {
    const items = [shape({ w: 900, h: 500 }), shape({ on: 1, at: 0.5 }), shape({ on: 1, at: 0.25, off: 1, gone: 0.5 }), shape({ off: 1 })];
    const motion = { page: 0, other: 0, moves: [
      { on: 1, items: [1], kind: "entrance", effect: "wipe", direction: "down", delay: 0.1, duration: 0.8, amount: null },
      { on: 1, items: [0], kind: "emphasis", effect: "confetti", direction: null, delay: 0, duration: 2.8, amount: null },
      { on: 1, items: [3], kind: "exit", effect: "zoom", direction: null, by: [40, 60], delay: 0, duration: 1, amount: null },
    ] };
    const [slide] = moving([lying(0, null, null, items)], [motion]);
    const [card, grows, passes, leaves] = slide!.elements;
    expect(slide!.animations!.map(({ target, kind, effect, direction, start, delay }) => [target, kind, effect, direction, start, delay])).toEqual([
      [leaves!.id, "path", "line", undefined, "click", 0],
      [card!.id, "emphasis", "confetti", undefined, "with", 0.2],
      [passes!.id, "entrance", "fade", undefined, "with", 0.05],
      [passes!.id, "exit", "fade", undefined, "with", 0.25],
      [grows!.id, "entrance", "wipe", "down", "with", 0.1],
      [leaves!.id, "exit", "zoom", undefined, "with", 0.1],
    ]);
    expect(deckSlideSteps(slide!)).toBe(2);
    // Changed where it is: there at once, under the old one going.
    const [changed] = moving([lying(0, null, null, [shape({ on: 1 }), shape({ off: 1 })])]);
    expect(changed!.animations!.map(({ kind, effect }) => [kind, effect])).toEqual([["entrance", "appear"], ["exit", "fade"]]);
  });

  it("keeps the fonts its words are in, a variable one's weights as one (issue #882)", () => {
    const font = (over: object) => HtmlPageFontSchema.parse({ family: "Host Grotesk", weight: 300, weightTo: 800, italic: false, range: "", src: "data:font/woff2;base64,AAAA", ...over });
    const latin = font({ family: "inter", range: "U+0000-00FF, U+20??" });
    const greek = font({ family: "Inter", range: "U+0370-03FF" });
    expect(htmlPageFonts([font({}), latin, greek], pages)).toEqual([latin]);
    const beside = HtmlPageMotionSchema.parse({ page: 1, moves: [], other: 0, beside: [{ kind: "words", text: "Monday", x: 0, y: 0, size: 200, weight: 800, font: "Host Grotesk", color: "#111111", opacity: 0.3, far: false }] });
    expect(htmlPageFonts([font({})], pages, [beside])).toHaveLength(1);
    expect(HtmlPageFontSchema.safeParse({ ...latin, src: "https://example.com/font.woff2" }).success).toBe(false);
    expect(deckFont("Host Grotesk ExtraBold")).toMatchObject({ weight: 800, css: expect.stringMatching(/^"Host Grotesk ExtraBold", "Host Grotesk", /) });
    const face = { family: "Host Grotesk", weight: 300, weightTo: 800, italic: false, file: "file_1" };
    expect(deckFontsWith([face], [{ ...face, file: "file_2" }, { ...face, italic: true, file: "file_3" }]).map((one) => one.file)).toEqual(["file_1", "file_3"]);
  });

  it("is a piece of its slide in a box, its pages no steps of it (issue #832)", () => {
    const whole = { ...html(3, ["One", "Two", "Three"]), box: true } as DeckElement;
    const slide = newDeckSlide({ elements: [whole] });
    expect(deckSlideSteps(slide)).toBe(1);
    expect(deckSlides({ ...emptyDeckDocument(), slides: [slide] })).toHaveLength(1);
    expect(readDeckDocument({ ...emptyDeckDocument(), slides: [slide] }).slides[0]!.elements[0]).toMatchObject({ kind: "html", box: true });
  });

  it("does only what's new, a slider slid on being its last value again", () => {
    const tap = { kind: "click", path: "#go" } as const;
    const slid = (value: string) => ({ kind: "input", path: "#key", value }) as const;
    expect(htmlActsSince([tap], [tap, slid("1")])).toEqual([slid("1")]);
    expect(htmlActsSince([tap, slid("1")], [tap, slid("4")])).toEqual([slid("4")]);
    expect(htmlActsSince([tap, slid("1")], [tap, slid("4"), tap])).toEqual([slid("4"), tap]);
    expect(htmlActsSince([tap, slid("1")], [tap])).toBeNull();
    expect(htmlActsSince([tap], [slid("1")])).toBeNull();
  });

  it("refuses what the page's own scripts could make up", () => {
    const read = { page: 0, background: { color: "#ffffff", gradient: null }, items: [], notes: "", outside: 0, working: 0 };
    expect(HtmlPageReadSchema.safeParse({ ...read, background: { color: "url(https://x.test)", gradient: null } }).success).toBe(false);
    expect(HtmlPageReadSchema.safeParse({ ...read, items: [{ kind: "script", ...place }] }).success).toBe(false);
    expect(HtmlPageReadSchema.safeParse({ ...read, items: [shape({ x: Number.POSITIVE_INFINITY })] }).success).toBe(false);
  });
});
