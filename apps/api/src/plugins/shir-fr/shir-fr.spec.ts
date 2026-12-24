import { songFromText } from "@oneverse/core";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import { readCatalogue, searchShir, shirSongUrl } from "./shir-catalogue.js";
import { modulationSteps, readShirSong } from "./shir-song.js";

// Made-up songs, in the shape of shir.fr's own (http://shir.fr/wiki/Contribuer).
const SHEET = `{t:Chante la rivière (Le chant du matin)}
{st:Jeanne Essai – Paul Exemple – Arr. Luc Test}
{c:River Song © 1999 Example Music. Trad. © 2003 Essai}
{c:shir.fr 26/04/20 – JEM9991 ≈ASA999(Bbm)}
{key:G}
{tempo:86}
[G][D/F#][×2]
[G]Chante la rivière[D], elle des[Em]cend. (× 2)
[C] Chante la mon[G°7]tagne.[C][D][×2]

{soc}
[G]Voici le ma[D]tin,
[C]Voici la lu[G]mière.
(× 2)
{c:Si couplet}
[C][D]
{c:Sinon}
[G]
{eoc}

{c:Pont}
[Em]Marche encore.

{c:Modulation +1 ton}
{soc}
[A]Voici le ma[E]tin,
[D]Voici la lu[A]mière.
{eoc}


#tags: matin, eau
#bible: Ps 1,3
#https://www.youtube.com/watch?v=xxxxxxxxxxx vidéo
`;

describe("a shir.fr song sheet", () => {
  const song = readShirSong("Chante la rivière — Jeanne Essai", SHEET)!;

  it("gives its details, shir.fr's name kept with its copyright", () => {
    expect(song).toMatchObject({
      title: "Chante la rivière (Le chant du matin)",
      writers: ["Jeanne Essai", "Paul Exemple"],
      copyright: "1999 Example Music. Trad. © 2003 Essai (River Song) · shir.fr",
      references: "JEM9991 ASA999(Bbm)",
      key: "G",
      tempo: 86,
    });
  });

  it("is imported whole: every block its kind, no header or themes left in it", () => {
    const chart = songFromText(song.chart, "CHORDPRO", { mergeRepeats: true });
    expect(chart.key).toBe("G");
    expect(chart.sections.map((section) => section.type)).toEqual(["intro", "verse", "chorus", "bridge"]);
    const text = chart.sections.flatMap((section) => section.lines.map((line) => line.text)).join("\n");
    expect(text).not.toMatch(/shir\.fr|tags|bible|youtube|\{/);
    expect(chart.sections[0]!.lines[0]!.chords.map((chord) => chord.raw)).toEqual(["G", "D/F#", "G", "D/F#"]);
    expect(chart.sections[1]!.lines.map((line) => line.text)).toEqual(["Chante la rivière, elle descend. (× 2)", " Chante la montagne. (× 2)"]);
    expect(chart.sections[1]!.lines[1]!.chords.map((chord) => chord.raw)).toContain("Gdim7");
  });

  it("a modulation changes the key of what follows, the chorus sung again rather than kept twice", () => {
    const chart = songFromText(song.chart, "CHORDPRO", { mergeRepeats: true });
    expect(chart.flow.at(-1)!.keyChange).toEqual({ steps: 2, key: "A" });
    expect(chart.flow.at(-1)!.sectionId).toBe(chart.sections[2]!.id);
  });

  it("a song in the public domain, of unknown author, without a copyright line", () => {
    const plain = readShirSong("Vieux chant", "{t:Vieux chant}\n{st:Inconnu}\n{c:shir.fr 25/12/15 – JEM1}\n{key:Dm}\n[Dm]Un vieux chant.")!;
    expect(plain).toMatchObject({ writers: [], copyright: "shir.fr", references: "JEM1", key: "Dm", tempo: null });
    expect(plain.chart).toContain("{start_of_verse}\n[Dm]Un vieux chant.\n{end_of_verse}");
  });

  it("isn't one without a title or a song", () => {
    expect(readShirSong("x", "bonjour")).toBeNull();
    expect(readShirSong("x", "{t:Titre}\n{key:G}\n")).toBeNull();
  });
});

it("reads how far a modulation goes, as the site writes it", () => {
  const said = ["Modulation +1 ton", "Modulation +½ ton", "Modulatin +½ ton", "Modulation 1 ton ½", "Modulation -1 ton ½", "Modulation -2 tons", "Modulation +2 tons – Final"];
  expect(said.map(modulationSteps)).toEqual([2, 1, 1, 3, -3, -4, 4]);
  expect(["Modulation", "Modulation (refrain uniquement) +1 ton ½", "Pont"].map(modulationSteps)).toEqual([null, null, null]);
});

describe("shir.fr's songs", () => {
  const sheet = (title: string, writer: string, words = "[G]La la.") => strToU8(`{t:${title}}\n{st:${writer}}\n{c:© 2020 ${writer}}\n{c:shir.fr 01/01/20 – JEM1}\n{key:G}\n${words}`);
  const catalogue = readCatalogue(
    zipSync({
      "À l’aube — Anne.chordpro": sheet("À l’aube", "Anne"),
      "À l’aube — Bruno.chordpro": sheet("À l’aube", "Bruno"),
      "À l’aube nouvelle.chordpro": sheet("À l’aube nouvelle", "Chloé"),
      "Rivière.chordpro": sheet("Rivière (À l’aube encore)", "Denis", "[G]Le vent se lève sur la [D]plaine."),
      "notes.txt": strToU8("À l’aube"),
      "vide.chordpro": strToU8(""),
    }),
    null,
  );
  const find = (title: string, artist?: string) => searchShir(catalogue, title, artist, 15).map((song) => song.id);

  it("are found by title whatever the accents and apostrophes, the closest first, the writer named first", () => {
    expect(find("a l'aube")).toEqual(["À l’aube — Anne", "À l’aube — Bruno", "À l’aube nouvelle", "Rivière"]);
    expect(find("A l'aube", "Bruno")[0]).toBe("À l’aube — Bruno");
  });

  it("are found by a line of theirs, not by a word or two", () => {
    expect(find("vent se leve sur la plaine")).toEqual(["Rivière"]);
    expect(find("vent plaine")).toEqual([]);
    expect(find("?!")).toEqual([]);
  });

  it("have a page of their own", () => {
    expect(shirSongUrl(catalogue.byId.get("À l’aube — Anne")!)).toBe("http://shir.fr/wiki/%C3%80_l%E2%80%99aube_%E2%80%94_Anne");
  });
});
