import type { ArrangementDocumentV2 } from "../schemas/arrangement-document-v2.js";
import type { SongDocumentV2 } from "../schemas/song-document-v2.js";
import type { SetlistSongView } from "../api-client/types/sets.js";
import { passageCredit, passageTitle, setItemDeck, setItemDeckCut, setItemSlides, slideKey, type ScreenSlide } from "../screens/index.js";
import { deckFileIds, publicDeckDocument, type DeckBrandView, type DeckDocument, type DeckFileView } from "../slides/index.js";
import { deckCalendarRefs, type DeckCalendars } from "../slides/calendar.js";
import { deckPassageRefs, type DeckPassages } from "../slides/passages.js";
import type { HtmlAct } from "../slides/html.js";
import { renderChart } from "../song-document/render.js";
import { screenLayers, type SyncPresenting, type SyncStage } from "../sync/index.js";

// A set followed on phones (issue #818): a meeting without a screen, its words and slides on the phone of whoever has
// the link, in the browser, with no account. A phone only ever gets what's shown now: nothing of what comes next, no
// chords, no notes, nobody's name, no quiz's right answers.

/** How many phones follow one set at most. */
export const PHONES_MAX = 1000;
/** A link nobody stopped, on a set whose Live never started, works this long. */
export const PHONE_LINK_DAYS = 7;

/** What a phone shows. */
export type PhoneContent =
  /** Nothing is shown now: before it starts, between two items, or the screens are black. */
  | { kind: "waiting" }
  /** The link was stopped, or Live ended: nothing comes after it. */
  | { kind: "ended" }
  /** A slide of a song, a text or a Bible passage. */
  | { kind: "words"; title: string | null; label: string | null; lines: string[]; numbers?: ScreenSlide["numbers"]; credit: string[] }
  /** A presentation's slide, alone, with only its own files, verses and calendars' events (older servers leave these out). */
  | { kind: "slide"; document: DeckDocument; files: DeckFileView[]; brand: DeckBrandView | null; passages: DeckPassages; calendars?: DeckCalendars }
  /** A quiz: played as with its own code. Null while it starts. */
  | { kind: "quiz"; code: string | null };

/** Where it is on what it shows: sent alone while that stays the same. */
export interface PhonePlace {
  /** The line being sung. */
  line?: number;
  /** The slide's build, or an HTML presentation's page. */
  step?: number;
  acts?: HtmlAct[];
  pressed?: SyncPresenting["pressed"];
}

/** A set's sharing to phones, as whoever may turn it on sees it. */
export interface PhoneLink {
  code: string;
  /** The page's address, for the QR code. */
  url: string;
  /** How many phones follow it now. */
  followers: number;
}

/** What a phone's code opens: the set's name, and the token it follows it with on /sync (`phone-watch`). */
export interface PhoneLinkOpened {
  set: { name: string | null; eventDate: string | null; fromEvent?: boolean };
  token: string;
}

export type PhoneCredits = Record<string, { writers: string[]; copyright: string | null; ccli: string | null }>;

/** What's read of a set's item (SetlistSongView): never its notes, its people or its key. */
type PhoneItem = Pick<SetlistSongView, "text" | "passage" | "deck" | "quiz"> & {
  item: { id: string };
  /** `document`: null for one that can't be read. */
  song: { id: string; title: string; document: SongDocumentV2 | null } | null;
  arrangement: { document: ArrangementDocumentV2 } | null;
};

const WAITING: PhoneContent = { kind: "waiting" };

/**
 * What the phones show for what's presented. `stale`: the presenter cut the
 * item into other slides (it was edited since it was read here), so it has no
 * words rather than another slide's, as on the screens: read it again.
 */
export function phoneShown({
  items,
  credits,
  presenting,
  stage,
  quizCodes,
}: {
  items: readonly PhoneItem[];
  credits: PhoneCredits;
  presenting: SyncPresenting | null | undefined;
  stage: Pick<SyncStage, "layers"> | null;
  /** The set's quizzes being played, by quiz. */
  quizCodes: Record<string, string>;
}): { content: PhoneContent; at: PhonePlace; stale: boolean } {
  const nothing = { content: WAITING, at: {}, stale: false };
  if (!presenting || presenting.black || !screenLayers(stage?.layers, presenting).shown.content) return nothing;
  const view = items.find((one) => one.item.id === presenting.itemId);
  // Not in the copy read here: added since.
  if (!view) return { ...nothing, stale: true };
  const deck = setItemDeck(view);
  const chart = view.song?.document ? renderChart(view.song.document, view.arrangement?.document ?? null) : null;
  const slides = setItemSlides({ chart, text: view.text, passage: view.passage, deck: setItemDeckCut(deck) });
  const stale = !!presenting.slideKey && slideKey(slides) !== presenting.slideKey;
  const slide = slides[presenting.slide];
  if (!slide) return { ...nothing, stale };

  if (deck) {
    const found = deck.document.slides.find((one) => one.id === slide.deck?.slideId);
    if (!found) return { ...nothing, stale };
    if (found.quiz) return { content: { kind: "quiz", code: quizCodes[found.quiz.quizId] ?? null }, at: {}, stale };
    // On its own, and shown even if it's a hidden one a button opened.
    const document = publicDeckDocument({ ...deck.document, slides: [{ ...found, hidden: false }] });
    const used = new Set(deckFileIds(document));
    const passages = Object.fromEntries(deckPassageRefs(document).flatMap(({ key }) => (deck.passages?.[key] ? [[key, deck.passages[key]]] : [])));
    const calendars = Object.fromEntries(deckCalendarRefs(document).flatMap(({ key }) => (deck.calendars?.[key] ? [[key, deck.calendars[key]]] : [])));
    return {
      content: { kind: "slide", document, files: deck.files.filter((file) => used.has(file.id)).map((file) => ({ ...file, filename: "" })), brand: deck.brand ?? null, passages, calendars },
      at: { ...(slide.deck?.step !== undefined && { step: slide.deck.step }), ...(presenting.acts?.length && { acts: presenting.acts }), ...(presenting.pressed && { pressed: presenting.pressed }) },
      stale,
    };
  }

  const song = view.song ? credits[view.song.id] : undefined;
  const credit = view.passage ? [passageCredit(view.passage)] : song ? [song.writers.join(", "), song.copyright, song.ccli && `CCLI ${song.ccli}`] : [];
  return {
    content: {
      kind: "words",
      title: view.song?.title ?? (view.passage ? passageTitle(view.passage) : view.text?.title || null),
      label: slide.label,
      lines: stale ? [] : slide.lines,
      ...(slide.numbers && !stale && { numbers: slide.numbers }),
      credit: credit.filter((one): one is string => !!one),
    },
    at: presenting.line === undefined || stale ? {} : { line: presenting.line },
    stale,
  };
}
