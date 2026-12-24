import { DECK_LIMITS, deckFont, deckFontsWith, deckInsertSlides, deckSlidesFromHtml, htmlPageFonts, htmlPagePictures, type DeckDocument, type DeckElement, type DeckEmbeddedFont, type DeckFileView, type DeckSlide } from "@oneverse/core";
import { deckTextLift } from "@oneverse/screen/components/deck-slide";
import { deckSlideFonts, loadDeckFont, loadEmbeddedFont } from "@oneverse/screen/lib/deck-fonts";
import { Button } from "@oneverse/ui/components/button";
import { Spinner } from "@oneverse/ui/components/spinner";
import { SquarePen } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "@oneverse/ui/components/toast";
import { apiClient } from "#/lib/api-client";
import { blobOf, htmlPictureFile, readHtmlPresentation } from "#/lib/html-slides";

/** Pictures sent to the server at once. */
const UPLOADS = 4;

/** The smallest its words are drawn to stay in the room they had. */
const TIGHTEST = 0.8;

/** Words drawn wider than on the page (its own font isn't the deck's) made smaller, just enough to take no more room than they did there, so they don't run onto what's under them. */
function keepLines(texts: Extract<DeckElement, { kind: "text" }>[]) {
  const box = document.createElement("div");
  Object.assign(box.style, { position: "fixed", left: "0", top: "0", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word" });
  document.body.append(box);
  for (const text of texts) {
    const size = text.size ?? 0;
    const line = size * (text.lineHeight ?? 1.2);
    if (!line) continue;
    const wide = text.nowrap ? 1.04 : 0;
    const taken = (scale: number) => {
      box.replaceChildren(
        ...text.paragraphs.map((paragraph) => {
          const row = document.createElement("div");
          row.style.marginBottom = `${paragraph.spaceAfter ?? 0}px`;
          for (const run of paragraph.runs) {
            const piece = document.createElement("span");
            const font = deckFont(run.font ?? text.font ?? "Inter");
            piece.textContent = run.text;
            Object.assign(piece.style, { fontFamily: font.css, fontWeight: String(run.bold ? 700 : (font.weight ?? 400)), fontStyle: run.italic ? "italic" : "normal", fontSize: `${(run.size ?? size) * scale}px`, letterSpacing: `${(run.letterSpacing ?? 0) * scale}px` });
            row.append(piece);
          }
          return row;
        }),
      );
      Object.assign(box.style, { width: `${text.w}px`, fontSize: `${size * scale}px`, lineHeight: String(text.lineHeight ?? 1.2) });
      // On one line, as wide as it is; wrapped, as high.
      Object.assign(box.style, wide ? { width: "max-content", whiteSpace: "pre" } : { whiteSpace: "pre-wrap" });
      const { width, height } = box.getBoundingClientRect();
      return wide ? width : height;
    };
    const room = wide ? text.w * wide : text.h + line / 2;
    let scale = 1;
    while (scale > TIGHTEST && taken(scale) > room) scale -= 0.02;
    if (scale === 1) continue;
    text.size = Math.round(size * scale * 10) / 10;
    for (const run of text.paragraphs.flatMap((paragraph) => paragraph.runs)) if (run.size) run.size = Math.round(run.size * scale * 10) / 10;
  }
  box.remove();
}

/** Its words moved to where the page had them: a slide draws a text box's first line as PowerPoint does, a little off where a page puts it. */
async function placeWords(slides: DeckSlide[]) {
  const texts = slides.flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "text" ? [element] : [])));
  await Promise.all([...new Set(slides.flatMap(deckSlideFonts))].map(loadDeckFont));
  const faces = new Set(texts.map((text) => `${text.paragraphs[0]?.runs[0]?.bold ? 700 : (deckFont(text.font ?? "Inter").weight ?? 400)} 48px ${deckFont(text.font ?? "Inter").css}`));
  await Promise.all([...faces].map((face) => document.fonts.load(face).catch(() => undefined)));
  keepLines(texts);
  for (const text of texts) text.y = Math.round((text.y - deckTextLift(text, { files: [], brand: null })) * 10) / 10;
}

/**
 * An HTML presentation made into slides to edit (issue #768), added after
 * it: one a page, its words, boxes and pictures as the deck's own, its
 * buttons still going to its other pages. The presentation stays, hidden, so
 * it can be shown as it is again.
 */
export function HtmlToSlides({ deckId, size, slide, element, file, onFiles, onChange, onDone }: { deckId: string; size: DeckDocument["size"]; slide: DeckSlide; element: Extract<DeckElement, { kind: "html" }>; file: DeckFileView | undefined; onFiles: (files: DeckFileView[]) => void; onChange: (edit: (document: DeckDocument) => DeckDocument) => void; onDone: (first: string) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState(true);
  const [working, setWorking] = useState(true);
  const convert = async () => {
    if (!file || busy) return;
    const keeps = moving && working;
    setBusy(t("slidesApp.htmlSlides.reading", { n: 0, count: element.pages }));
    try {
      const read = await readHtmlPresentation(file.url, size, !moving, (n) => setBusy(t("slidesApp.htmlSlides.reading", { n, count: element.pages })));
      if (!read.pages.length) throw new Error("nothing read");
      const pictures = htmlPagePictures(read.pages);
      const kept = new Map<string, string>();
      const uploaded: DeckFileView[] = [];
      let left = read.pages.reduce((count, page) => count + page.outside, 0);
      if (pictures.length) setBusy(t("slidesApp.htmlSlides.pictures"));
      const waiting = pictures.entries();
      await Promise.all(
        Array.from({ length: UPLOADS }, async () => {
          for (const [index, src] of waiting) {
            const picture = await htmlPictureFile(src);
            const sent = picture ? await apiClient.uploadDeckFile(deckId, "picture", picture, `picture-${index + 1}.${picture.type.split("/")[1]}`).catch(() => null) : null;
            if (!sent) left += 1;
            else {
              kept.set(src, sent.id);
              uploaded.push(sent);
            }
          }
        }),
      );
      const own = htmlPageFonts(read.fonts, read.pages, read.motion).slice(0, DECK_LIMITS.fonts);
      if (own.length) setBusy(t("slidesApp.htmlSlides.fonts"));
      // A file can be several faces: sent once.
      const files = new Map<string, Promise<DeckFileView | null>>();
      const fonts: DeckEmbeddedFont[] = [];
      let refused = 0;
      for (const { src, family, weight, weightTo, italic, range } of own) {
        const sent = await (files.get(src) ?? files.set(src, blobOf(src).then((font) => apiClient.uploadDeckFile(deckId, "font", font, family)).catch(() => null)).get(src)!);
        if (!sent) {
          refused += 1;
          continue;
        }
        if (!uploaded.includes(sent)) uploaded.push(sent);
        // A family with a weight in its name ("Archivo Black") is asked for at that weight.
        const named = weightTo > weight ? undefined : deckFont(family).weight;
        const face: DeckEmbeddedFont = { family, weight: named ?? weight, ...(weightTo > weight ? { weightTo } : {}), italic, ...(range ? { range } : {}), file: sent.id };
        fonts.push(face);
        await loadEmbeddedFont(face, sent.url);
      }
      const slides = deckSlidesFromHtml(read.pages, read.links, { name: file.filename, titles: element.titles, file: (src) => kept.get(src), ...(moving ? { motion: read.motion } : {}), ...(keeps ? { parts: { file: file.id, view: size, list: read.parts } } : {}) });
      await placeWords(slides);
      onFiles(uploaded);
      onChange((document) => deckInsertSlides({ ...document, ...(fonts.length ? { fonts: deckFontsWith(document.fonts ?? [], fonts) } : {}), slides: document.slides.map((one) => (one.id === slide.id ? { ...one, hidden: true } : one)) }, slide.id, slides));
      onDone(slides[0]!.id);
      // Forms and drawings that work on a page whose working parts weren't kept.
      const stopped = read.pages.some((page) => page.working > 0 && !(keeps && read.parts.some((part) => part.page === page.page)));
      const staying = keeps ? read.parts.length : 0;
      const lost = read.motion.reduce((count, page) => count + page.other, 0);
      const notes = [left ? t("slidesApp.htmlSlides.leftOut", { count: left }) : "", read.unread ? t("slidesApp.htmlSlides.unread", { count: read.unread }) : "", refused ? t("slidesApp.htmlSlides.lostFonts", { count: refused }) : "", lost ? t("slidesApp.htmlSlides.lostMotion", { count: lost }) : "", staying ? t("slidesApp.htmlSlides.works", { count: staying }) : "", stopped ? t("slidesApp.htmlSlides.working") : ""].filter(Boolean);
      toast.success(t("slidesApp.htmlSlides.done", { count: slides.length }), { description: [...notes, t("slidesApp.htmlSlides.kept")].join(" ") });
    } catch {
      toast.error(t("slidesApp.htmlSlides.failed"));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-col gap-2" data-testid="html-to-slides">
      <p className="text-xs text-muted-foreground">{t("slidesApp.htmlSlides.hint")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={moving} disabled={!!busy} onChange={(event) => setMoving(event.target.checked)} data-testid="html-to-slides-movement" />
        {t("slidesApp.htmlSlides.movement")}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={working && moving} disabled={!!busy || !moving} onChange={(event) => setWorking(event.target.checked)} data-testid="html-to-slides-working" />
        {t("slidesApp.htmlSlides.keepWorking")}
      </label>
      <Button size="sm" variant="outline" disabled={!!busy || !file} onClick={() => void convert()} data-testid="html-to-slides-start">
        {busy ? <Spinner /> : <SquarePen />}
        {busy ?? t("slidesApp.htmlSlides.start")}
      </Button>
    </div>
  );
}
