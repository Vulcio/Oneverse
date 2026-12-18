import { describe, expect, it } from "vite-plus/test";
import { chordProFromPdfText, type PdfTextItem } from "../pdf-chart/index.js";
import { songFromText } from "../song-document/text.js";
import { readOcrPage, type OcrBox, type OcrLine, type OcrWord } from "../pdf-chart/ocr.js";
import { readPdfChart } from "../pdf-chart/read.js";
import { drawnLines, shownText, type PdfRule } from "../pdf-chart/unseen.js";
import { isSheetMusic, sheetChord } from "../pdf-chart/sheet-music.js";
import { playBars, type FormBar } from "../pdf-chart/sheet-form.js";

// Helvetica widths for the characters these tests use (thousandths of an em).
const W: Record<string, number> = { " ": 278, A: 667, a: 556, m: 833, z: 500, i: 222, n: 556, g: 556, r: 333, c: 500, e: 556, h: 556, o: 556, w: 722, s: 500, t: 278, u: 556, d: 556, G: 778, D: 722, C: 722, V: 667, "1": 556, Ô: 778, l: 222, v: 500, y: 500 };
const SIZE = 12;
const width = (text: string) => ([...text].reduce((sum, char) => sum + (W[char] ?? 556), 0) * SIZE) / 1000;

/** A piece of text at `x` on line `row` (rows 16 pt apart), as a PDF reader gives it. */
const item = (text: string, x: number, row: number, page = 1): PdfTextItem => ({ page, text, x, y: 100 + row * 16, width: width(text), height: SIZE });
/** Where character `index` of `text` starts, for text set at `x`. */
const at = (text: string, index: number, x = 50) => x + width(text.slice(0, index));

describe("a chart from a PDF's text (issue #124)", () => {
  it("places each chord on the character printed under it (the issue's example)", () => {
    const lyric = "Amazing grace how sweet";
    const items = [item("G", at(lyric, 3), 0), item("D", at(lyric, lyric.indexOf("how")), 0), item(lyric, 50, 1)];
    expect(chordProFromPdfText(items)).toBe("Ama[G]zing grace [D]how sweet");
  });

  it("by position, not by counting spaces: a proportional font's spaces don't line up", () => {
    // In the chord line, the chords are one piece with spaces between: its spaces are narrower than the lyrics' letters.
    const lyric = "the sound that saved a wretch";
    const g = at(lyric, 5);
    const c = at(lyric, lyric.indexOf("saved"));
    const chordLine = "G" + " ".repeat(Math.round((c - g - width("G")) / width(" "))) + "C";
    const items = [{ ...item(chordLine, g, 0), width: c + width("C") - g }, item(lyric, 50, 1)];
    expect(chordProFromPdfText(items)).toBe("the s[G]ound that [C]saved a wretch");
  });

  it("a chord a little left of its letter still lands on it", () => {
    const lyric = "Amazing";
    expect(chordProFromPdfText([item("G", at(lyric, 3) - 1.5, 0), item(lyric, 50, 1)])).toBe("Ama[G]zing");
  });

  it("chords past the end of the words go after them", () => {
    const lyric = "grace";
    expect(chordProFromPdfText([item("D", 50 + width(lyric) + 20, 0), item(lyric, 50, 1)])).toBe("grace [D]");
  });

  it("a line in several pieces is one line, a gap between them a space", () => {
    const items = [item("G", at("Amazing grace", 8), 0), item("Amazing", 50, 1), item("grace", 50 + width("Amazing "), 1)];
    expect(chordProFromPdfText(items)).toBe("Amazing [G]grace");
  });

  it("section labels, gaps between parts and chord lines on their own", () => {
    const items = [
      item("Verse 1", 50, 0),
      item("G", 50, 1),
      item("Amazing grace", 50, 2),
      // A gap of two lines: a new part.
      item("C", 50, 5),
      item("G", 80, 5),
      item("Chorus", 50, 8),
      item("D", at("Ôh sweet", 3), 9),
      item("Ôh sweet", 50, 10),
    ];
    expect(chordProFromPdfText(items)).toBe(["Verse 1", "[G]Amazing grace", "", "[C] [G]", "", "Chorus", "Ôh [D]sweet"].join("\n"));
  });

  it("a new page starts a new part; lines are read top to bottom, whatever order the PDF gives them in", () => {
    const items = [item("sweet", 50, 0, 2), item("Amazing", 50, 1, 1), item("G", 50, 0, 1)];
    expect(chordProFromPdfText(items)).toBe("[G]Amazing\n\nsweet");
  });

  it("a fixed-width font (Courier): each character the same width, whatever Helvetica would give it", () => {
    // Courier: every character 0.6 em. pdf.js gives it word by word.
    const mono = (text: string, x: number, row: number): PdfTextItem => ({ page: 1, text, x, y: 100 + row * 16, width: text.length * 7.2, height: SIZE });
    const items = [mono("G", 60 + 3 * 7.2, 0), mono("D", 60 + 8 * 7.2, 0), mono("Amazing", 60, 1), mono("grace", 60 + 8 * 7.2, 1)];
    expect(chordProFromPdfText(items)).toBe("Ama[G]zing [D]grace");
  });

  it("a scanned page has no text: nothing", () => {
    expect(chordProFromPdfText([])).toBe("");
  });
});

describe("a whole PDF chart: header, footer, columns and details (issue #124)", () => {
  // A line of text at `x`, `y` in a 600 × 800 page, each piece one item.
  const piece = (text: string, x: number, y: number, page = 1, size = SIZE): PdfTextItem => ({ page, text, x, y, width: (width(text) * size) / SIZE, height: size });
  const pages = [1, 2].map((page) => ({ page, width: 600, height: 800 }));
  const verse = (x: number, y: number, page = 1) => [
    piece("Verse 1", x, y, page),
    piece("G", at("Amazing", 3, x), y + 16, page),
    piece("Amazing grace", x, y + 32, page),
    piece("C", x, y + 48, page),
    piece("That saved", x, y + 64, page),
  ];

  it("takes the title, the names and the details from the top, and leaves out the footer", () => {
    const items = [
      piece("Amazing Grace", 50, 60, 1, 20),
      piece("Chris Tomlin | John Newton", 50, 80),
      piece("Key - G | Tempo - 64 | Time - 3/4", 50, 96),
      ...verse(50, 140),
      piece("CCLI Song # 4768151 | © 2006 sixsteps Music | For use solely with the SongSelect Terms of Use.", 50, 780),
    ];
    const { chart, details, dropped } = readPdfChart(items, pages);
    expect(chart).toBe(["Verse 1", "Ama[G]zing grace", "[C]That saved"].join("\n"));
    expect(details).toMatchObject({ title: "Amazing Grace", artists: ["Chris Tomlin", "John Newton"], key: "G", tempo: 64, timeSignature: "3/4", ccli: "4768151", copyright: "© 2006 sixsteps Music" });
    expect(dropped).toHaveLength(1);
  });

  it("leaves out what repeats at the top or bottom of every page, numbers aside", () => {
    const items = [...verse(50, 140), piece("worshipcharts - Page 1 of 2", 50, 20), ...verse(50, 140, 2), piece("worshipcharts - Page 2 of 2", 50, 20, 2)];
    const { chart, dropped } = readPdfChart(items, pages);
    expect(chart).not.toContain("worshipcharts");
    expect(dropped).toEqual(["worshipcharts - Page 1 of 2", "worshipcharts - Page 2 of 2"]);
  });

  it("takes the first page's title, repeated at the top of every page, as the title", () => {
    const items = [piece("Amazing Grace", 50, 30, 1, 20), piece("Key: G", 50, 50), ...verse(50, 140), piece("Amazing Grace", 50, 30, 2, 20), ...verse(50, 140, 2)];
    const { chart, details, dropped } = readPdfChart(items, pages);
    expect(details).toMatchObject({ title: "Amazing Grace", key: "G" });
    expect(dropped).toEqual(["Amazing Grace"]);
    expect(chart).not.toContain("Amazing Grace\n");
  });

  it("keeps a line in the page's band that is the song", () => {
    const { chart } = readPdfChart([...verse(50, 30)], pages);
    expect(chart.split("\n")[0]).toBe("Verse 1");
  });

  it("bars of chords alone keep the beats they're written with (issue #460)", () => {
    const items = [piece("Intro", 50, 150), piece("|Ab / Eb / | Db / / / |", 50, 166)];
    const { chart } = readPdfChart(items, pages);
    expect(chart).toBe("Intro\n|Ab / Eb / | Db / / / |");
    const [intro] = songFromText(chart, "CHORDPRO").sections;
    expect(intro!.rhythm!.bars.map((bar) => bar.chords.map((chord) => chord.beat))).toEqual([[1, 3], [1]]);
  });

  it("reads two columns one after the other, a title across them first", () => {
    const right = verse(330, 140).map((item) => (item.text === "Verse 1" ? { ...item, text: "Chorus" } : item));
    const items = [piece("Amazing Grace", 200, 60, 1, 20), ...verse(50, 140), ...right];
    const { chart, details } = readPdfChart(items, pages);
    expect(details.title).toBe("Amazing Grace");
    expect(chart).toBe(["Verse 1", "Ama[G]zing grace", "[C]That saved", "", "Chorus", "Ama[G]zing grace", "[C]That saved"].join("\n"));
  });

  it("a French chart: bar lines, C1 for a couplet, the key in solfège, a bare time, a track number before the title", () => {
    const items = [
      piece("01 - Il est la vie", 200, 60, 1, 20),
      piece("D Luiten & J Poulet", 400, 90),
      piece("Mi - 4/4 - 120 bpm", 400, 106),
      piece("C1", 50, 150),
      piece("|C#m", 50, 166),
      piece("|E", at("Les vies sont ", 14, 50) - width("|"), 166),
      piece("Les vies sont", 50, 182),
      piece("Refrain", 50, 214),
      piece("A", 50, 230),
      piece("Jésus", 50, 246),
    ];
    const { chart, details } = readPdfChart(items, pages);
    expect(details).toMatchObject({ title: "Il est la vie", artists: ["D Luiten", "J Poulet"], key: "E", timeSignature: "4/4", tempo: 120 });
    // Each "|" a bar line (issue #460).
    expect(chart).toBe(["Verse 1", "[|][C#m]Les vies sont [|][E]", "", "Refrain", "[A]Jésus"].join("\n"));
  });

  it("a header split by bars without spaces, a decimal tempo, names going on to a second line", () => {
    const items = [
      piece("The Church", 50, 50, 1, 18),
      piece("Abbie Gamboa, David Funk, Elyssa Smith,", 50, 64, 1, 9),
      piece("Kristian Stanfill, Oscar Gamboa", 50, 74, 1, 9),
      piece("Ab| 65.5 bpm | 3/4", 50, 86, 1, 10),
      ...verse(50, 140),
    ];
    const { chart, details } = readPdfChart(items, pages);
    expect(details).toMatchObject({ title: "The Church", key: "Ab", tempo: 66, timeSignature: "3/4" });
    expect(details.artists).toEqual(["Abbie Gamboa", "David Funk", "Elyssa Smith", "Kristian Stanfill", "Oscar Gamboa"]);
    expect(chart.split("\n")[0]).toBe("Verse 1");
  });

  it("leaves out the whole of a copyright footer over several lines", () => {
    const items = [...verse(50, 140), piece("Copyright © 2022 S.D.G. Publishing (BMI) /", 100, 770, 1, 7), piece("Be Essential Songs / Simply Global / Bethel Music Publishing.", 100, 778, 1, 7), piece("All rights reserved.", 100, 786, 1, 7)];
    const { chart, dropped } = readPdfChart(items, pages);
    expect(dropped).toHaveLength(3);
    expect(chart).not.toContain("Essential");
  });

  it("two chords printed together are two chords", () => {
    const items = [piece("Ab/C", 50, 140), piece("EbsusEb", at("Not by merit, not by ", 21, 50), 140), piece("Not by merit, not by might", 50, 156)];
    expect(readPdfChart(items, pages).chart).toBe("[Ab/C]Not by merit, not by [Ebsus]might [Eb]");
  });

  it("names and details on the left over two columns are read before them", () => {
    const right = verse(330, 140).map((item) => (item.text === "Verse 1" ? { ...item, text: "Chorus" } : item));
    const items = [piece("Holy Forever", 50, 50, 1, 18), piece("Chris Tomlin, Jason Ingram, Phil Wickham, Brian Johnson, Jenn Johnson", 50, 64, 1, 9), piece("Db | 72 bpm | 4/4", 50, 76, 1, 10), ...verse(50, 140), ...right];
    const { chart, details } = readPdfChart(items, pages);
    expect(details).toMatchObject({ title: "Holy Forever", key: "Db", tempo: 72, timeSignature: "4/4" });
    expect(details.artists).toHaveLength(5);
    expect(chart.split("\n")[0]).toBe("Verse 1");
  });

  it("keeps a first line that isn't a title when nothing says it's a header", () => {
    const { chart, details } = readPdfChart([piece("Just a line", 50, 100), ...verse(50, 140)], pages);
    expect(details.title).toBeUndefined();
    expect(chart.split("\n")[0]).toBe("Just a line");
  });
});

describe("a scanned chart read by OCR (issue #124)", () => {
  // Words with a box per letter, 10 px a letter, on a line at `y`.
  const word = (text: string, x: number): OcrWord => ({
    text,
    x0: x,
    x1: x + text.length * 10,
    y0: 0,
    y1: 0,
    symbols: [...text].map((char, i) => ({ text: char, x0: x + i * 10, x1: x + i * 10 + 9, y0: 0, y1: 0 })),
  });
  const line = (y: number, height: number, ...words: OcrWord[]): OcrLine => ({
    x0: words[0]!.x0,
    x1: words[words.length - 1]!.x1,
    y0: y - height,
    y1: y,
    words: words.map((w) => ({ ...w, y0: y - height, y1: y })),
    baseline: { x0: 0, y0: y - 4, x1: 1000, y1: y - 4 },
  });

  it("in a fixed-width font, puts each chord on the letter under it", async () => {
    // Letters 10 px apart, evenly: Courier.
    const lines = [
      line(100, 18, word("G", 130), word("D", 210)),
      line(130, 24, word("Amazing", 100), word("grace", 180)),
      line(160, 24, word("that", 100), word("saved", 150), word("wretch", 210), word("like", 280)),
    ];
    const items = await readOcrPage(1, async () => lines);
    expect(readPdfChart(items).chart).toBe("Ama[G]zing gra[D]ce\nthat saved wretch like");
  });

  it("puts back a capital I OCR read as an l", async () => {
    const items = await readOcrPage(1, async () => [line(130, 24, word("l've", 100), word("been", 150))]);
    expect(readPdfChart(items).chart).toBe("I've been");
  });

  it("puts back the chords' signs OCR misreads", async () => {
    const lines = [line(100, 18, word("F♯m", 100), word("Brn", 160), word("DIF#", 230)), line(130, 24, word("Lord", 100), word("of", 160), word("all", 230))];
    const items = await readOcrPage(1, async () => lines);
    expect(readPdfChart(items).chart).toBe("[F#m]Lord [Bm]of [D/F#]all");
  });

  it("reads again, as chords only, a word of a line of chords that isn't one", async () => {
    const lines = [line(100, 18, word("C", 100), word("(03", 160), word("Em7", 230)), line(130, 24, word("That", 100), word("saved", 160), word("me", 230))];
    const asked: (OcrBox | undefined)[] = [];
    const items = await readOcrPage(1, async (strip) => {
      asked.push(strip);
      return strip ? [line(100, 18, word("G", strip.x0 + 5))] : lines;
    });
    expect(asked).toHaveLength(2);
    expect(readPdfChart(items).chart).toBe("[C]That [G]saved [Em7]me");
  });

  it("keeps the bar lines touching chords (issue #460)", async () => {
    const lines = [line(100, 18, word("|F♯m", 90), word("|Brn", 150)), line(130, 24, word("Lord", 100), word("of", 160), word("all", 230))];
    const items = await readOcrPage(1, async () => lines);
    expect(readPdfChart(items).chart).toBe("[|][F#m]Lord [|][Bm]of all");
  });

  it("leaves a line of words alone", async () => {
    const lines = [line(130, 24, word("A", 100), word("cold", 120), word("day", 170))];
    const items = await readOcrPage(1, async () => lines);
    expect(readPdfChart(items).chart).toBe("A cold day");
  });
});

describe("text a PDF holds but doesn't show (issue #124)", () => {
  const OPS = { save: 10, restore: 11, transform: 12, clip: 13, constructPath: 14, endPath: 15, setFillRGBColor: 16, showText: 17, setTextRenderingMode: 18, setGState: 19 };
  const glyphs = (text: string) => [[...text].map((unicode) => ({ unicode }))];
  const content = (str: string, x = 50, y = 700) => ({ str, transform: [12, 0, 0, 12, x, y] });

  it("a letter drawn in white is a space: words joined by white full stops", () => {
    const operators = {
      fnArray: [OPS.setFillRGBColor, OPS.showText, OPS.setFillRGBColor, OPS.showText, OPS.setFillRGBColor, OPS.showText],
      argsArray: [["#2c2e35"], glyphs("A"), ["#ffffff"], glyphs("."), ["#2c2e35"], glyphs("thousand.")],
    };
    expect(shownText([content("A.thousand.")], operators, OPS)).toEqual(["A thousand."]);
  });

  it("letters a font hides behind private codes are read from their glyphs' numbers; a music font's symbols aren't (issue #743)", () => {
    const OPS_FONT = { ...OPS, setFont: 20 };
    // Times New Roman's glyphs in Apple's order: 41 is "F", 68 "a", 39 "D", 82 "o"; a music font's 184 and 172 are symbols.
    const coded = (pairs: [string, number][]) => [pairs.map(([unicode, originalCharCode]) => ({ unicode, originalCharCode }))];
    const operators = {
      fnArray: [OPS_FONT.setFont, OPS_FONT.showText, OPS_FONT.showText, OPS_FONT.setFont, OPS_FONT.showText],
      argsArray: [["words", 1], coded([["\uF001", 41], ["\uF002", 68]]), coded([["\uF003", 39], ["\uF004", 82]]), ["music", 1], coded([["\uF001", 184], ["\uF002", 172]])],
    };
    expect(
      shownText(
        [
          { ...content("\uF001\uF002"), fontName: "words" },
          { ...content("\uF003\uF004"), fontName: "words" },
          { ...content("\uF001\uF002"), fontName: "music" },
        ],
        operators,
        OPS_FONT,
      ),
    ).toEqual(["Fa", "Do", "\uF001\uF002"]);
  });

  it("text outside the clipped area, or drawn invisibly, is left out", () => {
    const operators = {
      fnArray: [OPS.save, OPS.clip, OPS.constructPath, OPS.showText, OPS.restore, OPS.setTextRenderingMode, OPS.showText, OPS.setTextRenderingMode, OPS.showText],
      argsArray: [null, null, [OPS.endPath, [], [30, 100, 570, 750]], glyphs("Summary"), null, [3], glyphs("Hidden"), [0], glyphs("Verse")],
    };
    expect(shownText([content("Summary", 50, 800), content("Hidden"), content("Verse")], operators, OPS)).toEqual(["       ", "      ", "Verse"]);
  });

  it("the straight lines a page draws are found where the text is, not curves nor what a clip hides (issue #745)", () => {
    const DRAW = { ...OPS, stroke: 21, fill: 22, paintFormXObjectBegin: 23, paintFormXObjectEnd: 24 };
    // pdf.js's paths: the drawing, then moveTo 0 / lineTo 1 / curveTo 2 / closePath 4 and their points, then the extent.
    const path = (draw: number, data: number[]) => [draw, [data], [0, 0, 0, 0]];
    const operators = {
      fnArray: [DRAW.constructPath, DRAW.constructPath, DRAW.constructPath, DRAW.save, DRAW.transform, DRAW.constructPath, DRAW.restore, DRAW.save, DRAW.clip, DRAW.constructPath, DRAW.constructPath, DRAW.restore],
      argsArray: [
        // A staff's line across, a bar line down it, a slur.
        path(DRAW.stroke, [0, 50, 700, 1, 450, 700]),
        path(DRAW.stroke, [0, 200, 700, 1, 200, 722]),
        path(DRAW.stroke, [0, 100, 700, 2, 110, 710, 120, 710, 130, 700]),
        null,
        // A thin rectangle, moved: a bar line too.
        [1, 0, 0, 1, 100, 0],
        path(DRAW.fill, [0, 200, 700, 1, 201, 700, 1, 201, 722, 1, 200, 722, 4]),
        null,
        null,
        // A clip around the top of the page hides a line drawn below it.
        null,
        [DRAW.endPath, [[0, 0, 750, 1, 600, 750]], [0, 750, 600, 842]],
        path(DRAW.stroke, [0, 50, 600, 1, 450, 600]),
        null,
      ],
    };
    // The page's own transform: y down from the top of an 842-point page.
    expect(drawnLines(operators, DRAW, 1, [1, 0, 0, -1, 0, 842])).toEqual<PdfRule[]>([
      { page: 1, x0: 50, y0: 142, x1: 450, y1: 142 },
      { page: 1, x0: 200, y0: 120, x1: 200, y1: 142 },
      { page: 1, x0: 300, y0: 120, x1: 301, y1: 142 },
    ]);
  });
});

describe("sheet music (issue #743)", () => {
  const LYRIC = 12;
  const CHORD = 9;
  /** A piece of text on a page: words at the words' size, chords smaller, a music symbol as big as a staff. */
  const piece = (text: string, x: number, y: number, size = LYRIC, page = 1): PdfTextItem => ({ page, text, x, y, width: (text.length * size) / 2, height: size });
  /** A staff's symbols (a clef, notes) in a music font: private characters. */
  const staff = (y: number, page = 1) => [40, 70, 100, 130, 160, 190, 220, 250].map((x) => piece("\uF001", x, y, 46, page));
  /** Syllables set at their x, "-" between them, on a row. */
  const row = (y: number, ...parts: [string, number][]) => parts.map(([text, x]) => piece(text, x, y));

  const song: PdfTextItem[] = [
    piece("Merveilleux nom", 300, 45, 18),
    piece("J.P.Y. et S.C.", 34, 74, CHORD),
    piece("Jean-Philippe Yelle et Sébastien Corn", 280, 74, CHORD),
    // A staff with one row of words: a chord over a rest, one over a held note, one over its syllable.
    piece("Fa", 60, 94, CHORD),
    piece("Do", 170, 94, CHORD),
    piece("Sol", 210, 94, CHORD),
    ...staff(125),
    ...row(153, ["1.", 70], ["Cou", 90], ["-", 112], ["ron", 118], ["-", 140], ["né,", 146], ["ray", 210], ["-", 232], ["on", 238], ["-", 256], ["nant", 262], ["de", 300], ["ma", 320], ["-", 336], ["jes", 344], ["-", 366]),
    piece("____", 166, 150),
    // Two verses stacked: verse 1 goes on, verse 2 starts; the word cut above ends here.
    piece("Lam", 60, 190, CHORD),
    piece("Fa", 140, 190, CHORD),
    ...staff(220),
    ...row(249, ["-", 50], ["té,", 60], ["glo", 140], ["-", 160], ["ri", 166], ["-", 180], ["fié.", 186]),
    ...row(263, ["2.", 40], ["Cap", 60], ["-", 84], ["ti", 90], ["-", 102], ["vés", 108], ["par", 140], ["toi.", 170]),
    // The same words under both verses: the chorus.
    piece("Do", 60, 286, CHORD),
    piece("Sol", 160, 286, CHORD),
    piece("7", 177, 283, CHORD),
    ...staff(316),
    ...row(346, ["Jé", 60], ["-", 80], ["sus,", 86], ["ton", 160], ["nom.", 190]),
    ...row(360, ["Jé", 60], ["-", 80], ["sus,", 86], ["ton", 160], ["nom.", 190]),
    piece("2012 Sébastien Corn, Jean-Philippe Yelle/LTC", 160, 780, CHORD),
  ];

  it("is told apart from a chord chart: chords well above staves, words cut into syllables", () => {
    expect(isSheetMusic(song)).toBe(true);
    expect(isSheetMusic([item("G       D", 50, 0), item("Amazing grace how sweet", 50, 1), item("C       G", 50, 2), item("That saved a wretch", 50, 3)])).toBe(false);
  });

  it("joins the syllables, puts each chord on its syllable, gives each stacked verse its own and finds the chorus", () => {
    const { chart, details } = readPdfChart(song);
    expect(chart).toBe(
      [
        "Verse 1",
        "[F]Couron[C]né, [G]rayonnant de majes[Am]té,",
        "[F]Glorifié.",
        "",
        "Chorus",
        "[C]Jésus, [G7]ton nom.",
        "",
        "Verse 2",
        "[Am]Captivés [F]par toi.",
        "",
        "Chorus",
        "[C]Jésus, [G7]ton nom.",
      ].join("\n"),
    );
    expect(details).toMatchObject({ title: "Merveilleux nom", writers: ["Jean-Philippe Yelle", "Sébastien Corn"], copyright: "© 2012 Sébastien Corn, Jean-Philippe Yelle/LTC" });
  });

  it("puts in the bar lines drawn across its staves, where they come among the syllables and chords", () => {
    /** A staff's five lines, its bottom one at `bottom`, and bar lines down it. */
    const staffLines = (bottom: number, ...bars: number[]): PdfRule[] => [
      ...[0, 1, 2, 3, 4].map((line) => ({ page: 1, x0: 30, y0: bottom - line * 5, x1: 400, y1: bottom - line * 5 })),
      ...bars.map((x) => ({ page: 1, x0: x, y0: bottom - 20, x1: x, y1: bottom })),
      // A note's stem stops short of the staff's top; the staff's end isn't a bar line.
      { page: 1, x0: 120, y0: bottom - 18, x1: 120, y1: bottom },
      { page: 1, x0: 400, y0: bottom - 20, x1: 400, y1: bottom },
    ];
    const { chart } = readPdfChart(song, [], [...staffLines(125, 165, 205), ...staffLines(220, 135), ...staffLines(316, 150)]);
    expect(chart).toBe(
      [
        "Verse 1",
        "[|][F]Couron[|][C]né, [|][G]rayonnant de majes[|][Am]té,",
        "[|][F]Glorifié.",
        "",
        "Chorus",
        "[|][C]Jésus, [|][G7]ton nom.",
        "",
        "Verse 2",
        "[|][Am]Captivés [|][F]par toi.",
        "",
        "Chorus",
        "[|][C]Jésus, [|][G7]ton nom.",
      ].join("\n"),
    );
    // Read as the song's bars: the held chord's bar starts on its held syllable.
    const [verse] = songFromText(chart, "CHORDPRO").sections;
    expect(verse!.rhythm?.bars.map((bar) => bar.lyricAnchor && verse!.lines.find((line) => line.id === bar.lyricAnchor!.lineId)!.text.slice(bar.lyricAnchor.at, bar.lyricAnchor.at + 4))).toEqual(["Cour", "né, ", "rayo", "té,", "Glor"]);
  });

  it("plays its repeats as written (the last staff twice, then the song ends: verse 2 isn't sung, nothing comes back after something else, so no chorus), its time signature from the music font (issue #747)", () => {
    const staffLines = (bottom: number, ...bars: number[]): PdfRule[] => [
      ...[0, 1, 2, 3, 4].map((line) => ({ page: 1, x0: 30, y0: bottom - line * 5, x1: 400, y1: bottom - line * 5 })),
      ...[...bars, 400].map((x) => ({ page: 1, x0: x, y0: bottom - 20, x1: x, y1: bottom })),
    ];
    /** A thick bar line: a filled box, a little shorter than the staff. */
    const thick = (bottom: number, x: number): PdfRule => ({ page: 1, x0: x, y0: bottom - 19.6, x1: x + 3, y1: bottom - 0.4 });
    const rules = [
      ...staffLines(125, 165, 205),
      ...staffLines(220, 135),
      // The last staff is repeated: thick, thin and dots at its start; dots, thin and thick at its end.
      ...staffLines(316, 150),
      thick(316, 31),
      { page: 1, x0: 36, y0: 296, x1: 36, y1: 316 },
      { page: 1, x0: 395, y0: 296, x1: 395, y1: 316 },
      thick(316, 397),
    ];
    const music = [piece("\uF0014", 31, 125, 46), piece("4", 31, 115, 46), piece("\uF002", 38, 311, 46), piece("\uF002", 388, 311, 46)];
    const { chart, details } = readPdfChart([...song, ...music], [], rules);
    expect(chart).toBe(
      [
        "Verse 1",
        "[|][F]Couron[|][C]né, [|][G]rayonnant de majes[|][Am]té,",
        "[|][F]Glorifié. [|][C]Jésus,",
        "[|][G7]Ton nom. [|][C]Jésus, [|][G7]ton nom.",
      ].join("\n"),
    );
    expect(details.timeSignature).toBe("4/4");
  });

  it("reads its chords in English: solfège, raised extensions, a ♭ or ♯ in the music font", () => {
    expect(["Lam", "Fa#m7", "Sol7M", "Mib/Sol", "Solsus4", "Ré/Fa#", "Sim7", "Am", "1.", "D.S.", "Fin"].map(sheetChord)).toEqual(["Am", "F#m7", "Gmaj7", "Eb/G", "Gsus4", "D/F#", "Bm7", "Am", null, null, null]);
  });
});

describe("sheet music's order (issue #747)", () => {
  /** A bar as written: nothing special unless said. */
  const bar = (marks: Partial<FormBar> = {}): FormBar => ({ startRepeat: false, endRepeat: false, ending: null, passes: [], segno: false, jump: null, fine: false, verses: 1, ...marks });
  const order = (bars: FormBar[]) => playBars(bars).map(({ bar, pass }) => `${bar}${pass ? `'${pass}` : ""}`).join(" ");

  it("plays a repeat twice, or once per verse stacked in it", () => {
    expect(order([bar(), bar({ startRepeat: true }), bar({ endRepeat: true }), bar()])).toBe("0 1 2 1'1 2'1 3");
    expect(order([bar({ verses: 3 }), bar({ endRepeat: true, verses: 3 })])).toBe("0 1 0'1 1'1 0'2 1'2");
  });

  it("plays each pass's ending: the first, back, then the second", () => {
    expect(order([bar({ startRepeat: true }), bar({ ending: 1, passes: [1], endRepeat: true }), bar({ ending: 2, passes: [2] }), bar()])).toBe("0 1 0'1 2'1 3");
    // An ending for passes 1 and 2, the third's after it.
    expect(order([bar({ verses: 3 }), bar({ ending: 1, passes: [1, 2], endRepeat: true }), bar({ ending: 2, passes: [3] })])).toBe("0 1 0'1 1'1 0'2 2'2");
  });

  it("goes back to the segno or the start once, stopping at Fin when it says so", () => {
    expect(order([bar(), bar({ segno: true }), bar({ fine: true }), bar({ jump: { to: "segno", toFine: true } })])).toBe("0 1 2 3 1'1 2'1");
    expect(order([bar(), bar(), bar({ jump: { to: "start", toFine: false } })])).toBe("0 1 2 0'1 1'1 2'1");
    // Repeats already played aren't played again after it.
    expect(order([bar({ startRepeat: true }), bar({ endRepeat: true }), bar({ jump: { to: "start", toFine: false } })])).toBe("0 1 0'1 1'1 2 0'2 1'2 2'1");
  });

  it("with verses stacked and no repeat written, sings the song again for each, from the first staff they're stacked under", () => {
    expect(order([bar(), bar({ verses: 2 }), bar({ verses: 2 })])).toBe("0 1 2 1'1 2'1");
  });
});
