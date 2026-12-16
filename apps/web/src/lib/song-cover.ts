/**
 * A song's cover when it has no image of its own (issue #81): a colour from
 * its title, with the title and artist written on it (initials where it's
 * small), the same for the same song everywhere - the library's cards, and
 * the lock screen while it plays (issue #173).
 */

/** The same colour for the same song, every time: a hue from its title. */
export function hueOf(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)!) | 0;
  return Math.abs(hash) % 360;
}

/** Up to two letters for a title: "Amazing Grace" is "AG", "Hosanna" is "H". */
export function initialsOf(title: string): string {
  const words = title
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0]!.toUpperCase())
    .join("");
}

/** The cover's two colours, from top left to bottom right. */
export function coverColors(title: string): [string, string] {
  const hue = hueOf(title);
  return [`hsl(${hue} 55% 48%)`, `hsl(${(hue + 40) % 360} 60% 28%)`];
}

/**
 * The title set on the cover (issue #173): as big as it fits in its box, on
 * up to COVER_MAX_LINES lines, broken between words (a word too long for the
 * smallest size is cut). Sizes and widths are fractions of the cover's side,
 * so a card's cover (CSS, measured roughly) and the lock screen's (a canvas,
 * measured exactly) are laid out alike.
 */
export interface CoverTitle {
  lines: string[];
  /** The font size, as a fraction of the cover's side. */
  size: number;
}

/**
 * The title's box: inside the cover's margin, its lines sitting just above
 * the artist's line (COVER_TITLE_BOTTOM from the foot), leaving the top
 * corners to a card's buttons and its lock.
 */
export const COVER_MARGIN = 0.08;
export const COVER_TITLE_BOTTOM = 0.2;
const TITLE_WIDTH = 1 - 2 * COVER_MARGIN;
const TITLE_HEIGHT = 0.6;
export const COVER_LINE_HEIGHT = 1.05;
const COVER_MAX_LINES = 5;
const LARGEST = 0.22;
const SMALLEST = 0.07;

/** A bold sans-serif's width for `text` at font size 1, near enough when it can't be measured. */
export function roughWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    if (" .,;:'’!|iIl1-".includes(char)) width += 0.3;
    else if ("fjrt()".includes(char)) width += 0.4;
    else if ("mwMW".includes(char)) width += 0.88;
    else if (char !== char.toLowerCase()) width += 0.7;
    else width += 0.58;
  }
  // A little wider than most: a title cut at the cover's edge looks worse than one a little small.
  return width * 1.12;
}

function wrap(words: string[], size: number, measure: (text: string) => number): string[] | null {
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && measure(`${last} ${word}`) * size <= TITLE_WIDTH) lines[lines.length - 1] = `${last} ${word}`;
    else if (measure(word) * size <= TITLE_WIDTH) lines.push(word);
    else return null;
  }
  return lines;
}

/** A word too long for the box even at the smallest size, cut where it overflows. */
function cut(word: string, size: number, measure: (text: string) => number): string[] {
  const parts: string[] = [];
  let part = "";
  for (const char of word) {
    if (part && measure(`${part}${char}-`) * size > TITLE_WIDTH) {
      parts.push(`${part}-`);
      part = "";
    }
    part += char;
  }
  return [...parts, part];
}

export function fitCoverTitle(title: string, measure: (text: string) => number = roughWidth): CoverTitle {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { lines: [], size: LARGEST };
  for (let size = LARGEST; size >= SMALLEST; size -= 0.005) {
    const lines = wrap(words, size, measure);
    if (lines && lines.length <= COVER_MAX_LINES && lines.length * size * COVER_LINE_HEIGHT <= TITLE_HEIGHT) return { lines, size };
  }
  const lines = wrap(words.flatMap((word) => cut(word, SMALLEST, measure)), SMALLEST, measure) ?? words;
  return { lines: lines.slice(0, COVER_MAX_LINES), size: SMALLEST };
}

/** The artist's line at the cover's foot: its size, as a fraction of the cover's side. */
export const COVER_ARTIST_SIZE = 0.065;

// Lucide's music-2, as the library's cover has it in its corner.
const NOTE = ["M12 18V2l7 4", "M4 18a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"];
const COVER_SIZE = 512;
const FONT = `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

/** The cover drawn as a PNG (512 px), for what can only show an image; null where a canvas can't be drawn. */
async function drawnCover(title: string, artist?: string | null): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = COVER_SIZE;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const [from, to] = coverColors(title);
  const gradient = g.createLinearGradient(0, 0, COVER_SIZE, COVER_SIZE);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  g.fillStyle = gradient;
  g.fillRect(0, 0, COVER_SIZE, COVER_SIZE);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.lineCap = g.lineJoin = "round";
  g.textAlign = "left";
  g.textBaseline = "top";
  const margin = COVER_MARGIN * COVER_SIZE;
  // Measured at 100 px, as a fraction of a 1 px font.
  g.font = `700 100px ${FONT}`;
  const fitted = fitCoverTitle(title, (text) => g.measureText(text).width / 100);
  const px = fitted.size * COVER_SIZE;
  g.font = `700 ${px}px ${FONT}`;
  g.shadowColor = "rgba(0,0,0,0.25)";
  g.shadowBlur = 8;
  // From the foot up, above the artist's line.
  g.textBaseline = "bottom";
  const bottom = COVER_SIZE * (1 - COVER_TITLE_BOTTOM);
  fitted.lines.forEach((line, index) => g.fillText(line, margin, bottom - (fitted.lines.length - 1 - index) * px * COVER_LINE_HEIGHT));
  const artistPx = COVER_ARTIST_SIZE * COVER_SIZE;
  if (artist) {
    g.font = `500 ${artistPx}px ${FONT}`;
    g.globalAlpha = 0.85;
    g.fillText(ellipsis(artist, COVER_SIZE - 2 * margin - 64, (text) => g.measureText(text).width), margin, COVER_SIZE - margin);
    g.globalAlpha = 1;
  }
  g.shadowBlur = 0;
  // The note in the corner.
  const scale = 2.2;
  const at = COVER_SIZE - margin - 22 * scale;
  g.save();
  g.globalAlpha = 0.6;
  g.translate(at, at);
  g.scale(scale, scale);
  g.lineWidth = 2;
  for (const path of NOTE) g.stroke(new Path2D(path));
  g.restore();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** `text` cut to `width` with an ellipsis. */
function ellipsis(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && measure(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

function loads(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = src;
  });
}

let drawnUrl: string | null = null;

/**
 * The artwork for the lock screen and the Now Playing of a song (issue #173,
 * `MediaMetadata.artwork`): its image at a few widths, when it loads (its
 * address is signed for a day or two, and a copy kept offline can be older);
 * else its drawn cover, with its title and artist.
 */
export async function mediaArtwork(song: { title: string; artist?: string | null; imageUrl?: string | null }): Promise<MediaImage[]> {
  if (song.imageUrl && (await loads(`${song.imageUrl}&w=512`))) {
    return [96, 256, 512].map((width) => ({ src: `${song.imageUrl}&w=${width}`, sizes: `${width}x${width}` }));
  }
  const blob = await drawnCover(song.title, song.artist);
  if (!blob) return [];
  // One at a time: the last song's goes as the next one's is made.
  if (drawnUrl) URL.revokeObjectURL(drawnUrl);
  drawnUrl = URL.createObjectURL(blob);
  return [{ src: drawnUrl, sizes: `${COVER_SIZE}x${COVER_SIZE}`, type: "image/png" }];
}
