import { describe, expect, it } from "vite-plus/test";
import { DECK_TEMPLATES, DECK_TEMPLATE_GROUPS, deckFillHolder, deckFitSlides, deckTemplateLook, deckTemplateSlides, readDeckDocument, DECK_DOCUMENT_SCHEMA, type DeckElement } from "../index.js";

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 1080 },
  { width: 3840, height: 1080 },
  { width: 1080, height: 1920 },
  { width: 1080, height: 1080 },
];

describe("page templates (issue #680)", () => {
  it("lists every template in a group, ids once", () => {
    expect(new Set(DECK_TEMPLATES.map((one) => one.id)).size).toBe(DECK_TEMPLATES.length);
    expect(DECK_TEMPLATES.length).toBe(45);
    for (const template of DECK_TEMPLATES) expect(DECK_TEMPLATE_GROUPS).toContain(template.group);
  });

  it("makes slides a deck can hold, at every size, inside the slide", () => {
    for (const size of SIZES) {
      for (const template of DECK_TEMPLATES) {
        const slides = deckTemplateSlides(template.id, { size });
        expect(slides).toHaveLength(template.slides);
        // Checked as a saved deck is: strict fields, ids once.
        readDeckDocument({ $schema: DECK_DOCUMENT_SCHEMA, revision: 0, size, slides });
        for (const slide of slides) {
          expect(slide.layout).toBe(template.id);
          const slots = slide.elements.map((element) => element.slot);
          expect(new Set(slots).size, `${template.id} slots at ${size.width}x${size.height}`).toBe(slots.length);
          for (const element of slide.elements) {
            if (element.rotate || template.id === "bands") continue;
            expect(element.x, `${template.id} ${element.slot}`).toBeGreaterThanOrEqual(-1);
            expect(element.y, `${template.id} ${element.slot}`).toBeGreaterThanOrEqual(-1);
            expect(element.x + element.w, `${template.id} ${element.slot} at ${size.width}x${size.height}`).toBeLessThanOrEqual(size.width + 1);
            expect(element.y + element.h, `${template.id} ${element.slot} at ${size.width}x${size.height}`).toBeLessThanOrEqual(size.height + 1);
          }
        }
      }
    }
  });

  it("says what goes where, in the app's words", () => {
    const [slide] = deckTemplateSlides("title", { words: (key) => `«${key}»` });
    const title = slide!.elements.find((element) => element.slot === "title") as Extract<DeckElement, { kind: "text" }>;
    expect(title.placeholder).toBe("«deckTitle»");
    expect(title.paragraphs).toEqual([{ runs: [], align: "left" }]);
    expect(slide!.elements.find((element) => element.slot === "logo")).toMatchObject({ kind: "shape", holds: "picture" });
  });

  it("uses the brand's colours and fonts where it has them", () => {
    const look = deckTemplateLook({ colors: [{ id: "accent" }, { id: "background" }], fonts: { heading: { family: "Lato" } } });
    expect(look.colors.accent).toBe("brand:accent");
    expect(look.colors.dark).toBe("brand:background");
    expect(look.colors.mid).toBe("#34477a");
    expect(look.fonts).toEqual({ heading: "brand:heading", body: "Inter" });
    const [slide] = deckTemplateSlides("title", { look });
    expect(slide!.background.color).toBe("brand:background");
  });

  it("adds Step by step as a slide a step, the bar lit up to it", () => {
    const slides = deckTemplateSlides("step-by-step");
    expect(slides).toHaveLength(4);
    const lit = slides.map((slide) => slide.elements.filter((element) => element.slot?.startsWith("bar-") && element.kind === "shape" && element.opacity === undefined).length);
    expect(lit).toEqual([1, 2, 3, 4]);
  });

  it("puts a picture or a video in a place for one, in its outline", () => {
    const [slide] = deckTemplateSlides("speaker");
    const photo = slide!.elements.find((element) => element.slot === "photo") as Extract<DeckElement, { kind: "shape" }>;
    expect(deckFillHolder(photo, { id: "file_1", kind: "picture" })).toMatchObject({ id: photo.id, kind: "picture", file: "file_1", round: true, slot: "photo", x: photo.x, w: photo.w });
    const [arch] = deckTemplateSlides("arch");
    const place = arch!.elements.find((element) => element.slot === "picture") as Extract<DeckElement, { kind: "shape" }>;
    expect(deckFillHolder(place, { id: "file_2", kind: "picture" })).toMatchObject({ path: place.path, pathBox: place.pathBox });
    const [video] = deckTemplateSlides("full-video");
    const holder = video!.elements[0] as Extract<DeckElement, { kind: "shape" }>;
    expect(holder.holds).toBe("video");
    expect(deckFillHolder(holder, { id: "file_3", kind: "video" })).toMatchObject({ kind: "video", file: "file_3", x: 0, y: 0, w: 1920, h: 1080 });
  });

  it("lays a template's slide out again for a new size, keeping what was typed and deleted", () => {
    const from = { width: 1920, height: 1080 };
    const to = { width: 1080, height: 1920 };
    const [slide] = deckTemplateSlides("picture-words", { size: from });
    const typed = {
      ...slide!,
      elements: slide!.elements
        .filter((element) => element.slot !== "body")
        .map((element) => (element.slot === "title" && element.kind === "text" ? { ...element, paragraphs: [{ runs: [{ text: "Camp 2027" }] }], color: "#ff0000" } : element)),
    };
    const [fitted] = deckFitSlides([typed], from, to, "layout");
    const [fresh] = deckTemplateSlides("picture-words", { size: to });
    const title = fitted!.elements.find((element) => element.slot === "title") as Extract<DeckElement, { kind: "text" }>;
    const freshTitle = fresh!.elements.find((element) => element.slot === "title")!;
    expect(title.paragraphs[0]!.runs[0]!.text).toBe("Camp 2027");
    expect(title.color).toBe("#ff0000");
    expect({ x: title.x, y: title.y, w: title.w, h: title.h }).toEqual({ x: freshTitle.x, y: freshTitle.y, w: freshTitle.w, h: freshTitle.h });
    expect(fitted!.elements.some((element) => element.slot === "body")).toBe(false);
    // Taller than wide: the picture goes above the words.
    const picture = fitted!.elements.find((element) => element.slot === "picture")!;
    expect(picture.y + picture.h).toBeLessThanOrEqual(title.y);
  });

  it("scales a slide to fit, centred, when asked or when it has no template", () => {
    const from = { width: 1920, height: 1080 };
    const to = { width: 1440, height: 1080 };
    const slide = { ...deckTemplateSlides("title", { size: from })[0]!, layout: undefined };
    const element = slide.elements.find((one) => one.slot === "title") as Extract<DeckElement, { kind: "text" }>;
    for (const mode of ["layout", "scale"] as const) {
      const [fitted] = deckFitSlides([slide], from, to, mode);
      const moved = fitted!.elements.find((one) => one.slot === "title") as Extract<DeckElement, { kind: "text" }>;
      expect(moved.size).toBeCloseTo(element.size * 0.75, 0);
      expect(moved.y).toBeCloseTo(element.y * 0.75 + (1080 - 810) / 2, 0);
    }
  });
});
