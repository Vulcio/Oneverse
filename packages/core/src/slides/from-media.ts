import type { MediaItem } from "../api-client/types/media.js";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import type { DeckDocument, DeckElement } from "./index.js";
import { cropToShape, placePhoto } from "./media-use.js";
import { deckFillHolder } from "./templates.js";

type Holder = Extract<DeckElement, { kind: "shape" }>;

/** The most of a slide something new takes, across and down: all of it shown, room left around. */
const SHARE = { picture: 0.5, video: 0.6, down: 0.6 };

/**
 * Something of Media (issue #910) put on a slide, shown as it usually is: its
 * crop, its point of interest, where it starts and stops, all changed there
 * afterwards without changing Media. In the middle; over the whole slide
 * (`fill`: a video then plays silently, over and over); or in a template's
 * place for a picture or a video. `file`: the presentation's own, null for a
 * YouTube video. Null when it can't go there.
 */
export function deckElementFromMedia(item: Pick<MediaItem, "kind" | "youtube" | "width" | "height" | "use">, file: string | null, size: DeckDocument["size"], where: "middle" | "fill" | Holder): DeckElement | null {
  const use = item.use ?? {};
  const holder = typeof where === "object" ? where : null;
  const fill = where === "fill";
  const natural = item.width && item.height ? { width: item.width, height: item.height } : null;
  const whole = { x: 0, y: 0, w: size.width, h: size.height };
  const id = holder?.id ?? generateId(ID_PREFIXES.slideElement);

  if (item.kind === "picture") {
    if (!file || (holder && holder.holds !== "picture")) return null;
    if (holder || fill) {
      const box = holder ?? whole;
      const crop = natural ? cropToShape(natural, box.w / box.h, use) : use.crop;
      const element: DeckElement = holder ? deckFillHolder(holder, { id: file, kind: "picture" }) : { id, kind: "picture", file, fit: "cover", ...whole };
      return crop ? ({ ...element, crop } as DeckElement) : element;
    }
    const { x, y, w, h, crop } = placePhoto(natural ?? { width: 4, height: 3 }, use, "contain", middle(size, size.width * SHARE.picture));
    return { id, kind: "picture", file, fit: "cover", x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), ...(crop && { crop }) };
  }

  if (item.kind === "sound") {
    if (!file || holder || fill) return null;
    // A speaker in the slide's corner: heard, never drawn on a screen.
    const side = Math.round(Math.min(size.width, size.height) / 8);
    return { id, kind: "sound", file, loop: false, x: size.width - side - Math.round(side / 2), y: size.height - side - Math.round(side / 2), w: side, h: side, ...part(use) };
  }

  if (holder && holder.holds !== "video") return null;
  if (item.kind === "youtube" ? !item.youtube : !file) return null;
  // YouTube's player starts and stops on a second.
  const played = item.kind === "youtube" ? part({ start: Math.floor(use.start ?? 0), end: Math.ceil(use.end ?? 0) }) : part(use);
  if (holder) return { ...deckFillHolder(holder, item.kind === "youtube" ? { youtube: item.youtube! } : { id: file!, kind: "video" }), ...played } as DeckElement;
  const { x, y, w, h } = fill ? whole : placePhoto(natural ?? { width: 16, height: 9 }, {}, "contain", middle(size, size.width * SHARE.video));
  const box = { id, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), loop: fill, muted: fill, ...played };
  return item.kind === "youtube" ? { ...box, kind: "youtube", video: item.youtube! } : { ...box, kind: "video", file: file!, fit: "cover" };
}

const part = ({ start, end }: { start?: number; end?: number }) => ({ ...(start && { start }), ...(end && { end }) });

/** The room in the slide's middle for something at most `w` wide. */
function middle({ width, height }: DeckDocument["size"], w: number) {
  const h = height * SHARE.down;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}
