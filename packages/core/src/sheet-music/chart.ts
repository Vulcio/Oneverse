import { emptyDetails, type SongFileDetails } from "../import-detection/song-details.js";
import { formatKey } from "../music-keys/transpose.js";
import { BAR, blocksOf, chartOf, playedBar, type BarContent, type Block, type Syllable } from "../pdf-chart/sheet-blocks.js";
import { sheetChord } from "../pdf-chart/sheet-music.js";
import { harmonyText } from "./edit.js";
import { transposeChord } from "../chords/chord.js";
import { placed, stepsToKey, verseOf, voiceOf, type SheetMusic } from "./read.js";
import { childOf, childrenOf, numberOf, textOf, within, type XmlElement } from "./xml.js";

/** A syllable where it's sung, in quarter notes from its bar's start, until the next one or a rest. */
interface Sung {
  at: number;
  until: number;
  text: string;
  joined: boolean;
  voice: string;
}

/** A bar as written: each verse's syllables, and its chord symbols. */
interface WrittenBar {
  verses: Map<string, Sung[]>;
  chords: { at: number; chord: string }[];
  inEnding: boolean;
  /** The voices that sing on its first beat, a note of the bar before held too. */
  onFirstBeat: Set<string>;
  /** In quarter notes. */
  length: number;
}

/** A lyric's words: several syllables on one note are joined by <elision>. */
const lyricText = (lyric: XmlElement) => lyric.children.map((child) => (child.name === "text" ? child.text : child.name === "elision" ? child.text || " " : "")).join("").replace(/[\s‿]+/g, " ").trim();
const goesOn = (lyric: XmlElement) => ["begin", "middle"].includes([...childrenOf(lyric, "syllabic")].pop()?.text.trim() ?? "");

/**
 * The words of the voice that sings the most of them, and where it's silent
 * those of the voices on its staff (a verse whose notes are written apart);
 * in a bar where neither sings, another part's.
 */
function writtenBars({ root, score }: SheetMusic): WrittenBar[] {
  const parts = childrenOf(root, "part").map((part) => childrenOf(part, "measure"));
  const divisions = parts.map(() => 1);
  const sung = new Map<string, number>();
  let ending = false;
  const bars = score.bars.map((_, index) => {
    const voices = new Map<string, Map<string, Sung[]>>();
    const chords: WrittenBar["chords"] = [];
    const onFirstBeat = new Set<string>();
    let barLength = 0;
    let inEnding = ending;
    parts.forEach((part, place) => {
      const measure = part[index];
      if (!measure) return;
      for (const attributes of childrenOf(measure, "attributes")) divisions[place] = numberOf(attributes, "divisions") || divisions[place]!;
      for (const { type } of childrenOf(measure, "barline").flatMap((barline) => childrenOf(barline, "ending").map((one) => one.attributes))) {
        if (type === "start") inEnding = true;
        ending = type === "start";
      }
      const quarter = divisions[place]!;
      const last = new Map<string, Sung[]>();
      for (const { element, at, length } of placed(measure).elements) {
        if (element.name === "harmony") {
          const start = at / quarter + (numberOf(element, "offset") ?? 0) / quarter;
          const written = harmonyText(element);
          const chord = sheetChord(written) ?? written;
          if (chord && !chords.some((one) => one.at === start && one.chord === chord)) chords.push({ at: start, chord });
        }
        if (element.name !== "note" || childOf(element, "chord")) continue;
        const voice = `${place}.${voiceOf(element)}`;
        const [start, until] = [at / quarter, (at + length) / quarter];
        barLength = Math.max(barLength, until);
        if (!start && !childOf(element, "rest")) onFirstBeat.add(voice);
        const lyrics = childrenOf(element, "lyric").filter(lyricText);
        // Held: over the notes without a syllable, not over a rest.
        if (!lyrics.length && !childOf(element, "rest")) for (const held of last.get(voice) ?? []) if (held.until === start) held.until = until;
        if (!lyrics.length) continue;
        const verses = voices.get(voice) ?? voices.set(voice, new Map()).get(voice)!;
        const now = lyrics.map((lyric): Sung => {
          const syllable = { at: start, until, text: lyricText(lyric), joined: goesOn(lyric), voice };
          const verse = verseOf(lyric);
          (verses.get(verse) ?? verses.set(verse, []).get(verse)!).push(syllable);
          return syllable;
        });
        last.set(voice, now);
        sung.set(voice, (sung.get(voice) ?? 0) + now.length);
      }
    });
    return { voices, chords: chords.sort((a, b) => a.at - b.at), inEnding, onFirstBeat, length: barLength };
  });
  const most = [...sung].sort((a, b) => b[1] - a[1]).map(([voice]) => voice);
  return bars.map(({ voices, ...bar }) => {
    const first = most.find((voice) => voices.has(voice));
    const verses = new Map<string, Sung[]>();
    for (const voice of most.filter((one) => voices.has(one) && one.split(".")[0] === first?.split(".")[0]))
      for (const [verse, syllables] of voices.get(voice)!) {
        const had = verses.get(verse) ?? [];
        verses.set(verse, [...had, ...syllables.filter((one) => !had.some((other) => other.at < one.until && one.at < other.until))].sort((a, b) => a.at - b.at));
      }
    return { ...bar, verses };
  });
}

const words = (sung: Sung[] | undefined) => (sung ?? []).map(({ text }) => text.toLowerCase().replace(/[^\p{L}]/gu, "")).join(" ").trim();

/**
 * The order it's played in, then again, from the first bar they share, for
 * each verse under the others that no repeat sign takes: a hymn without any,
 * or one whose chorus alone is repeated. Not for bars played several times
 * already: the sheet says what's sung there.
 */
function playedForWords({ score }: SheetMusic, bars: WrittenBar[]): { bar: number; pass: number }[] {
  const { order, verses } = score;
  const first = order.findIndex(({ bar }) => bars[bar]!.verses.size > 1);
  if (first < 0) return order;
  const unsung = verses.flatMap((verse, index) => {
    const places = order.filter(({ bar }) => bars[bar]!.verses.size > 1 && bars[bar]!.verses.has(verse));
    const once = places.length > 0 && new Set(places.map(({ bar }) => bar)).size === places.length;
    return once && places.every(({ pass }) => pass !== index + 1) ? [index + 1] : [];
  });
  return [...order, ...unsung.flatMap((pass) => order.slice(first).map(({ bar }) => ({ bar, pass })))];
}

/** For each bar, the bars around it with verses stacked under them, when what those verses sing differs. */
function stackedStretches(bars: WrittenBar[]): (object | null)[] {
  const stretches: (object | null)[] = bars.map(() => null);
  for (let first = 0; first < bars.length; ) {
    let end = first;
    // Bars without words don't end one.
    while (end < bars.length && bars[end]!.verses.size !== 1) end++;
    const here = bars.slice(first, end);
    if (here.some(({ verses }) => new Set([...verses.values()].map(words)).size > 1)) {
      const stretch = {};
      for (let index = first; index < end; index++) stretches[index] = stretch;
    }
    first = Math.max(end, first + 1);
  }
  return stretches;
}

/**
 * A bar's words and chords for a chart: each chord on the syllable sung when
 * it starts, a held one too, unless it has one; over a rest, on the next one,
 * or after the last.
 */
function contentOf(sung: Sung[], chords: WrittenBar["chords"]): BarContent {
  const syllables = sung.map(({ text, joined }): Syllable => {
    const number = /^(\d{1,2})[.)]\s*(?=\S)/.exec(text);
    return { text: number ? text.slice(number[0].length) : text, x0: 0, x1: 0, joined, chords: [], ...(number ? { verse: Number(number[1]) } : {}) };
  });
  const content: BarContent = { lead: [], syllables, trailing: [] };
  for (const { at, chord } of chords) {
    const mark = { chord, x: at };
    const under = sung.findIndex((one) => one.at <= at + 1e-6 && at < one.until - 1e-6);
    const next = sung.findIndex((one) => one.at > at);
    // A second chord over a word's held end: after it, with the next word ("[F]naï ! [G]Tu").
    const after = under >= 0 && !syllables[under]!.joined && at > sung[under]!.at && syllables[under]!.chords.length > 0;
    const target = under >= 0 && !after ? under : next;
    if (target >= 0) syllables[target]!.chords.push(mark);
    else content.trailing.push(mark);
  }
  return content;
}

/** How long before a bar its first syllable may start, held into it, in quarter notes. */
const EARLY = 1;
/** Whether a bar's first beat is on the last syllable of the one before, sung just before the bar line and held: "pour le Sei- | gneur" with the bar's chord on "gneur". */
function startsEarly(before: { sung: Sung[]; bar: WrittenBar } | null, here: { sung: Sung[]; bar: WrittenBar }): boolean {
  const last = before?.sung.at(-1);
  if (!before || !last || here.sung[0]?.at === 0) return false;
  return last.at > 0 && before.bar.length - last.at <= EARLY && last.until >= before.bar.length - 1e-6 && here.bar.onFirstBeat.has(last.voice);
}

/** Capitals inside a sentence. */
const NAMES = /^(dieu|seigneur|christ|j[ée]sus|p[èe]re|fils|roi|esprit|saint|agneau|sauveur|[ée]ternel|marie|isra[ëe]l|lord|god|father|son|king|holy|spirit|savior|saviour|lamb|croix|sang|nom|parole|gr[âa]ce|amour|bon|berger|haut|cross|blood|name|word|shepherd)$/;
/** God's too, in some books; a line's first word as often, then at a bar's start. */
const HIS = /^(?:ton|ta|tes|toi|tu|te|son|sa|ses|lui|il|thy|thee|thou|thine|you|your|him|his|he)$/;
/** Words no line ends with: what follows them goes on, capital or not. */
const LEADS_ON = /^(?:le|la|les|l'|un|une|des?|du|d'|au|aux|[àa]|en|et|ou|par|pour|sur|dans|sans|avec|vers|sous|que|qu'|qui|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?|ce|cet|cette|ces|the|an|of|in|on|to|for|by|with|from|and|or|my|thy|your|his|her|our|their)$/;
/** The word a syllable starts, whole. */
function wordAt(syllables: { text: string; joined: boolean }[], from: number): string {
  let word = "";
  for (let index = from; index < syllables.length; index++) {
    word += syllables[index]!.text;
    if (!syllables[index]!.joined) break;
  }
  return word.replace(/^\P{L}+|\P{L}+$/gu, "");
}

const startsSentence = (syllables: { text: string; joined: boolean }[], index: number, opensBar = index === 0) => {
  // A bar that opens with a capital starts a word, even after one the file leaves unfinished.
  if (!opensBar && syllables[index - 1]?.joined) return false;
  const word = wordAt(syllables, index);
  if (!/^\p{Lu}/u.test(word) || NAMES.test(word.toLowerCase()) || (!opensBar && HIS.test(word.toLowerCase()))) return false;
  let start = index - 1;
  while (start > 0 && syllables[start - 1]!.joined) start--;
  return start < 0 || !LEADS_ON.test(wordAt(syllables, start).toLowerCase().replace(/’/g, "'"));
};

/** Where a French word is written with a hyphen, which a file's syllables don't tell from one word: "lui|même", "suis|je", "louez|le". */
const HYPHENS = /^(?:(?:moi|toi|lui|elle|soi|nous|vous|eux|elles)\|mêmes?|(?:d['’])?(?:ici|là)\|(?:bas|haut)|saint\|esprit|j[ée]sus\|christ|bien\|aimée?s?|tout\|petits?|très\|haut|(?:au|par)\|(?:delà|dessus|dessous|devant)|tout(?:e?s)?\|puissante?s?|nouveau\|n[ée]s?|(?:celui|celle|ceux|celles)\|(?:ci|là)|(?:suis|puis|dois|ai|vois|dis|sais)\|je|(?:es|as|peux|veux|vois|sais|dis|viens)\|tu|\p{L}*(?:t|d)\|(?:il|elle|on|ils|elles)|\p{L}{2,}\|(?:moi|toi)|\p{L}{3,}\|nous|\p{L}{2,}[dnrt]s\|(?:le|la|les|lui|leur)|\p{L}{2,}(?:ez|ons)\|(?:le|la|les|lui|leur|moi|nous|vous|en|y))$/iu;

function putHyphens(syllables: Syllable[]) {
  syllables.forEach((syllable, index) => {
    if (!syllable.joined) return;
    let start = index;
    while (syllables[start - 1]?.joined) start--;
    const before = syllables.slice(start, index + 1).map(({ text }) => text).join("").replace(/^\P{L}+/u, "");
    if (HYPHENS.test(`${before}|${wordAt(syllables, index + 1)}`)) syllable.text += "-";
  });
}

/** The most syllables sung before the bar their words lead to. */
const MOST_PICKUP = 5;

/** Where the words that lead to the next bar start among a bar's: after a stop, a rest or with a capital ("fié. | J'ai mis | mon espoir"); null when the phrase goes on across the bar line. */
function pickupFrom(sung: Sung[], next: Sung[]): number | null {
  if (!next.length || !sung.length || /[.!?;:]\W*$/.test(sung.at(-1)!.text)) return null;
  for (let index = sung.length - 1; index >= Math.max(0, sung.length - MOST_PICKUP); index--) {
    const [before, here] = [sung[index - 1], sung[index]!];
    if (before?.joined) continue;
    if (before ? /[.,!?;:]\W*$/.test(before.text) || here.at - before.until > 0.2 : here.at > 0.2) return index;
    if (startsSentence(sung, index)) return index;
  }
  return null;
}

/** A word cut where a section ends ("il m'a li- | bé- | ré, ma dette") goes to the one it leads to, from the start of its phrase when that's near. */
function wholeWords(blocks: Block[]) {
  blocks.forEach((block, index) => {
    const next = blocks[index + 1]?.parts[0];
    const syllables = block.parts.flatMap((part) => part.syllables);
    if (!next || !syllables.at(-1)?.joined) return;
    const starts = syllables.flatMap((_, at) => (syllables[at - 1]?.joined ? [] : [at]));
    const phrase = [...starts].reverse().find((at) => at > 0 && /[.,!?;:]\W*$/.test(syllables[at - 1]!.text));
    let count = syllables.length - (phrase !== undefined && syllables.length - phrase <= 2 * MOST_PICKUP ? phrase : starts.at(-1)!);
    if (count === syllables.length) return;
    const moved: Syllable[] = [];
    while (count > 0) {
      const part = block.parts.at(-1)!;
      const taken = part.syllables.splice(-count);
      moved.unshift(...taken);
      count -= taken.length;
      if (!part.syllables.length) block.parts.pop();
    }
    next.syllables.unshift(...moved);
    next.continues = false;
  });
}

/** Its title (a file's name, "0711-Son_amour", made one), who wrote it, its key, tempo and time signature. */
function detailsOf({ root, score }: SheetMusic): SongFileDetails {
  const details = emptyDetails();
  const identification = childOf(root, "identification");
  const title = textOf(childOf(root, "work"), "work-title") || textOf(root, "movement-title");
  if (title) details.title = title.replace(/^\d+-(?=\S*_)/, "").replace(/[\s_]+/g, " ").replace(/(?<!\.)\.$/, "").trim();
  for (const creator of childrenOf(identification, "creator")) {
    const name = creator.text.replace(/\s+/g, " ").trim();
    if (name && creator.attributes.type === "composer") details.composers.push(name);
    if (name && ["lyricist", "poet"].includes(creator.attributes.type ?? "")) details.lyricists.push(name);
  }
  const minor = textOf(within(root, "key")[0], "mode") === "minor";
  details.key = formatKey({ semitone: (((7 * score.bars[0]!.fifths + (minor ? 9 : 0)) % 12) + 12) % 12, minor });
  if (score.tempo) details.tempo = Math.round(score.tempo);
  details.timeSignature = `${score.time.numerator}/${score.time.denominator}`;
  return details;
}

/** A chorus that comes back as it was: its name alone, which a song reads as the same section again. */
export function named(chart: string): string {
  let last = "";
  return chart
    .split("\n\n")
    .map((block) => {
      if (!block.startsWith("Chorus\n")) return block;
      if (block === last) return "Chorus";
      return (last = block);
    })
    .join("\n\n");
}

/**
 * A song's chart from its sheet music (issue #1045), as text the song form
 * reads: its words by whole word and line, the chords on their syllables,
 * its bars, in the order they're played - a verse for each time through, and
 * the words that come back as the chorus. In the song's key when it has one,
 * else the sheet's. Empty when it has neither words nor chords.
 */
export function sheetMusicChart(music: SheetMusic, songKey: string | null = null): { chart: string; details: SongFileDetails } {
  const { score } = music;
  const bars = writtenBars(music);
  const details = detailsOf(music);
  const steps = stepsToKey(score, songKey);
  if (steps) for (const { chords } of bars) for (const one of chords) one.chord = transposeChord(one.chord, steps, songKey);
  if (steps !== null) details.key = songKey!;
  if (!bars.some((bar) => bar.verses.size || bar.chords.length)) return { chart: "", details };
  const stretches = stackedStretches(bars);
  const sheet = {};
  const order = playedForWords(music, bars);
  const bySung = order.map(({ bar, pass }) => {
    const { verses } = bars[bar]!;
    const verse = score.verses[Math.min(pass, score.verses.length) - 1] ?? "";
    return { verse, sung: verses.get(verse) ?? (stretches[bar] ? [] : ([...verses.values()][0] ?? [])) };
  });
  // Words that lead to the next bar go with it: a verse ends before "J'ai mis | mon espoir", the chorus.
  let led: Syllable[] = [];
  let lastSung: Syllable | null = null;
  const played = order.flatMap(({ bar }, index) => {
    const { chords, inEnding } = bars[bar]!;
    const { verse, sung } = bySung[index]!;
    const stretch = stretches[bar]!;
    const previous = order[index - 1];
    // A bar that starts on a syllable already sung: its bar line and its first chord are there.
    const early = lastSung && previous && startsEarly({ sung: bySung[index - 1]!.sung, bar: bars[previous.bar]! }, { sung, bar: bars[bar]! }) ? lastSung : null;
    const onEarly = early ? chords.filter(({ at }) => at === 0) : [];
    early?.chords.push({ chord: BAR, x: 0 }, ...onEarly.map(({ chord }) => ({ chord, x: 0 })));
    const content = contentOf(sung, chords.slice(onEarly.length));
    lastSung = content.syllables.at(-1) ?? null;
    const about = { staff: stretch ?? sheet, verse: stretch ? score.verses.indexOf(verse) + 1 : null, inEnding };
    const sungBefore = bySung[index - 1]?.sung ?? [];
    content.syllables.forEach((syllable, at) => (syllable.startsLine = startsSentence([...sungBefore, ...sung], sungBefore.length + at, at === 0)));
    const from = pickupFrom(sung, bySung[index + 1]?.sung ?? []);
    const leads = from === null ? [] : content.syllables.splice(from);
    if (leads.length) leads.at(-1)!.chords.push(...content.trailing.splice(0));
    const before = led;
    led = leads;
    // Nothing else in the bar: it goes whole, its bar line too.
    if (leads.length && !content.syllables.length) {
      if (!early) leads[0]!.chords.unshift({ chord: BAR, x: 0 });
      led = [...before, ...leads];
      return [];
    }
    if (!before.length) return playedBar(content, { ...about, opens: index === 0 && score.bars[bar]!.pickup }).map((one) => ({ ...one, first: one.first && !early }));
    // Its bar line comes after them.
    if (!early) content.syllables[0]!.chords.unshift({ chord: BAR, x: 0 }, ...content.lead.splice(0));
    content.syllables.unshift(...before);
    return playedBar(content, { ...about, opens: false }).map((one) => ({ ...one, first: false }));
  });
  const blocks = blocksOf(played);
  wholeWords(blocks);
  putHyphens(blocks.flatMap((block) => block.parts.flatMap((part) => part.syllables)));
  return { chart: named(chartOf(blocks)), details };
}
