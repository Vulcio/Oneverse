import { describe, expect, it } from "vite-plus/test";
import { cueItem, cueTarget, deckOpenedSlides, deckSlideFace, deckSlides, nextPassSlide, readDeckDocument, slidesInOrder, stepSlide } from "../index.js";

const words = (id: string, goTo?: string) => ({ id, kind: "text", x: 0, y: 0, w: 400, h: 100, paragraphs: [{ runs: [{ text: id }] }], ...(goTo && { goTo }) });
const slide = (id: string, more: object = {}, goTo?: string) => ({ id: `sld_${id}`, elements: [words(`el_${id}`, goTo && `sld_${goTo}`)], ...more });
const deck = (...slides: object[]) => readDeckDocument({ $schema: "deck-document/v1", revision: 0, slides });
const ids = (slides: { passId: string }[]) => slides.map((one) => one.passId.slice(4));

describe("hidden slides a button opens (issue #844)", () => {
  // A menu opening a hidden slide that opens another; a hidden one nothing opens.
  const document = deck(slide("menu", {}, "map"), slide("map", { hidden: true }, "zoom"), slide("end"), slide("zoom", { hidden: true }), slide("spare", { hidden: true }));
  const slides = deckSlides(document);

  it("come after the others; one nothing opens is left out", () => {
    expect(deckOpenedSlides(document).map((one) => one.id)).toEqual(["sld_map", "sld_zoom"]);
    expect(ids(slides)).toEqual(["menu", "end", "map", "zoom"]);
    expect(slidesInOrder(slides)).toBe(2);
  });

  it("aren't reached by Next or Back, which go from one to the slides around it, or to the last when none follows", () => {
    expect(stepSlide(slides, 0, 1)).toBe(1);
    expect(stepSlide(slides, 1, 1)).toBeNull();
    expect([stepSlide(slides, 2, -1), stepSlide(slides, 2, 1)]).toEqual([0, 1]);
    expect([stepSlide(slides, 3, -1), stepSlide(slides, 3, 1)]).toEqual([1, 1]);
  });

  it("go through their own steps first", () => {
    const animations = [{ id: "anm_1", target: "el_map", kind: "entrance", effect: "fade", start: "click" }];
    const stepped = deckSlides(deck(slide("menu", {}, "map"), slide("map", { hidden: true, animations }), slide("end")));
    expect(ids(stepped)).toEqual(["menu", "end", "map", "map"]);
    expect([stepSlide(stepped, 2, 1), stepSlide(stepped, 3, 1), stepSlide(stepped, 3, -1)]).toEqual([3, 1, 2]);
    expect(nextPassSlide(stepped, 2)).toBe(1);
    const item = cueItem("item", stepped);
    expect(item.sections).toEqual([0, 1]);
    expect(cueTarget([item], { itemId: "item", slide: 2, black: false }, "next", "section")).toMatchObject({ slide: 1 });
    expect(cueTarget([item], { itemId: "item", slide: 3, black: false }, "previous", "section")).toMatchObject({ slide: 0 });
  });
});

describe("the step a still slide shows (issue #844)", () => {
  const exit = { id: "anm_1", target: "el_a", kind: "exit", effect: "fade", start: "click" };
  const enter = (id: string, start = "click") => ({ id: `anm_${id}`, target: `el_${id}`, kind: "entrance", effect: "fade", start });
  const face = (animations: object[]) => deckSlideFace(deck({ id: "sld_a", elements: [words("el_a"), words("el_b"), words("el_c")], animations }).slides[0]!);

  it("is as made when nothing leaves", () => {
    expect(face([])).toBeUndefined();
    expect(face([enter("b"), enter("c")])).toBeUndefined();
  });

  it("is the last one with the most on it", () => {
    expect(face([exit])).toBe(0);
    expect(face([exit, enter("b", "with"), enter("c")])).toBe(2);
  });
});
