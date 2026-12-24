import { describe, expect, it } from "vite-plus/test";
import { deckFitSlides, DeckElementSchema, deckFontsUsed, deckReplaceFont, deckScreenWidget, deckTimerStill, emptyDeckDocument, newDeckSlide, readScreenTimer, timerColors, type DeckWidget } from "../index.js";

const widget = (fields: Partial<DeckWidget> = {}) => DeckElementSchema.parse({ id: "el_w", kind: "widget", widget: "countdown", x: 100, y: 100, w: 800, h: 200, ...fields }) as DeckWidget;
const at = (element: DeckWidget, now: number, started: number | null) => readScreenTimer(deckScreenWidget(element), { now, itemStartedAt: started, operator: null, localMidnight: 0 });

describe("a slide's widgets (issue #911)", () => {
  it("holds only what it says", () => {
    expect(widget().options).toEqual({});
    expect(widget({ options: { until: "10:30", source: "until" } }).options).toEqual({ until: "10:30", source: "until" });
    expect(() => widget({ options: { until: "25:00" } })).toThrow();
    expect(() => widget({ widget: "song-structure" as never })).toThrow();
    expect(() => widget({ options: { scope: "set" } as never })).toThrow();
  });

  it("counts five minutes from its slide coming up, and stays at zero", () => {
    expect(at(widget(), 60_000, 0)).toMatchObject({ seconds: 240, overtime: false });
    expect(at(widget(), 400_000, 0)).toMatchObject({ seconds: 0, overtime: true });
    expect(at(widget({ options: { overtime: "count" } }), 400_000, 0)).toMatchObject({ seconds: 100, overtime: true });
    expect(at(widget({ widget: "count-up" }), 60_000, 0)).toMatchObject({ seconds: 60 });
  });

  it("counts to an hour whenever its slide came up", () => {
    expect(at(widget({ options: { source: "until", until: "00:10" } }), 60_000, null)).toMatchObject({ seconds: 540 });
  });

  it("keeps its own colour unless asked to warn", () => {
    const colors = (element: DeckWidget, now: number) => timerColors(deckScreenWidget(element), at(element, now, 0)!);
    for (const now of [0, 290_000, 400_000]) expect(colors(widget(), now)?.color ?? null).toBeNull();
    const warned = widget({ options: { warn: 60 } });
    expect(colors(warned, 0)).toBeNull();
    expect(colors(warned, 290_000)?.color).toBe("#f59e0b");
    expect(colors(warned, 400_000)?.color).toBe("#ef4444");
  });

  it("is written still on paper", () => {
    expect(deckTimerStill(widget({ options: { duration: 90 } }))).toBe("1:30");
    expect(deckTimerStill(widget({ options: { source: "until", until: "10:30" } }))).toBe("10:30");
    expect(deckTimerStill(widget({ options: { source: "operator" } }))).toBeNull();
    expect(deckTimerStill(widget({ widget: "count-up" }))).toBe("0:00");
  });

  it("its text's size is a share of its box, and follows the slide's size", () => {
    expect(deckScreenWidget(widget()).style.size).toBe("auto");
    expect(deckScreenWidget(widget({ size: 100 })).style.size).toBe(50);
    const slides = [newDeckSlide({ elements: [widget({ size: 100, radius: 20 })] })];
    expect(deckFitSlides(slides, { width: 1920, height: 1080 }, { width: 960, height: 540 }, "scale")[0]!.elements[0]).toMatchObject({ w: 400, h: 100, size: 50, radius: 10 });
  });

  it("its font counts among the deck's, and is replaced with it", () => {
    const deck = { ...emptyDeckDocument(), slides: [newDeckSlide({ elements: [widget({ font: "Gotham" })] })] };
    expect(deckFontsUsed(deck).map((use) => use.name)).toEqual(["Gotham"]);
    expect(deckReplaceFont(deck, "Gotham", "Lato").slides[0]!.elements[0]).toMatchObject({ font: "Lato" });
  });
});
