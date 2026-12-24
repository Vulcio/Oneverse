import { DECK_FONT_SWAPS, deckFont, deckReplaceFont, SCREEN_FONT_KINDS, type DeckDocument, type DeckLeftOut, type DeckLeftOutPlace } from "@oneverse/core";
import type { DeckLook } from "@oneverse/screen/components/deck-slide";
import { loadDeckFont } from "@oneverse/screen/lib/deck-fonts";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { ChartColumn, CircleCheck, Globe, ImagePlus, Images, ListChecks, Puzzle, Shapes, Sparkles, Type, Video, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeckCheck } from "#/lib/deck-check";

const ICONS: Record<keyof DeckLeftOut, LucideIcon> = { charts: ChartColumn, media: Video, pictures: Images, elements: Puzzle, shapes: Shapes, text: Type, animations: Sparkles, transitions: Sparkles, fonts: Type, outside: Globe, quizzes: ListChecks, slides: Images };

/** A font being tried in place of another (issue #685): shown on the slides, saved only once used. */
export interface FontTrial {
  from: string;
  to: string;
}

/** What a font tried is called: a brand's by its family. */
export const trialName = (to: string, look: DeckLook) => {
  const css = to.startsWith("brand:") ? look.brandFonts?.[to.slice(6)] : null;
  return css ? css.split(",")[0]!.replace(/"/g, "").replace(/ Variable$/, "").trim() : to;
};

/** The deck with the font being tried, to show. */
export const withFontTrial = (document: DeckDocument, trial: FontTrial | null) => (trial ? deckReplaceFont(document, trial.from, trial.to) : document);

/**
 * What to check in a deck, beside its slides (issue #685): the list, and what
 * to do about the one chosen. A font is tried on the slides themselves, and
 * nothing is saved until it's used; what an import left out gets a picture in
 * its place, a mark, or is let go.
 */
export function CheckPanel({ checks, look, slideNumbers, slideId, trial, onTrial, onGoTo, onUseFont, onSettle, onMark, onPicture, onClose }: {
  checks: DeckCheck[];
  look: DeckLook;
  /** Each slide's number, by id. */
  slideNumbers: ReadonlyMap<string, number>;
  /** The slide showing. */
  slideId: string | null;
  trial: FontTrial | null;
  onTrial: (trial: FontTrial | null) => void;
  onGoTo: (slideId: string) => void;
  onUseFont: (trial: FontTrial) => void;
  onSettle: (keys: string[]) => void;
  onMark: (places: DeckLeftOutPlace[]) => void;
  onPicture: (place: DeckLeftOutPlace, file: File) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string | null>(null);
  const at = Math.max(0, checks.findIndex((check) => check.key === chosen));
  const check = checks[at];
  // The one looked at is on the slide showing: gone to when it isn't, as one is chosen and as the last one is dealt with.
  const goTo = useRef(onGoTo);
  goTo.current = onGoTo;
  const key = check?.key;
  const first = check?.slideIds[0];
  const here = !!slideId && !!check?.slideIds.includes(slideId);
  const shown = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!key || shown.current === key) return;
    shown.current = key;
    if (first && !here) goTo.current(first);
  }, [key, first, here]);

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l bg-background max-lg:w-64" aria-label={t("slidesApp.check.title", { count: checks.length })} data-testid="check-panel">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b pr-2 pl-4">
        <h2 className="text-sm font-semibold" data-testid="check-count">
          {t("slidesApp.check.title", { count: checks.length })}
        </h2>
        <Button size="icon" variant="ghost" className="size-8" aria-label={t("slidesApp.check.close")} onClick={onClose} data-testid="check-close">
          <X />
        </Button>
      </div>
      {check ? (
        <>
          <ul className="max-h-[38%] shrink-0 space-y-0.5 overflow-y-auto border-b p-2">
            {checks.map((one) => {
              const Icon = one.kind === "font" ? Type : ICONS[one.what];
              const numbers = one.slideIds.flatMap((id) => slideNumbers.get(id) ?? []);
              return (
                <li key={one.key}>
                  <button
                    type="button"
                    aria-current={one === check || undefined}
                    onClick={() => {
                      onTrial(null);
                      setChosen(one.key);
                    }}
                    className={cn("flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring", one === check && "bg-muted")}
                    data-testid="check-item"
                    data-check={one.key}
                  >
                    <Icon className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{one.kind === "font" ? one.font : t(`slidesApp.summary.count.${one.what}`, { count: one.count })}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t(one.kind === "font" ? "slidesApp.check.font" : "slidesApp.check.leftOut")}
                        {numbers.length ? `, ${numbers.length === 1 ? t("slidesApp.check.onSlide", { n: numbers[0]! }) : t("slidesApp.check.onSlides", { count: numbers.length })}` : null}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {check.kind === "font" ? (
            <FontCheck key={check.key} check={check} look={look} numbers={slideNumbers} slideId={slideId} trial={trial} onTrial={onTrial} onGoTo={onGoTo} onUse={onUseFont} onKeep={() => onSettle([check.key])} />
          ) : (
            <LeftOutCheck key={check.key} check={check} numbers={slideNumbers} slideId={slideId} onGoTo={onGoTo} onSettle={onSettle} onMark={onMark} onPicture={onPicture} />
          )}
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground" data-testid="check-none">
          <CircleCheck className="size-8 text-emerald-600" aria-hidden />
          <p>{t("slidesApp.check.none")}</p>
          <Button size="sm" variant="outline" onClick={onClose}>
            {t("slidesApp.check.done")}
          </Button>
        </div>
      )}
    </aside>
  );
}

/** The slides something is on, as numbers: the one showing marked, the others gone to. */
function OnSlides({ ids, numbers, slideId, onGoTo }: { ids: string[]; numbers: ReadonlyMap<string, number>; slideId: string | null; onGoTo: (slideId: string) => void }) {
  const { t } = useTranslation();
  const shown = ids.filter((id) => numbers.has(id));
  if (!shown.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs" data-testid="check-slides">
      <span className="mr-0.5 text-muted-foreground">{t("slidesApp.summary.onSlides", { count: shown.length })}</span>
      {shown.map((id) => (
        <button key={id} type="button" aria-current={id === slideId || undefined} className={cn("min-w-6 rounded border px-1.5 py-0.5 tabular-nums outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", id === slideId && "border-primary bg-accent text-accent-foreground")} onClick={() => onGoTo(id)} aria-label={t("slidesApp.summary.goTo", { n: numbers.get(id) ?? "" })} data-testid="check-go-to">
          {numbers.get(id)}
        </button>
      ))}
    </div>
  );
}

function FontCheck({ check, look, numbers, slideId, trial, onTrial, onGoTo, onUse, onKeep }: { check: Extract<DeckCheck, { kind: "font" }>; look: DeckLook; numbers: ReadonlyMap<string, number>; slideId: string | null; trial: FontTrial | null; onTrial: (trial: FontTrial | null) => void; onGoTo: (slideId: string) => void; onUse: (trial: FontTrial) => void; onKeep: () => void }) {
  const { t } = useTranslation();
  const font = deckFont(check.font);
  const kinds = [font.kind, ...SCREEN_FONT_KINDS.filter((kind) => kind !== font.kind)];
  // Each font shows in its own look: loaded once.
  useEffect(() => {
    for (const name of Object.values(DECK_FONT_SWAPS).flat()) void loadDeckFont(deckFont(name).standIn);
  }, []);
  const brand = (["heading", "body"] as const).flatMap((role) => (look.brandFonts?.[role] && look.brand?.fonts[role] ? [{ to: `brand:${role}`, css: look.brandFonts[role], name: trialName(`brand:${role}`, look), role: t(`slidesApp.check.${role}`) }] : []));
  const choice = (to: string, name: string, css: string, note?: string) => (
    <button
      key={to}
      type="button"
      aria-pressed={trial?.to === to}
      onClick={() => onTrial(trial?.to === to ? null : { from: check.font, to })}
      className={cn("flex w-full items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-base outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring", trial?.to === to && "border-primary bg-accent text-accent-foreground hover:bg-accent")}
      style={{ fontFamily: css }}
      data-testid="check-font-choice"
      data-font={to}
    >
      {name}
      {note ? <span className="font-sans text-xs text-muted-foreground">{note}</span> : null}
    </button>
  );
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm" data-testid="check-font" data-font={check.font}>
        <p className="text-muted-foreground">{t(font.match === "widths" ? "slidesApp.check.sameWidths" : "slidesApp.check.lookAlike", { font: check.font, drawn: font.drawnWith })}</p>
        <OnSlides ids={check.slideIds} numbers={numbers} slideId={slideId} onGoTo={onGoTo} />
        {brand.length ? (
          <section>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t("slidesApp.check.fromBrand")}</h3>
            {brand.map((one) => choice(one.to, one.name, one.css, one.role))}
          </section>
        ) : null}
        {kinds.map((kind, index) => {
          // Of its own kind, the font it's drawn with now comes first.
          const names = DECK_FONT_SWAPS[kind].filter((name) => name !== font.drawnWith);
          const own = index === 0 && (Object.values(DECK_FONT_SWAPS).flat() as string[]).includes(font.drawnWith) ? [font.drawnWith, ...names] : names;
          return (
            <section key={kind}>
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">{index ? t(`slidesApp.summary.kinds.${kind}`) : t("slidesApp.check.closeTo", { font: check.font })}</h3>
              {own.map((name) => choice(name, name, deckFont(name).css, name === font.drawnWith ? t("slidesApp.check.now") : undefined))}
            </section>
          );
        })}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t p-3">
        <Button disabled={!trial} onClick={() => trial && onUse(trial)} data-testid="check-font-use">
          {trial ? t("slidesApp.check.use", { font: trialName(trial.to, look), count: check.slideIds.length }) : t("slidesApp.check.pick")}
        </Button>
        <Button variant="outline" onClick={onKeep} data-testid="check-font-keep">
          {t("slidesApp.check.keep", { font: font.drawnWith })}
        </Button>
      </div>
    </>
  );
}

function LeftOutCheck({ check, numbers, slideId, onGoTo, onSettle, onMark, onPicture }: { check: Extract<DeckCheck, { kind: "leftOut" }>; numbers: ReadonlyMap<string, number>; slideId: string | null; onGoTo: (slideId: string) => void; onSettle: (keys: string[]) => void; onMark: (places: DeckLeftOutPlace[]) => void; onPicture: (place: DeckLeftOutPlace, file: File) => Promise<boolean> }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const filling = useRef<(typeof check.places)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  // What's on the slide showing first.
  const here = check.places.filter(({ place }) => place.slideId === slideId);
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm" data-testid="check-left-out" data-what={check.what}>
        <p className="text-muted-foreground">{t(`slidesApp.summary.hint.${check.what}`)}</p>
        <OnSlides ids={check.slideIds} numbers={numbers} slideId={slideId} onGoTo={onGoTo} />
        {here.map((one, index) => (
          <Button
            key={one.key}
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              filling.current = one;
              input.current?.click();
            }}
            data-testid="check-picture"
          >
            <ImagePlus />
            {here.length > 1 ? t("slidesApp.check.pictureN", { n: index + 1, count: here.length }) : t("slidesApp.check.picture")}
          </Button>
        ))}
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            const one = filling.current;
            if (!file || !one) return;
            setBusy(true);
            void onPicture(one.place, file).then((done) => {
              setBusy(false);
              if (done) onSettle([one.key]);
            });
          }}
          data-testid="check-picture-file"
        />
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t p-3">
        {check.places.length ? (
          <Button
            onClick={() => {
              onMark(check.places.map(({ place }) => place));
              onSettle([check.key]);
            }}
            data-testid="check-mark"
          >
            {t("slidesApp.check.mark", { count: check.places.length })}
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => onSettle([check.key])} data-testid="check-dismiss">
          {t(check.places.length ? "slidesApp.check.leave" : "slidesApp.check.gotIt")}
        </Button>
      </div>
    </>
  );
}
