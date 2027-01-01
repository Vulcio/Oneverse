/** Home-made scores for the shared cases: a few bars of nothing in particular, never a published song. */

const note = (pitch: string, duration: number, inside = "") => {
  const [, step, alter, octave] = /^([A-G])(b|#)?(\d)$/.exec(pitch) ?? [];
  return `<note>${step ? `<pitch><step>${step}</step>${alter ? `<alter>${alter === "#" ? 1 : -1}</alter>` : ""}<octave>${octave}</octave></pitch>` : "<rest/>"}<duration>${duration}</duration><voice>1</voice>${inside}</note>`;
};
const lyric = (verse: number, text: string, syllabic = "single") => `<lyric number="${verse}"><syllabic>${syllabic}</syllabic><text>${text}</text></lyric>`;
const barline = (location: string, inside: string) => `<barline location="${location}">${inside}</barline>`;
const start = (clef: string, line: number, extra = "") => `<attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>${clef}</sign><line>${line}</line>${extra}</clef></attributes>`;
const again = barline("right", '<repeat direction="backward"/>');

function score(parts: [name: string, bars: string[]][], numbers: string[] = []): string {
  const bar = (inside: string, index: number) => `<measure number="${numbers[index] ?? index + 1}"${numbers[index] === "X1" ? ' implicit="yes"' : ""}>${inside}</measure>`;
  return `<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise version="4.0"><part-list>${parts.map(([name], index) => `<score-part id="P${index + 1}"><part-name>${name}</part-name></score-part>`).join("")}</part-list>${parts.map(([, bars], index) => `<part id="P${index + 1}">${bars.map(bar).join("")}</part>`).join("")}</score-partwise>`;
}

/** Four voices, each in its part, the words under the alto's: a pickup, two bars, repeated for its three verses. */
export const HYMN = score(
  [
    ["Soprano", [`${start("G", 2)}${note("D5", 2)}`, `<harmony><root><root-step>G</root-step></root><kind>major</kind></harmony>${note("B4", 4)}${note("A4", 2)}`, `${note("G4", 6)}${again}`]],
    ["Alto", [`${start("G", 2)}${note("G4", 2, lyric(1, "One") + lyric(2, "Two") + lyric(3, "Three"))}`, `${note("G4", 2, lyric(1, "hap", "begin"))}${note("D4", 2, lyric(1, "py", "end"))}${note("F#4", 2, lyric(1, "day") + lyric(2, "days"))}`, `${note("D4", 6, lyric(1, "sung"))}${again}`]],
    ["Ténor", [`${start("G", 2, "<clef-octave-change>-1</clef-octave-change>")}${note("B3", 2)}`, `${note("D4", 4)}${note("C4", 2)}`, `${note("B3", 6)}${again}`]],
    ["Basse", [`${start("F", 4)}${note("G3", 2)}`, `${note("G3", 4)}${note("D3", 2)}`, `${note("G2", 6)}${again}`]],
  ],
  ["X1", "1", "2"],
);

/** A chart's section, as looked for on a sheet. */
export const pass = (id: string, text: string) => ({ section: { id }, lines: [{ kind: "lyric" as const, text }] });
export const HYMN_PASSES = [pass("v1", "One happy day sung"), pass("v2", "Two days"), pass("v3", "Three")];

const chord = (step: string, kind = "major", bass = "") => `<harmony><root><root-step>${step}</root-step></root><kind>${kind}</kind>${bass ? `<bass><bass-step>${bass}</bass-step><bass-alter>1</bass-alter></bass>` : ""}</harmony>`;

/** Two verses under one another, then a chorus with one line of words, all of it repeated; a chord between two words, one over a rest. */
export const VERSES_AND_CHORUS = score([
  [
    "Voice",
    [
      `<direction><sound tempo="96"/></direction>${start("G", 2)}${chord("G")}${note("G4", 2, lyric(1, "Morn", "begin") + lyric(2, "Eve", "begin"))}${note("A4", 2, lyric(1, "ing", "end") + lyric(2, "ning", "end"))}${note("B4", 2, lyric(1, "light") + lyric(2, "falls"))}`,
      `${chord("D", "major", "F")}${note("A4", 4, lyric(1, "comes") + lyric(2, "on"))}${chord("E", "minor")}${note("G4", 2, lyric(1, "round,") + lyric(2, "down,"))}`,
      `${chord("C")}${note("rest", 2)}${note("E4", 2, lyric(1, "Birds") + lyric(2, "Stars"))}${note("G4", 2, lyric(1, "sing") + lyric(2, "shine"))}`,
      `${note("A4", 6, lyric(1, "out.") + lyric(2, "out."))}`,
      `${chord("G")}${note("B4", 2, lyric(1, "Ring"))}${note("B4", 2, lyric(1, "the"))}${note("D5", 2, lyric(1, "bells"))}`,
      `${chord("D")}${note("A4", 2, lyric(1, "a", "begin"))}${chord("G")}${note("G4", 4, lyric(1, "gain,", "end"))}`,
      `${chord("C")}${note("E4", 2, lyric(1, "Ring"))}${note("E4", 2, lyric(1, "them"))}${note("G4", 2, lyric(1, "loud"))}`,
      `${chord("D")}${note("A4", 2, lyric(1, "and"))}${chord("G")}${note("G4", 4, lyric(1, "long!"))}${again}`,
    ],
  ],
]);

/** The same, its chorus alone repeated: no sign says to sing the second verse. */
export const CHORUS_REPEATED = VERSES_AND_CHORUS.replace(/<measure number="5"[^>]*>/, (bar) => bar + barline("left", '<repeat direction="forward"/>'));

/** A second voice on the first one's staff, in its first bar only, and a chord symbol over a held note. */
export const TWO_VOICES = score([
  [
    "Voice",
    [
      `${start("G", 2)}${note("G4", 6, lyric(1, "Hey"))}<backup><duration>6</duration></backup><forward><duration>2</duration></forward><harmony><root><root-step>C</root-step></root><kind>major</kind><bass><bass-step>B</bass-step><bass-alter>-1</bass-alter></bass></harmony><note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>2</voice></note>`,
      `${note("A4", 4)}${note("rest", 2)}`,
    ],
  ],
]);

/** A note tied over a bar line, a grace note, two voices on a note, and a fermata. */
export const TIED = score([
  ["Soprano", [`${start("G", 2)}${note("G4", 4)}${note("A4", 2, '<tie type="start"/>')}`, `${note("A4", 4, '<tie type="stop"/>')}<note><grace/><pitch><step>B</step><octave>4</octave></pitch><voice>1</voice></note>${note("G4", 2)}`]],
  ["Alto", [`${start("G", 2)}${note("G4", 2)}${note("E4", 4)}`, note("D4", 6, '<notations><fermata/></notations>')]],
]);

/** Words sung just before the bar line and held over it, whose chord is the next bar's; then two chords over a word held. */
export const HELD_OVER = score([
  [
    "Voice",
    [
      `${start("G", 2)}${chord("G")}${note("G4", 2, lyric(1, "Come"))}${note("A4", 2, lyric(1, "a", "begin"))}${note("B4", 2, lyric(1, "long", "end"))}`,
      `${chord("C")}${note("B4", 4)}${note("A4", 2, lyric(1, "the"))}`,
      `${chord("D")}${note("G4", 4, lyric(1, "way,"))}${chord("E", "minor")}${note("G4", 2)}`,
      `${note("rest", 2)}${note("E4", 2, lyric(1, "All"))}${note("G4", 2, lyric(1, "day"))}`,
      `${chord("C")}${note("G4", 2)}${chord("D")}${note("A4", 4, lyric(1, "long."))}`,
    ],
  ],
]);

/** A score of bars that hold only their signs. */
export function signs(...bars: string[]): string {
  const written: Record<string, string> = {
    "|:": barline("left", '<repeat direction="forward"/>'),
    ":|": again,
    "1.": barline("left", '<ending number="1" type="start"/>') + barline("right", '<ending number="1" type="stop"/><repeat direction="backward"/>'),
    "1, 3.": barline("left", '<ending number="1, 3" type="start"/>') + barline("right", '<ending number="1, 3" type="stop"/><repeat direction="backward"/>'),
    "2, 4.": barline("left", '<ending number="2, 4" type="start"/>') + barline("right", '<ending number="2, 4" type="discontinue"/>'),
    "2, 3.": barline("left", '<ending number="2, 3" type="start"/>') + barline("right", '<ending number="2, 3" type="discontinue"/>'),
    "4.": barline("left", '<ending number="4" type="start"/>') + barline("right", '<ending number="4" type="discontinue"/>'),
    "1-2.": barline("left", '<ending number="1-2" type="start"/>') + barline("right", '<ending number="1-2" type="stop"/><repeat direction="backward"/>'),
    "2.": barline("left", '<ending number="2" type="start"/>') + barline("right", '<ending number="2" type="discontinue"/>'),
    "3.": barline("left", '<ending number="3" type="start"/>') + barline("right", '<ending number="3" type="discontinue"/>'),
    segno: '<direction><sound segno="1"/></direction>',
    coda: '<direction><sound coda="1"/></direction>',
    "to coda": '<direction><sound tocoda="1"/></direction>',
    "D.S.": '<direction><sound dalsegno="1"/></direction>',
    "D.C.": '<direction><sound dacapo="yes"/></direction>',
    fine: '<direction><sound fine="yes"/></direction>',
  };
  return score([["Melody", bars.map((bar) => bar.split(" + ").map((sign) => written[sign] ?? "").join("") + note("C5", 4))]]);
}
