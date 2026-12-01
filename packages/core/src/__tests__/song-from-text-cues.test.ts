import { describe, expect, it } from "vite-plus/test";
import { songFromText } from "../index.js";

// What songFromText makes of comments standing between sections (cues): where they go, and what's left out.
describe("songFromText's cues", () => {
  it("takes a copyright before the first section as the song's, and leaves its address on a site out", () => {
    const song = songFromText("{comment: © 2020 Some Music}\n{comment: https://example.com/song}\n\n{start_of_verse}\n[G]Amazing grace\n{end_of_verse}", "CHORDPRO");
    expect(song.copyright).toBe("© 2020 Some Music");
    expect(song.sections).toHaveLength(1);
    expect(song.flow[0]!.note).toBeUndefined();
  });

  it("makes a comment between sections the next pass's note, and leaves out one saying the key changes", () => {
    const song = songFromText(
      "{key: G}\n{start_of_verse}\n[G]Amazing grace\n{end_of_verse}\n\n{comment: Softer}\n\n{start_of_chorus}\n[C]How sweet\n{end_of_chorus}\n\n{key: A}\n{comment: Key change}\n\n{start_of_verse}\n[A]Through many\n{end_of_verse}",
      "CHORDPRO",
    );
    expect(song.key).toBe("G");
    expect(song.flow.map((pass) => pass.note ?? null)).toEqual([null, "Softer", null]);
    expect(song.flow[2]!.keyChange).toEqual({ steps: 2, key: "A" });
    // Written in A, stored in G.
    expect(song.sections[2]!.lines[0]!.chords[0]!.raw).toBe("G");
  });

  it("keeps two cues in a row, and notes at the very end, as sections of notes", () => {
    const song = songFromText("{start_of_verse}\n[G]Amazing grace\n{end_of_verse}\n\n{comment: Band out}\n\n{start_of_bridge}\n{comment: Drums}\n{end_of_bridge}\n\n{comment: Last note}", "CHORDPRO");
    expect(song.sections.at(-1)!.lines.map((line) => [line.kind, line.text])).toEqual([["note", "Last note"]]);
    expect(song.flow).toHaveLength(song.sections.length);
  });

  it("sings a section named alone again, and a repeat called before anything of its kind is kept as a note", () => {
    const song = songFromText("Repeat chorus\n\nVerse 1\nAmazing grace\n\nChorus\nHow sweet the sound\n\n[Chorus]", "RAW_TEXT");
    const chorus = song.sections.find((section) => section.type === "chorus")!;
    expect(song.flow.at(-1)!.sectionId).toBe(chorus.id);
    expect(song.flow[0]!.note).toBe("Repeat chorus");
  });
});
