import { describe, expect, it } from "vite-plus/test";
import { splitSongPack } from "../index.js";

describe("content pack: one document cut into songs by number (issue #1031)", () => {
  it("cuts at numbered headings, keeps verses numbered 1, 2, 3 with their song", () => {
    const songs = splitSongPack([
      "Chants du recueil “Arc-en-ciel”",
      "Psaumes",
      "Ps 1. Heureux",
      "1. Heureux celui dont la plus grande joie\nEst nuit et jour de méditer ta loi.",
      "2. Il est pareil à l’arbre au bord de l’eau.\nDieu est pour lui fraîcheur et renouveau.",
      "3. Comme la paille emportée par le vent,\nAinsi l’injuste au jour du jugement",
      "Ps 3. Seigneur, que d’ennemis",
      "1. Seigneur, que d’ennemis\nMe raillent de leurs cris",
      "Ps 5 A. Entends, Seigneur, ma plainte",
      "1. Entends, Seigneur, ma plainte,\nÉcoute ma parole.",
      "151. Je louerai l’Eternel",
      "1. Je louerai l’Eternel\nDe tout mon coeur",
      "R. Sa bonté dure à toujours.",
    ]);
    expect(songs.map((song) => [song.number, song.title])).toEqual([
      ["1", "Heureux"],
      ["3", "Seigneur, que d’ennemis"],
      ["5A", "Entends, Seigneur, ma plainte"],
      ["151", "Je louerai l’Eternel"],
    ]);
    expect(songs[0]!.text.split("\n\n")).toHaveLength(3);
    expect(songs[3]!.text).toContain("R. Sa bonté dure à toujours.");
  });

  it("reads songbook-style headings and a heading with the words in the same block", () => {
    const songs = splitSongPack(["JEM0850 Christ est roi\nChrist est roi, il règne", "JEM0851 - Tu es là\nTu es là"]);
    expect(songs.map((song) => [song.number, song.title, song.text])).toEqual([
      ["850", "Christ est roi", "Christ est roi, il règne"],
      ["851", "Tu es là", "Tu es là"],
    ]);
  });

  it("a number lower than the last heading's is part of the song", () => {
    const songs = splitSongPack(["882. Que la grâce de Dieu", "Que la grâce de Dieu", "12 fois", "883. Sur le chemin"]);
    expect(songs.map((song) => song.number)).toEqual(["882"]);
  });
});
