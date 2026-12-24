import { describe, expect, it } from "vite-plus/test";
import { phoneShown } from "../phones/index.js";
import { slideKey, setItemSlides, type SetItemPassage } from "../screens/index.js";
import { readDeckDocument } from "../slides/index.js";
import { songDocumentFromText } from "../song-document/text.js";

const document = songDocumentFromText(null, { content: "{start_of_verse}\n[G]Amazing [C]grace\nHow sweet the sound\n{end_of_verse}", format: "CHORDPRO" });
const none = { text: null, passage: null, deck: null, quiz: null, arrangement: null, song: null };
const items = [
  { ...none, item: { id: "song" }, song: { id: "sv", title: "Amazing Grace", document } },
  { ...none, item: { id: "text" }, text: { title: "Welcome", body: "Good morning\n\nCoffee after" } },
  {
    ...none,
    item: { id: "deck" },
    deck: {
      id: "deck1",
      name: "Talk",
      document: readDeckDocument({
        $schema: "deck-document/v1",
        revision: 1,
        slides: [
          { id: "sld_1", notes: "My notes", elements: [{ id: "el_1", kind: "picture", file: "one", x: 0, y: 0, w: 10, h: 10 }] },
          { id: "sld_2", elements: [{ id: "el_2", kind: "picture", file: "two", x: 0, y: 0, w: 10, h: 10 }] },
          { id: "sld_3", hidden: true, elements: [] },
        ],
      }),
      files: ["one", "two"].map((id) => ({ id, kind: "picture" as const, mimeType: "image/png", filename: `${id}-secret.png`, sizeBytes: 1, width: 1, height: 1, url: `/files/${id}` })),
    },
  },
];
const credits = { sv: { writers: ["John Newton"], copyright: null, ccli: "22025" } };
const shown = (presenting: Parameters<typeof phoneShown>[0]["presenting"], more: Partial<Parameters<typeof phoneShown>[0]> = {}) => phoneShown({ items, credits, presenting, stage: null, quizCodes: {}, ...more });

describe("what a phone following a set shows (issue #818)", () => {
  it("waits while nothing is on the screens", () => {
    expect(shown(null).content.kind).toBe("waiting");
    expect(shown({ itemId: "song", slide: 0, black: true }).content.kind).toBe("waiting");
    expect(shown({ itemId: "song", slide: 0, black: false }, { stage: { layers: { hidden: ["content"], title: false } } as never }).content.kind).toBe("waiting");
  });

  it("shows a song's words without its chords, with its credits", () => {
    const { content, at } = shown({ itemId: "song", slide: 0, line: 1, black: false });
    expect(content).toMatchObject({ kind: "words", title: "Amazing Grace", lines: ["Amazing grace", "How sweet the sound"], credit: ["John Newton", "CCLI 22025"] });
    expect(at).toEqual({ line: 1 });
  });

  it("shows only the paragraph on now", () => {
    expect(JSON.stringify(shown({ itemId: "text", slide: 0, black: false }))).not.toContain("Coffee");
  });

  it("shows no words when the presenter's slides are others, and says to read the set again", () => {
    const stale = shown({ itemId: "text", slide: 0, black: false, slideKey: "other" });
    expect(stale).toMatchObject({ stale: true, content: { lines: [] } });
    const key = slideKey(setItemSlides({ text: items[1]!.text }));
    expect(shown({ itemId: "text", slide: 0, black: false, slideKey: key }).stale).toBe(false);
    expect(shown({ itemId: "gone", slide: 0, black: false })).toMatchObject({ stale: true, content: { kind: "waiting" } });
  });

  it("shows a presentation's slide alone, without its notes or the other slides' files", () => {
    const { content } = shown({ itemId: "deck", slide: 0, black: false });
    if (content.kind !== "slide") throw new Error(content.kind);
    expect(content.document.slides.map((slide) => slide.id)).toEqual(["sld_1"]);
    expect(content.document.slides[0]!.notes).toBe("");
    expect(content.files).toMatchObject([{ id: "one", filename: "" }]);
  });

  it("shows a slide's calendars with their events, never another slide's (issue #650)", () => {
    const calendar = (elementId: string, teamId: string) => ({ id: elementId, kind: "widget", widget: "calendar", x: 0, y: 0, w: 10, h: 10, options: { calendar: { teamId } } });
    const event = (title: string) => ({ id: title, date: "2026-12-24", startsAt: "2026-12-24T18:00:00.000Z", endsAt: "2026-12-24T19:00:00.000Z", timeZone: "UTC", title, place: null, team: null });
    const document = readDeckDocument({ $schema: "deck-document/v1", revision: 1, slides: [{ id: "sld_1", elements: [calendar("el_1", "youth")] }, { id: "sld_2", elements: [calendar("el_2", "choir")] }] });
    const deck = { ...items[2]!.deck!, document, calendars: { "team:youth|own": [event("Youth night")], "team:choir|own": [event("Practice")] } };
    const { content } = shown({ itemId: "deck", slide: 0, black: false }, { items: [{ ...items[2]!, deck }] });
    expect(content).toMatchObject({ kind: "slide", calendars: { "team:youth|own": [{ title: "Youth night" }] } });
    expect(JSON.stringify(content)).not.toContain("Practice");
  });

  it("shows a Bible passage only where it may be on screens, with its copyright", () => {
    const passage: SetItemPassage = { bibleId: "b", reference: "John 11:35", bookName: "John", bible: { name: "World English Bible", abbreviation: "WEB", copyright: "Public domain" }, chapters: [{ number: 11, verses: [{ number: "35", text: "Jesus wept." }] }] as unknown as SetItemPassage["chapters"], projection: true };
    const at = { itemId: "bible", slide: 0, black: false };
    const item = (projection: boolean) => [{ ...none, item: { id: "bible" }, passage: { ...passage, projection } }];
    expect(shown(at, { items: item(true) }).content).toMatchObject({ kind: "words", title: "John 11:35 (WEB)", credit: ["Public domain"] });
    expect(shown(at, { items: item(false) }).content.kind).toBe("waiting");
  });
});
