import { expect, test } from "vite-plus/test";
import { publicDeckDocument, readDeckDocument } from "../slides/index.js";

const text = (id: string, goTo?: string) => ({ id, kind: "text", x: 0, y: 0, w: 100, h: 100, paragraphs: [{ runs: [{ text: id }] }], ...(goTo && { goTo }) });

test("a public link shows the slides, not what their maker keeps (issue #905)", () => {
  const document = readDeckDocument({
    $schema: "deck-document/v1",
    revision: 3,
    sections: [{ id: "dsec_a", name: "Shown" }, { id: "dsec_b", name: "Kept" }],
    slides: [
      { id: "sld_1", section: "dsec_a", notes: "Say hello", source: { kind: "pdf", name: "draft.pdf", page: 1 }, elements: [text("el_1", "sld_2")] },
      { id: "sld_2", hidden: true, notes: "If asked", elements: [text("el_2", "sld_3")] },
      { id: "sld_3", hidden: true, elements: [] },
      { id: "sld_4", hidden: true, section: "dsec_b", elements: [text("el_4", "sld_1")] },
    ],
  });
  const shown = publicDeckDocument(document);
  // A hidden slide opened from another hidden one is still opened; one that only opens others isn't.
  expect(shown.slides.map((slide) => slide.id)).toEqual(["sld_1", "sld_2", "sld_3"]);
  expect(shown.slides.every((slide) => slide.notes === "" && slide.source === null)).toBe(true);
  expect(shown.sections?.map((section) => section.name)).toEqual(["Shown"]);
  expect(readDeckDocument(JSON.parse(JSON.stringify(shown))).revision).toBe(3);
  expect(document.slides[0]!.notes).toBe("Say hello");
});
