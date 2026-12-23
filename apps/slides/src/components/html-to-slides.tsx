import { deckFont, deckInsertSlides, deckSlidesFromHtml, htmlPagePictures, type DeckDocument, type DeckElement, type DeckFileView, type DeckSlide } from "@oneverse/core";
import { deckTextLift } from "@oneverse/screen/components/deck-slide";
import { deckSlideFonts, loadDeckFont } from "@oneverse/screen/lib/deck-fonts";
import { Button } from "@oneverse/ui/components/button";
import { Spinner } from "@oneverse/ui/components/spinner";
import { SquarePen } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "@oneverse/ui/components/toast";
import { apiClient } from "#/lib/api-client";
import { htmlPictureFile, readHtmlPresentation } from "#/lib/html-slides";

/** Pictures sent to the server at once. */
const UPLOADS = 4;

/** Its words moved to where the page had them: a slide draws a text box's first line as PowerPoint does, a little off where a page puts it. */
async function placeWords(slides: DeckSlide[]) {
  const texts = slides.flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "text" ? [element] : [])));
  await Promise.all([...new Set(slides.flatMap(deckSlideFonts))].map(loadDeckFont));
  const faces = new Set(texts.map((text) => `${text.paragraphs[0]?.runs[0]?.bold ? 700 : (deckFont(text.font ?? "Inter").weight ?? 400)} 48px ${deckFont(text.font ?? "Inter").css}`));
  await Promise.all([...faces].map((face) => document.fonts.load(face).catch(() => undefined)));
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
  const convert = async () => {
    if (!file || busy) return;
    setBusy(t("slidesApp.htmlSlides.reading", { n: 0, count: element.pages }));
    try {
      const read = await readHtmlPresentation(file.url, size, (n) => setBusy(t("slidesApp.htmlSlides.reading", { n, count: element.pages })));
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
      const slides = deckSlidesFromHtml(read.pages, read.links, { name: file.filename, titles: element.titles, file: (src) => kept.get(src) });
      await placeWords(slides);
      onFiles(uploaded);
      onChange((document) => deckInsertSlides({ ...document, slides: document.slides.map((one) => (one.id === slide.id ? { ...one, hidden: true } : one)) }, slide.id, slides));
      onDone(slides[0]!.id);
      const working = read.pages.reduce((count, page) => count + page.working, 0);
      const notes = [left ? t("slidesApp.htmlSlides.leftOut", { count: left }) : "", read.unread ? t("slidesApp.htmlSlides.unread", { count: read.unread }) : "", working ? t("slidesApp.htmlSlides.working") : ""].filter(Boolean);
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
      <Button size="sm" variant="outline" disabled={!!busy || !file} onClick={() => void convert()} data-testid="html-to-slides-start">
        {busy ? <Spinner /> : <SquarePen />}
        {busy ?? t("slidesApp.htmlSlides.start")}
      </Button>
    </div>
  );
}
