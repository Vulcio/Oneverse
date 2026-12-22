import { DECK_FONT_SWAPS, deckFont, deckFontsUsed, deckMarkLeftOut, deckReplaceFont, SCREEN_FONT_KINDS, type DeckDocument, type DeckFontKind, type DeckImporting, type DeckLeftOut } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Spinner } from "@oneverse/ui/components/spinner";
import { loadDeckFont } from "@oneverse/screen/lib/deck-fonts";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

/** What an import can leave out, in the order the summary lists it, and whether a place can be marked on its slide. */
const KINDS: { kind: keyof DeckLeftOut; mark: boolean }[] = [
  { kind: "charts", mark: true },
  { kind: "media", mark: true },
  { kind: "pictures", mark: true },
  { kind: "elements", mark: true },
  { kind: "shapes", mark: false },
  { kind: "text", mark: false },
  { kind: "animations", mark: false },
  { kind: "transitions", mark: false },
  { kind: "fonts", mark: false },
  { kind: "outside", mark: false },
];

/**
 * An import's summary (issue #683): how far it got, then what to do about
 * what didn't come in as it was - each font drawn with a stand-in (kept, or
 * replaced everywhere), and each kind of thing left out with the slides it
 * was on, to go to, and its places to mark. With no import, the deck's fonts.
 */
export function ImportSummary({ importing, document, onGoTo, onChange, onClose }: { importing: DeckImporting | null; document: DeckDocument; onGoTo: (slideId: string) => void; onChange: (edit: (document: DeckDocument) => DeckDocument) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const [kept, setKept] = useState<string[]>([]);
  const [marked, setMarked] = useState<string[]>([]);
  const state = importing?.state ?? "done";
  const finished = state === "done" || state === "failed";

  // A font the deck carries (a PowerPoint's embedded one) is drawn as itself.
  const fonts = useMemo(() => {
    const carried = new Set((document.fonts ?? []).map((face) => face.family.trim().toLowerCase()));
    return deckFontsUsed(document).filter((use) => deckFont(use.name).match !== "itself" && !carried.has(use.name.trim().toLowerCase()));
  }, [document]);
  const shownFonts = fonts.filter((use) => !kept.includes(use.name.toLowerCase()));
  const slideNumber = useMemo(() => new Map(document.slides.map((slide, index) => [slide.id, index + 1])), [document]);
  const leftOut = importing?.state === "done" ? importing.leftOut : undefined;
  const places = importing?.leftOutAt ?? [];
  const kinds = KINDS.filter(({ kind }) => leftOut?.[kind] && !kept.includes(kind));
  const toReview = shownFonts.length + kinds.length;

  return (
    <div className={state === "failed" ? "border-b bg-destructive/10 text-sm text-destructive" : "border-b bg-accent text-sm text-accent-foreground"} data-testid="deck-importing" data-state={state}>
      <div className="flex items-start gap-2 px-4 py-2">
        {finished ? null : <Spinner />}
        <p className="min-w-0 flex-1">
          {!importing ? t("slidesApp.summary.fontsTitle") : state === "failed" ? t("slidesApp.importFailed", { name: importing.name, error: importing.error ?? "" }) : state === "done" ? t("slidesApp.importDone", { name: importing.name, count: importing.done }) : state === "waiting" ? t("slidesApp.importWaiting", { name: importing.name }) : t("slidesApp.importWorking", { name: importing.name, done: importing.done, pages: importing.pages })}
        </p>
        {state === "done" && toReview ? (
          <Button size="sm" variant="ghost" className="-my-1 h-7" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="deck-import-review">
            {t("slidesApp.summary.toReview", { count: toReview })}
            {open ? <ChevronUp /> : <ChevronDown />}
          </Button>
        ) : null}
        {finished ? (
          <Button size="icon" variant="ghost" className="-my-1.5 size-8" aria-label={t("slidesApp.closeImport")} onClick={onClose} data-testid="deck-import-close">
            <X />
          </Button>
        ) : null}
      </div>
      {state === "done" && open && toReview ? (
        <div className="max-h-72 space-y-3 overflow-y-auto border-t border-foreground/10 px-4 py-3" data-testid="deck-import-summary">
          {shownFonts.length ? (
            <section className="space-y-1.5" data-testid="import-fonts">
              <h3 className="text-xs font-medium tracking-wide uppercase opacity-70">{t("slidesApp.summary.fonts")}</h3>
              {shownFonts.map((use) => {
                const look = deckFont(use.name);
                return (
                  <div key={use.name} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="import-font" data-font={use.name}>
                    <span className="min-w-40 text-base" style={{ fontFamily: look.css }}>
                      {use.name}
                    </span>
                    <span className="opacity-80">{t(look.match === "widths" ? "slidesApp.summary.drawnSameWidths" : "slidesApp.summary.drawnLookAlike", { font: look.drawnWith })}</span>
                    <SlideLinks ids={use.slideIds} numbers={slideNumber} onGoTo={onGoTo} />
                    <span className="ml-auto flex gap-1">
                      <ReplaceFont kind={look.kind} onPick={(font) => onChange((current) => deckReplaceFont(current, use.name, font))} />
                      <Button size="sm" variant="ghost" className="h-7" onClick={() => setKept([...kept, use.name.toLowerCase()])} data-testid="import-font-keep">
                        {t("slidesApp.summary.keep")}
                      </Button>
                    </span>
                  </div>
                );
              })}
            </section>
          ) : null}
          {kinds.length ? (
            <section className="space-y-1.5" data-testid="import-left-out">
              <h3 className="text-xs font-medium tracking-wide uppercase opacity-70">{t("slidesApp.summary.leftOut")}</h3>
              {kinds.map(({ kind, mark }) => {
                const where = places.filter((place) => place.kind === kind && slideNumber.has(place.slideId));
                const boxes = mark ? where.filter((place) => place.w && place.h) : [];
                const done = marked.includes(kind);
                return (
                  <div key={kind} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`import-left-${kind}`}>
                    <span className="min-w-40 font-medium">{t(`slidesApp.summary.count.${kind}`, { count: leftOut![kind]! })}</span>
                    <span className="opacity-80">{t(`slidesApp.summary.hint.${kind}`)}</span>
                    <SlideLinks ids={[...new Set(where.map((place) => place.slideId))]} numbers={slideNumber} onGoTo={onGoTo} />
                    <span className="ml-auto flex items-center gap-1">
                      {boxes.length ? (
                        done ? (
                          <span className="px-2 text-xs opacity-70" data-testid="import-marked">
                            {t("slidesApp.summary.marked")}
                          </span>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7"
                            onClick={() => {
                              onChange((current) => deckMarkLeftOut(current, boxes, (one) => t(`slidesApp.summary.mark.${one}`)));
                              setMarked([...marked, kind]);
                            }}
                            data-testid="import-mark"
                          >
                            {t("slidesApp.summary.markSpots")}
                          </Button>
                        )
                      ) : null}
                      <Button size="icon" variant="ghost" className="size-7" aria-label={t("slidesApp.summary.dismiss")} onClick={() => setKept([...kept, kind])} data-testid="import-dismiss">
                        <X />
                      </Button>
                    </span>
                  </div>
                );
              })}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The slides something is on, as numbers to go to (the first few). */
function SlideLinks({ ids, numbers, onGoTo }: { ids: string[]; numbers: Map<string, number>; onGoTo: (slideId: string) => void }) {
  const { t } = useTranslation();
  const shown = ids.filter((id) => numbers.has(id));
  if (!shown.length) return null;
  const first = shown.slice(0, 8);
  return (
    <span className="flex flex-wrap items-center gap-1" data-testid="import-slides">
      <span className="opacity-70">{t("slidesApp.summary.onSlides", { count: shown.length })}</span>
      {first.map((id) => (
        <button key={id} type="button" className="min-w-6 rounded border border-foreground/20 px-1.5 text-xs tabular-nums hover:bg-foreground/10" onClick={() => onGoTo(id)} aria-label={t("slidesApp.summary.goTo", { n: numbers.get(id) })} data-testid="import-go-to">
          {numbers.get(id)}
        </button>
      ))}
      {shown.length > first.length ? <span className="text-xs opacity-70">{t("slidesApp.summary.more", { count: shown.length - first.length })}</span> : null}
    </span>
  );
}

/** A font to draw a font with instead, everywhere: a few of each kind, its own kind first, each shown in its look. */
function ReplaceFont({ kind, onPick }: { kind: DeckFontKind; onPick: (font: string) => void }) {
  const { t } = useTranslation();
  const order = [kind, ...SCREEN_FONT_KINDS.filter((one) => one !== kind)];
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        // Each font shows in its own look: loaded once, the first time the list opens.
        if (open) for (const name of Object.values(DECK_FONT_SWAPS).flat()) void loadDeckFont(deckFont(name).standIn);
      }}
    >
      <DropdownMenuTrigger render={<Button size="sm" variant="outline" className="h-7" data-testid="import-font-replace" />}>
        {t("slidesApp.summary.replace")}
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
        {order.map((one, index) => (
          <div key={one}>
            {index ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t(`slidesApp.summary.kinds.${one}`)}</DropdownMenuLabel>
            {DECK_FONT_SWAPS[one].map((font) => (
              <DropdownMenuItem key={font} onClick={() => onPick(font)} style={{ fontFamily: deckFont(font).css }} data-testid="import-font-choice" data-font={font}>
                {font}
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

