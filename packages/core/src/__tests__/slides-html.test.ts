import { describe, expect, it } from "vite-plus/test";
import { deckSlides, deckSlideSteps, emptyDeckDocument, generateId, HTML_DECK_POLICY, htmlActsFollow, htmlDeckSource, ID_PREFIXES, newDeckSlide, readDeckDocument, samePresenting, type DeckElement, type SyncPresenting } from "../index.js";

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
