import { describe, expect, it } from "vite-plus/test";
import { phoneItems, phonePlace } from "../phones/index.js";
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
const place = (presenting: Parameters<typeof phonePlace>[0]["presenting"], more: Partial<Parameters<typeof phonePlace>[0]> = {}) => phonePlace({ items, presenting, stage: null, quizCodes: {}, ...more });

describe("a set's public page (issues #818, #933)", () => {
  it("has the whole set: a song's words without its chords, its credits, a text", () => {
    const [song, text] = phoneItems(items, credits);
    expect(song).toMatchObject({ id: "song", kind: "words", title: "Amazing Grace", slides: [{ lines: ["Amazing grace", "How sweet the sound"] }], credit: ["John Newton", "CCLI 22025"] });
    expect(JSON.stringify(song)).not.toContain('"C"');
    expect(text).toMatchObject({ kind: "words", title: "Welcome", slides: [{ lines: ["Good morning"] }, { lines: ["Coffee after"] }] });
  });

  it("has a presentation's slides without its notes, its files' names or its hidden slides", () => {
    const deck = phoneItems(items, credits)[2]!;
    if (deck.kind !== "slides") throw new Error(deck.kind);
    expect(deck.document.slides.map((slide) => [slide.id, slide.notes])).toEqual([["sld_1", ""], ["sld_2", ""]]);
    expect(deck.files.map((file) => [file.id, file.filename])).toEqual([["one", ""], ["two", ""]]);
    const opened = phoneItems(items, credits, "sld_3")[2]!;
    expect(opened.kind === "slides" && opened.document.slides.map((slide) => slide.id)).toEqual(["sld_1", "sld_2", "sld_3"]);
  });

  it("has a deck's calendars with their events, never a hidden slide's (issue #650)", () => {
    const calendar = (elementId: string, teamId: string) => ({ id: elementId, kind: "widget", widget: "calendar", x: 0, y: 0, w: 10, h: 10, options: { calendar: { teamId } } });
    const event = (title: string) => ({ id: title, date: "2026-12-24", startsAt: "2026-12-24T18:00:00.000Z", endsAt: "2026-12-24T19:00:00.000Z", timeZone: "UTC", title, place: null, team: null });
    const document = readDeckDocument({ $schema: "deck-document/v1", revision: 1, slides: [{ id: "sld_1", elements: [calendar("el_1", "youth")] }, { id: "sld_2", hidden: true, elements: [calendar("el_2", "choir")] }] });
    const deck = { ...items[2]!.deck!, document, calendars: { "team:youth|own": [event("Youth night")], "team:choir|own": [event("Practice")] } };
    const page = phoneItems([{ ...items[2]!, deck }], credits);
    expect(page).toMatchObject([{ calendars: { "team:youth|own": [{ title: "Youth night" }] } }]);
    expect(JSON.stringify(page)).not.toContain("Practice");
  });

  it("names a quiz without what it asks", () => {
    const document = readDeckDocument({ $schema: "deck-document/v1", revision: 1, slides: [{ id: "sld_q", elements: [], quiz: { quizId: "quiz1" } }] });
    const quiz = { ...none, item: { id: "quiz" }, quiz: { ...items[2]!.deck!, name: "Seas", document } };
    expect(phoneItems([quiz], credits)).toEqual([{ id: "quiz", kind: "quiz", title: "Seas" }]);
    expect(place({ itemId: "quiz", slide: 0, black: false }, { items: [quiz], quizCodes: { quiz1: "ABC123" } }).at).toEqual({ itemId: "quiz", quiz: { code: "ABC123" } });
  });

  it("has a Bible passage's words only where they may be on screens, with its copyright", () => {
    const passage: SetItemPassage = { bibleId: "b", reference: "John 11:35", bookName: "John", bible: { name: "World English Bible", abbreviation: "WEB", copyright: "Public domain" }, chapters: [{ number: 11, verses: [{ number: "35", text: "Jesus wept." }] }] as unknown as SetItemPassage["chapters"], projection: true };
    const page = (projection: boolean) => phoneItems([{ ...none, item: { id: "bible" }, passage: { ...passage, projection } }], {})[0];
    expect(page(true)).toMatchObject({ kind: "words", title: "John 11:35 (WEB)", credit: ["Public domain"], slides: [{}] });
    expect(page(false)).toMatchObject({ slides: [] });
  });

  it("is nowhere while nothing is on the screens", () => {
    expect(place(null).at).toEqual({});
    expect(place({ itemId: "song", slide: 0, black: true }).at).toEqual({});
    expect(place({ itemId: "song", slide: 0, black: false }, { stage: { layers: { hidden: ["content"], title: false } } as never }).at).toEqual({});
  });

  it("says where what's presented is", () => {
    expect(place({ itemId: "song", slide: 0, line: 1, black: false }).at).toEqual({ itemId: "song", slide: 0, line: 1 });
    expect(place({ itemId: "deck", slide: 1, black: false }).at).toMatchObject({ itemId: "deck", slideId: "sld_2" });
  });

  it("knows only the item when the presenter's slides are others, and says to read the set again", () => {
    expect(place({ itemId: "text", slide: 0, black: false, slideKey: "other" })).toEqual({ stale: true, at: { itemId: "text" } });
    const key = slideKey(setItemSlides({ text: items[1]!.text }));
    expect(place({ itemId: "text", slide: 1, black: false, slideKey: key })).toEqual({ stale: false, at: { itemId: "text", slide: 1 } });
    expect(place({ itemId: "gone", slide: 0, black: false })).toEqual({ stale: true, at: {} });
  });
});
