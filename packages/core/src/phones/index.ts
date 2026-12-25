import type { ArrangementDocumentV2 } from "../schemas/arrangement-document-v2.js";
import type { SongDocumentV2 } from "../schemas/song-document-v2.js";
import type { SetlistSongView } from "../api-client/types/sets.js";
import { passageCredit, passageTitle, setItemDeck, setItemDeckCut, setItemSlides, slideKey, type ScreenSlide } from "../screens/index.js";
import { deckFileIds, publicDeckDocument, type DeckBrandView, type DeckDocument, type DeckFileView, type SetItemDeck } from "../slides/index.js";
import { deckCalendarRefs, type DeckCalendars } from "../slides/calendar.js";
import { deckPassageRefs, type DeckPassages } from "../slides/passages.js";
import type { HtmlAct } from "../slides/html.js";
import { renderChart } from "../song-document/render.js";
import { screenLayers, type SyncPresenting, type SyncStage } from "../sync/index.js";

// A set's public page (issues #818, #933): the whole set - its words, passages and slides - in the browser of whoever
// has its link, with no account, following along when someone presents. Never its chords, its notes, anybody's name, a
// hidden slide nobody opened, or what a quiz asks before it's played.

/** How many phones follow one set at most. */
export const PHONES_MAX = 1000;

/** The words on at once: a slide of a song, a text or a Bible passage. */
export interface PhoneWords {
  /** Its section, or its verses. */
  label: string | null;
  lines: string[];
  numbers?: ScreenSlide["numbers"];
}

/** One of the set's items on the page. */
export type PhoneItem =
  /** A song, a text or a passage, in the order it's sung, cut as the screens cut it. */
  | { id: string; kind: "words"; title: string | null; slides: PhoneWords[]; credit: string[] }
  /** A presentation, with only the files, verses and calendars its slides use. */
  | { id: string; kind: "slides"; title: string; document: DeckDocument; files: DeckFileView[]; brand: DeckBrandView | null; passages: DeckPassages; calendars: DeckCalendars }
  /** A quiz: its name only, until it's played. */
  | { id: string; kind: "quiz"; title: string };

/** What's presented now, on the page: empty while nothing is. */
export interface PhonePlace {
  itemId?: string;
  /** Which of its words are on. */
  slide?: number;
  /** Which of its slides is. */
  slideId?: string;
  /** The line being sung. */
  line?: number;
  /** The slide's build, or an HTML presentation's page. */
  step?: number;
  acts?: HtmlAct[];
  pressed?: SyncPresenting["pressed"];
  /** The quiz being played, by its code: null while it starts. */
  quiz?: { code: string | null };
}

/** A set's public link, as whoever may turn it on sees it. */
export interface PhoneLink {
  /** The page's address: long enough not to be guessed. */
  url: string;
  /** How many phones have it open now. */
  followers: number;
}

/** What a link opens: the set's name. What's in it comes on /sync (`phone-watch`). */
export interface PhoneLinkOpened {
  set: { name: string | null; eventDate: string | null; fromEvent?: boolean };
}

export type PhoneCredits = Record<string, { writers: string[]; copyright: string | null; ccli: string | null }>;

/** What's read of a set's item (SetlistSongView): never its notes, its people or its key. */
type SetItemRead = Pick<SetlistSongView, "text" | "passage" | "deck" | "quiz"> & {
  item: { id: string };
  /** `document`: null for one that can't be read. */
  song: { id: string; title: string; document: SongDocumentV2 | null } | null;
  arrangement: { document: ArrangementDocumentV2 } | null;
};

/** An item's slides, as every client cuts them: presenting counts in these. */
function cutItem(view: SetItemRead): ScreenSlide[] {
  const chart = view.song?.document ? renderChart(view.song.document, view.arrangement?.document ?? null) : null;
  return setItemSlides({ chart, text: view.text, passage: view.passage, deck: setItemDeckCut(setItemDeck(view)) });
}

/** The set as its public page shows it. `openedSlide`: a hidden slide someone presents, shown while they do. */
export function phoneItems(items: readonly SetItemRead[], credits: PhoneCredits, openedSlide?: string): PhoneItem[] {
  return items.map((view): PhoneItem => {
    const { id } = view.item;
    const deck = setItemDeck(view);
    if (deck) return deckItem(id, deck, openedSlide);
    const song = view.song ? credits[view.song.id] : undefined;
    const credit = view.passage ? [passageCredit(view.passage)] : song ? [song.writers.join(", "), song.copyright, song.ccli && `CCLI ${song.ccli}`] : [];
    return {
      id,
      kind: "words",
      title: view.song?.title ?? (view.passage ? passageTitle(view.passage) : view.text?.title || null),
      slides: cutItem(view).map(({ label, lines, numbers }) => ({ label, lines, ...(numbers && { numbers }) })),
      credit: credit.filter((one): one is string => !!one),
    };
  });
}

function deckItem(id: string, deck: SetItemDeck, openedSlide?: string): PhoneItem {
  // What a quiz asks is seen once it's played, on its own page.
  const slides = deck.document.slides.filter((slide) => !slide.quiz).map((slide) => (slide.id === openedSlide ? { ...slide, hidden: false } : slide));
  if (slides.length === 0) return { id, kind: "quiz", title: deck.name };
  const document = publicDeckDocument({ ...deck.document, slides });
  const used = new Set(deckFileIds(document));
  const pick = <T,>(refs: { key: string }[], from: Record<string, T> | undefined) => Object.fromEntries(refs.flatMap(({ key }) => (from?.[key] ? [[key, from[key]]] : []))) as Record<string, T>;
  return {
    id,
    kind: "slides",
    title: deck.name,
    document,
    files: deck.files.filter((file) => used.has(file.id)).map((file) => ({ ...file, filename: "" })),
    brand: deck.brand ?? null,
    passages: pick(deckPassageRefs(document), deck.passages),
    calendars: pick(deckCalendarRefs(document), deck.calendars),
  };
}

/**
 * Where what's presented is on the page. `stale`: the presenter cut the item
 * into other slides (it was edited since it was read here), so only the item
 * is known, not which of its words: read the set again.
 */
export function phonePlace({
  items,
  presenting,
  stage,
  quizCodes,
}: {
  items: readonly SetItemRead[];
  presenting: SyncPresenting | null | undefined;
  stage: Pick<SyncStage, "layers"> | null;
  /** The set's quizzes being played, by quiz. */
  quizCodes: Record<string, string>;
}): { at: PhonePlace; stale: boolean } {
  if (!presenting || presenting.black || !screenLayers(stage?.layers, presenting).shown.content) return { at: {}, stale: false };
  const view = items.find((one) => one.item.id === presenting.itemId);
  // Not in the copy read here: added since.
  if (!view) return { at: {}, stale: true };
  const { itemId } = presenting;
  const slides = cutItem(view);
  const stale = !!presenting.slideKey && slideKey(slides) !== presenting.slideKey;
  const slide = slides[presenting.slide];
  if (!slide || stale) return { at: { itemId }, stale };
  if (!slide.deck) return { at: { itemId, slide: presenting.slide, ...(presenting.line !== undefined && { line: presenting.line }) }, stale };
  const { slideId, step } = slide.deck;
  const quiz = setItemDeck(view)?.document.slides.find((one) => one.id === slideId)?.quiz;
  if (quiz) return { at: { itemId, quiz: { code: quizCodes[quiz.quizId] ?? null } }, stale };
  return {
    at: { itemId, slideId, ...(step !== undefined && { step }), ...(presenting.acts?.length && { acts: presenting.acts }), ...(presenting.pressed && { pressed: presenting.pressed }) },
    stale,
  };
}
