/**
 * A content pack (issue #1031): one document holding a songbook's songs,
 * each under a heading with its number - "Ps 5 A. Entends, Seigneur",
 * "882. Que la grâce de Dieu", "JEM0850 Christ est roi" - cut into one text
 * per song, to be matched by number like the files of a bulk upload.
 */

/** One song of a pack: its number as the heading wrote it ("5A", "882"), its title, and its words. */
export interface PackSong {
  number: string;
  title: string;
  text: string;
}

const HEADING = /^\s*(?:(ps(?:aumes?)?\.?)\s*|[a-z]{2,6}[\s\-_]?)?0*(\d{1,4})\s*(?:([a-z])\s*(?=[.)\-–:]))?\s*(?:[.)\-–:]\s*|\s+)(\S.{0,150})$/iu;

/**
 * Cuts a pack into songs. `blocks` are its paragraphs - a Word paragraph, or
 * lines between blank lines in a text file - with their own line breaks.
 * A heading is a numbered first line whose number comes after the last
 * heading's; a numbered line that carries on the song's verses (1, 2, 3…)
 * is a verse, not a song. "Ps" before a number always makes a heading.
 * What comes before the first heading (a title page) is left out.
 */
export function splitSongPack(blocks: readonly string[]): PackSong[] {
  const songs: PackSong[] = [];
  let current: { song: PackSong; body: string[] } | null = null;
  let lastNumber = -1;
  let lastSuffix = "";
  let lastVerse = 0;
  const finish = () => {
    if (!current) return;
    current.song.text = current.body.join("\n\n").trim();
    if (current.song.text) songs.push(current.song);
  };
  for (const raw of blocks) {
    const block = raw.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
    if (!block) continue;
    const [first, ...rest] = block.split("\n");
    const match = HEADING.exec(first!);
    if (match) {
      const prefixed = !!match[1];
      const number = Number(match[2]);
      const suffix = (match[3] ?? "").toUpperCase();
      const isVerse = !prefixed && current !== null && !suffix && (number === lastVerse + 1 || number === 1);
      const after = number > lastNumber || (number === lastNumber && suffix > lastSuffix);
      if (!isVerse && after) {
        finish();
        current = { song: { number: `${number}${suffix}`, title: match[4]!.trim(), text: "" }, body: rest.length ? [rest.join("\n")] : [] };
        lastNumber = number;
        lastSuffix = suffix;
        lastVerse = 0;
        continue;
      }
      if (isVerse) lastVerse = number;
    }
    current?.body.push(block);
  }
  finish();
  return songs;
}
