import { deckContrastFixes, deckSlideName, deckTextContrast, type DeckBrandView, type DeckColor, type DeckDocument, type DeckElement, type DeckFileView, type DeckPictureSampler, type DeckSlide, type DeckTextContrast } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { CircleAlert, X } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/** How small a picture is read at to find its colours: enough for the spots under words. */
const SAMPLE_SIZE = 64;

interface Read {
  aspect: number;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * A deck's pictures read for their colours (issue #686), each once, small,
 * the first time a text over it is checked; `version` goes up as each one
 * is read, so what's measured is measured again. One that can't be read
 * (another site's that won't be drawn on a canvas) stays unknown.
 */
export function usePictureSampler(files: DeckFileView[]): { sampler: DeckPictureSampler; version: number } {
  const [version, setVersion] = useState(0);
  const read = useRef(new Map<string, Read | "reading" | "failed">());
  const byId = useMemo(() => new Map(files.map((file) => [file.id, file])), [files]);

  const load = useCallback(
    (fileId: string) => {
      const file = byId.get(fileId);
      if (!file || file.kind !== "picture" || typeof document === "undefined") {
        read.current.set(fileId, "failed");
        return;
      }
      read.current.set(fileId, "reading");
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        try {
          const aspect = image.naturalWidth / Math.max(1, image.naturalHeight);
          const width = aspect >= 1 ? SAMPLE_SIZE : Math.max(1, Math.round(SAMPLE_SIZE * aspect));
          const height = aspect >= 1 ? Math.max(1, Math.round(SAMPLE_SIZE / aspect)) : SAMPLE_SIZE;
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error("No canvas");
          context.drawImage(image, 0, 0, width, height);
          read.current.set(fileId, { aspect, width, height, data: context.getImageData(0, 0, width, height).data });
        } catch {
          read.current.set(fileId, "failed");
        }
        setVersion((value) => value + 1);
      };
      image.onerror = () => {
        read.current.set(fileId, "failed");
        setVersion((value) => value + 1);
      };
      image.src = file.url;
    },
    [byId],
  );

  const sampler = useMemo<DeckPictureSampler>(
    () => ({
      aspect(fileId) {
        const one = read.current.get(fileId);
        if (one === undefined) load(fileId);
        return one && typeof one === "object" ? one.aspect : null;
      },
      colors(fileId, region) {
        const one = read.current.get(fileId);
        if (!one || typeof one !== "object") return null;
        return spotColors(one, region);
      },
    }),
    // A new sampler as each picture is read, so what uses it measures again.
    [load, version],
  );
  return { sampler, version };
}

/** The colours under a part of a picture: its darkest, middle and lightest spots (one stray pixel left aside), see-through ones over black as screens show them. */
function spotColors(read: Read, region: { x0: number; y0: number; x1: number; y1: number }): string[] {
  const x0 = Math.max(0, Math.min(read.width - 1, Math.floor(region.x0 * read.width)));
  const x1 = Math.max(x0 + 1, Math.min(read.width, Math.ceil(region.x1 * read.width)));
  const y0 = Math.max(0, Math.min(read.height - 1, Math.floor(region.y0 * read.height)));
  const y1 = Math.max(y0 + 1, Math.min(read.height, Math.ceil(region.y1 * read.height)));
  const pixels: { hex: string; light: number }[] = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = (y * read.width + x) * 4;
      const alpha = read.data[at + 3]! / 255;
      const [r, g, b] = [read.data[at]! * alpha, read.data[at + 1]! * alpha, read.data[at + 2]! * alpha];
      pixels.push({ hex: `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`, light: 0.2126 * r + 0.7152 * g + 0.0722 * b });
    }
  }
  pixels.sort((a, b) => a.light - b.light);
  const pick = (share: number) => pixels[Math.min(pixels.length - 1, Math.floor(share * (pixels.length - 1)))]!.hex;
  return [...new Set([pick(0.05), pick(0.5), pick(0.95)])];
}

/** The brand's colours, as fixes are offered from them. */
export function brandSwatches(brand: DeckBrandView | null): { id: string; color: string }[] {
  return brand?.colors.map((color) => ({ id: color.id, color: color.dark })) ?? [];
}

/** A text's contrast in the element panel, when it falls short: how much, and colours that would pass. */
export function ContrastNotice({ result, brand, brandColors, onFix }: { result: DeckTextContrast | null; brand: DeckBrandView | null; brandColors: Record<string, string>; onFix: (color: DeckColor, result: DeckTextContrast) => void }) {
  const { t } = useTranslation();
  if (!result || result.ratio >= result.needs) return null;
  // The words' colour that stands out least (first): the one the fixes start from.
  const worst = result.colors[0]!;
  const fixes = deckContrastFixes(worst, result.under, result.needs, brandSwatches(brand));
  return (
    <div className="space-y-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-sm" data-testid="contrast-notice" data-ratio={result.ratio}>
      <p className="flex items-start gap-1.5">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <span>{t("slidesApp.contrast.low", { ratio: formatRatio(result.ratio), needs: formatRatio(result.needs) })}</span>
      </p>
      {fixes.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">{t("slidesApp.contrast.try")}</span>
          {fixes.map((color) => {
            const shown = color.startsWith("brand:") ? (brandColors[color.slice(6)] ?? "#000000") : color;
            return <button key={color} type="button" className="size-6 rounded-full border border-foreground/20 shadow-sm" style={{ background: shown }} title={color.startsWith("brand:") ? (brand?.colors.find((one) => one.id === color.slice(6))?.name ?? color) : color} aria-label={t("slidesApp.contrast.use", { color: shown })} onClick={() => onFix(color, result)} data-testid="contrast-fix" data-color={color} />;
          })}
        </div>
      ) : null}
    </div>
  );
}

export function formatRatio(ratio: number): string {
  return `${Math.floor(ratio * 10) / 10}:1`;
}

/** Every text in the deck that falls short, slide by slide: what `Check contrast` lists. Unknowns (a video under them) are left out. */
export function deckContrastIssues(document: DeckDocument, brandColors: Record<string, string>, sampler: DeckPictureSampler): { slide: DeckSlide; number: number; element: DeckElement; result: DeckTextContrast }[] {
  return document.slides.flatMap((slide, index) =>
    slide.elements.flatMap((element) => {
      const result = deckTextContrast(slide, element, document.size, brandColors, sampler);
      return result && result.ratio < result.needs ? [{ slide, number: index + 1, element, result }] : [];
    }),
  );
}

/** The deck's texts that are hard to read, from the "…" menu: each with its slide, to go to it. */
export function ContrastCheck({ issues, onGoTo, onClose }: { issues: ReturnType<typeof deckContrastIssues>; onGoTo: (slideId: string, elementId: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="border-b bg-accent text-sm text-accent-foreground" data-testid="contrast-check">
      <div className="flex items-start gap-2 px-4 py-2">
        <p className="min-w-0 flex-1">{issues.length ? t("slidesApp.contrast.found", { count: issues.length }) : t("slidesApp.contrast.allGood")}</p>
        <Button size="icon" variant="ghost" className="-my-1.5 size-8" aria-label={t("slidesApp.closeImport")} onClick={onClose} data-testid="contrast-check-close">
          <X />
        </Button>
      </div>
      {issues.length ? (
        <ul className="max-h-60 space-y-1 overflow-y-auto border-t border-foreground/10 px-4 py-2">
          {issues.map(({ slide, number, element, result }) => (
            <li key={element.id}>
              <button type="button" className="flex w-full items-center gap-3 rounded px-1 py-0.5 text-left hover:bg-foreground/10" onClick={() => onGoTo(slide.id, element.id)} data-testid="contrast-issue" data-element-id={element.id}>
                <span className="w-16 shrink-0 text-xs opacity-70">{t("slidesApp.slide", { n: number })}</span>
                <span className="min-w-0 flex-1 truncate">{deckSlideName({ name: null, words: "", elements: [element] }, t("slidesApp.slide", { n: number }))}</span>
                <span className="shrink-0 tabular-nums">{t("slidesApp.contrast.ratio", { ratio: formatRatio(result.ratio), needs: formatRatio(result.needs) })}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
