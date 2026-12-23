import { HTML_DECK_FRAME_PATH, HTML_DECK_LIMITS, HTML_DECK_READER, HtmlPageFontSchema, HtmlPageLinkSchema, HtmlPageMotionSchema, HtmlPagePartSchema, HtmlPageReadSchema, htmlDeckSource, type HtmlDeckCommand, type HtmlDeckMessage, type HtmlPageFont, type HtmlPageLink, type HtmlPageMotion, type HtmlPagePart, type HtmlPageRead } from "@oneverse/core";

/** With no word from it for this long, it's given up on. */
const SILENCE_MS = 20_000;
/** A drawing made a picture, at most this wide or high. */
const DRAWN_MAX = 2400;

export interface HtmlDeckRead {
  pages: HtmlPageRead[];
  links: HtmlPageLink[];
  /** How its pages move, when that's asked for. */
  motion: HtmlPageMotion[];
  /** What works on its pages, looked for with their movement. */
  parts: HtmlPagePart[];
  /** The fonts written into it. */
  fonts: HtmlPageFont[];
  /** Pages that couldn't be read. */
  unread: number;
}

/**
 * An HTML presentation read to be made into slides (issue #768): opened out
 * of sight in its walled-off page, as big as the deck, which measures each of
 * its pages there and says what's drawn on them.
 */
export async function readHtmlPresentation(url: string, size: { width: number; height: number }, still: boolean, onPage: (page: number) => void): Promise<HtmlDeckRead> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status}`);
  const html = htmlDeckSource(await response.text(), HTML_DECK_READER);
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // On the page but under everything: a frame outside the window has its timers and layout put off.
  Object.assign(frame.style, { position: "fixed", left: "0", top: "0", width: `${size.width}px`, height: `${size.height}px`, border: "0", opacity: "0", pointerEvents: "none", zIndex: "-1" });
  const read: HtmlDeckRead = { pages: [], links: [], motion: [], parts: [], fonts: [], unread: 0 };
  let silence: ReturnType<typeof setTimeout> | undefined;
  let heard: ((event: MessageEvent) => void) | undefined;
  try {
    return await new Promise<HtmlDeckRead>((resolve, reject) => {
      const send = (command: HtmlDeckCommand) => frame.contentWindow?.postMessage({ ...command, oneverse: 1 }, "*");
      const alive = () => {
        clearTimeout(silence);
        silence = setTimeout(() => (read.pages.length ? resolve(read) : reject(new Error("The presentation doesn't answer"))), SILENCE_MS);
      };
      heard = (event) => {
        if (event.source !== frame.contentWindow) return;
        const message = event.data as (HtmlDeckMessage & { oneverse?: number }) | null;
        if (!message || message.oneverse !== 1) return;
        if (message.type === "frame") send({ type: "load", html });
        else if (message.type === "ready") send({ type: "read", still });
        else if (message.type === "unread") read.unread += 1;
        else if (message.type === "read") {
          const page = HtmlPageReadSchema.safeParse(message.read);
          if (page.success && read.pages.length < HTML_DECK_LIMITS.pages && !read.pages.some((one) => one.page === page.data.page)) read.pages.push(page.data);
          else read.unread += 1;
          onPage(read.pages.length);
        } else if (message.type === "motion") {
          const motion = HtmlPageMotionSchema.safeParse(message.motion);
          if (motion.success && read.motion.length < HTML_DECK_LIMITS.pages) read.motion.push(motion.data);
        } else if (message.type === "part") {
          const part = HtmlPagePartSchema.safeParse(message.part);
          if (part.success && read.parts.length < HTML_DECK_LIMITS.pages) read.parts.push(part.data);
        } else if (message.type === "trying") {
          onPage(read.pages.length);
        } else if (message.type === "fonts") {
          read.fonts = (Array.isArray(message.fonts) ? message.fonts : []).flatMap((font) => HtmlPageFontSchema.safeParse(font).data ?? []);
        } else if (message.type === "read-done") {
          const links = Array.isArray(message.links) ? message.links : [];
          read.links = links.flatMap((link) => {
            const parsed = HtmlPageLinkSchema.safeParse(link);
            return parsed.success ? [parsed.data] : [];
          });
          return resolve(read);
        } else return;
        alive();
      };
      window.addEventListener("message", heard);
      alive();
      frame.src = HTML_DECK_FRAME_PATH;
      document.body.append(frame);
    });
  } finally {
    clearTimeout(silence);
    if (heard) window.removeEventListener("message", heard);
    frame.remove();
  }
}

/** A picture written into it as a file to upload: a photo as it is, a drawing (SVG) or anything else drawn as a PNG; null when it can't be opened. */
export async function htmlPictureFile(src: string): Promise<Blob | null> {
  try {
    if (/^data:image\/(png|jpeg|webp)[;,]/i.test(src)) return await blobOf(src);
    const picture = new Image();
    picture.src = src;
    await picture.decode();
    const { naturalWidth, naturalHeight } = picture;
    if (!naturalWidth || !naturalHeight) return null;
    const scale = Math.min(1, DRAWN_MAX / Math.max(naturalWidth, naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  } catch {
    return null;
  }
}

/** A `data:` address's bytes, read here: the page's policy may not let it be fetched. */
export async function blobOf(src: string): Promise<Blob> {
  const comma = src.indexOf(",");
  const head = src.slice(5, comma);
  const type = head.split(";")[0]!;
  const body = src.slice(comma + 1);
  const text = /;base64$/i.test(head) ? atob(body) : decodeURIComponent(body);
  return new Blob([Uint8Array.from(text, (char) => char.charCodeAt(0))], { type });
}
