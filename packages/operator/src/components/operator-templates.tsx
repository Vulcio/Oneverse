import { composeBuiltInTemplate, orderScreenTemplates, SCREEN_LOOK_KINDS, SCREEN_TEMPLATES, screenTemplateFor, setItemDeck, type ScreenLookKind, type ScreenTemplateChoices, type ScreenTemplateRef, type ScreenTheme, type ScreenThemeAsset, type SetScreenLooks } from "@oneverse/core";
import { Check, ChevronRight, Palette, Pin, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { groupText } from "@oneverse/ui/lib/texts";
import { cn } from "@oneverse/ui/lib/utils";
import { useOperatorHost, type OperatorTemplates } from "../host";
import { useConsole, viewOf, type SetScreen } from "../lib/console";
import { StagePicture } from "./operator-program";

type Look = SetScreenLooks["screens"][number];

/** A template's name: a saved one's, or a built-in one's in the reader's language. */
function useTemplateName() {
  const { t } = useTranslation();
  return (template: Pick<ScreenTemplateRef, "name" | "builtIn"> | null | undefined) => template?.name ?? (template?.builtIn ? groupText(t, "screens.templates", `${template.builtIn}.name`) : t("screens.templates.classic.name"));
}

/** What the item on the screens takes a template for; with nothing up, the one looked at. */
function useKindNow(): ScreenLookKind {
  const { copy, moves, itemId } = useConsole();
  const view = viewOf(copy, moves.presenting?.itemId ?? itemId);
  return !view ? "songs" : view.passage ? "scripture" : setItemDeck(view) ? "slides" : "songs";
}

/**
 * A screen's template (issue #1025): its name, which opens the ones it
 * offers. Only the name where it can't be changed from here (on Pulse,
 * offline, or an older server).
 */
export function TemplateButton({ screen, look }: { screen: SetScreen; look: Look }) {
  const { t } = useTranslation();
  const { templates } = useOperatorHost();
  const kindNow = useKindNow();
  const nameOf = useTemplateName();
  const [open, setOpen] = useState(false);
  const shown = look.templates?.[kindNow] ?? look.templates?.songs ?? look.template;
  const name = nameOf(shown);
  const changed = !!look.changed?.[kindNow] || (!!look.changed && kindNow in look.changed);
  if (!templates || !look.templates)
    return (
      <span className="flex min-w-0 items-center gap-1.5 px-1 text-xs text-muted-foreground" data-testid="operator-screen-template">
        <Palette className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">{name}</span>
      </span>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="sm" variant="outline" className={cn("h-7 w-full min-w-0 justify-start gap-1.5 px-2 text-xs", changed && "border-amber-500/60")} title={t("screens.operator.template.change", { name: screen.name })} data-testid="operator-screen-template" data-changed={changed ? "" : undefined} />}>
        <Palette />
        <span className="truncate">{name}</span>
        <ChevronRight className="ml-auto" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-[min(42rem,80dvh)] w-[min(28rem,calc(100vw-1rem))] flex-col gap-3 overflow-hidden p-3" data-testid="operator-templates">
        {open ? <TemplatePicker screen={screen} look={look} templates={templates} first={kindNow} /> : null}
      </PopoverContent>
    </Popover>
  );
}

/** One of the templates offered. */
interface Offered {
  key: string;
  ref: ScreenTemplateRef;
  theme: ScreenTheme;
  assets?: ScreenThemeAsset[];
}

/**
 * The templates a screen offers for songs, passages or slides (issue #1025),
 * each a picture of the slide on now: pressed, it's on that screen at once,
 * until the set is over. Kept for good, or undone, below.
 */
function TemplatePicker({ screen, look, templates, first }: { screen: SetScreen; look: Look; templates: OperatorTemplates; first: ScreenLookKind }) {
  const { t } = useTranslation();
  const { moves, itemId, items, copy, onScreensChanged } = useConsole();
  const nameOf = useTemplateName();
  const [kind, setKind] = useState(first);
  const [more, setMore] = useState(false);
  const [choices, setChoices] = useState<ScreenTemplateChoices | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const failed = (err: unknown) => setError(err instanceof Error ? err.message : String(err));
  useEffect(() => {
    let live = true;
    templates.list(screen.id).then((found) => live && setChoices(found), (err: unknown) => live && failed(err));
    return () => {
      live = false;
    };
  }, [templates, screen.id]);

  const offered = useMemo(() => {
    const saved = (choices?.templates ?? []).filter((one) => screenTemplateFor({ madeFor: one.madeFor }, kind) || one.madeFor.length === 0).map((one): Offered & { more: boolean } => ({ key: one.id, ref: { id: one.id, name: one.name, builtIn: null }, theme: one.theme, assets: choices!.assets, more: false }));
    const builtIn = orderScreenTemplates(SCREEN_TEMPLATES.filter((one) => screenTemplateFor(one.template, kind))).map((one): Offered & { more: boolean } => ({ key: one.id, ref: { id: null, name: null, builtIn: one.id }, theme: composeBuiltInTemplate(one.id, { effects: look.effects })!, more: one.more }));
    return [...saved, ...builtIn];
  }, [choices, kind, look.effects]);
  const same = (a: ScreenTemplateRef | null | undefined, b: ScreenTemplateRef) => !!a && a.id === b.id && a.builtIn === b.builtIn;
  // Its own for that kind; without one, the one it has for songs.
  const now = look.templates?.[kind] ?? look.templates?.songs ?? null;
  const changed = !!look.changed && kind in look.changed;
  const before = look.changed?.[kind] ?? look.templates?.songs ?? null;
  // Drawn with the slide on the screens when it's of that kind, else with the set's first one that is.
  const kindOf = (id: string): ScreenLookKind => {
    const view = viewOf(copy, id);
    return view?.passage ? "scripture" : view && setItemDeck(view) ? "slides" : "songs";
  };
  const shown = moves.presenting && kindOf(moves.presenting.itemId) === kind ? { itemId: moves.presenting.itemId, slide: moves.presenting.slide } : null;
  const looked = items.find((item) => item.itemId === itemId && item.slides.length > 0 && kindOf(item.itemId) === kind);
  const sample = shown ?? { itemId: (looked ?? items.find((item) => item.slides.some((slide) => slide.lines.length || slide.deck) && kindOf(item.itemId) === kind))?.itemId ?? "", slide: 0 };
  const worded = items.find((item) => item.itemId === sample.itemId)?.slides;
  const slide = shown || !worded ? sample.slide : Math.max(0, worded.findIndex((one) => one.lines.length || one.deck));

  const change = async (ref: ScreenTemplateRef | null, keep = false) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await templates.set(screen.id, { for: kind, ...(ref?.id && { themeId: ref.id }), ...(ref?.builtIn && { themeTemplate: ref.builtIn }), ...(keep && { keep: true }) });
      onScreensChanged();
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };
  const visible = offered.filter((one) => more || !one.more || same(now, one.ref));
  return (
    <>
      <p className="text-sm font-semibold">{t("screens.operator.template.title", { name: screen.name })}</p>
      <div className="grid grid-cols-3 gap-0.5 rounded-md border p-0.5" role="group" aria-label={t("screens.operator.template.for")}>
        {SCREEN_LOOK_KINDS.map((one) => (
          <Button key={one} size="sm" variant={kind === one ? "secondary" : "ghost"} className="h-7" aria-pressed={kind === one} onClick={() => setKind(one)} data-testid={`operator-template-for-${one}`}>
            {t(`screens.operator.template.kinds.${one}`)}
          </Button>
        ))}
      </div>
      <ul className="grid min-h-0 flex-1 grid-cols-2 gap-2 overflow-y-auto p-0.5">
        {visible.map((one) => {
          const on = same(now, one.ref);
          return (
            <li key={one.key}>
              <button type="button" disabled={busy} onClick={() => void change(one.ref)} aria-pressed={on} className={cn("flex w-full flex-col gap-1 rounded-lg border-2 p-1 text-left text-xs hover:border-primary/60", on ? "border-primary" : "border-transparent")} data-testid="operator-template" data-template={one.ref.id ?? one.ref.builtIn}>
                <Drawn>
                  <StagePicture presenting={{ itemId: sample.itemId, slide, black: false }} look={look} theme={one.theme} assets={one.assets} />
                </Drawn>
                <span className="flex items-center gap-1 px-0.5">
                  <span className="min-w-0 flex-1 truncate font-medium">{nameOf(one.ref)}</span>
                  {on ? <Check className="size-3.5 shrink-0 text-primary" aria-hidden /> : null}
                </span>
              </button>
            </li>
          );
        })}
        {!more && offered.some((one) => one.more) ? (
          <li className="col-span-full">
            <Button size="sm" variant="ghost" className="w-full" onClick={() => setMore(true)} data-testid="operator-templates-more">
              {t("screens.operator.template.more")}
            </Button>
          </li>
        ) : null}
      </ul>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-xs">
        {changed ? (
          <>
            <p className="w-full text-muted-foreground">{t("screens.operator.template.forNow")}</p>
            {choices?.canKeep && now ? (
              <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => void change(now, true)} data-testid="operator-template-keep">
                <Pin />
                {t("screens.operator.template.keep")}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" className="h-7 min-w-0" disabled={busy} onClick={() => void change(null)} data-testid="operator-template-undo">
              <Undo2 />
              <span className="truncate">{t("screens.operator.template.undo", { name: nameOf(before) })}</span>
            </Button>
          </>
        ) : (
          <p className="text-muted-foreground">{t("screens.operator.template.hint")}</p>
        )}
      </div>
    </>
  );
}

/** Drawn only while it's in sight: a browser gives a page few moving backgrounds at once, and the screens' own pictures need theirs. */
function Drawn({ children }: { children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const observer = new IntersectionObserver(([entry]) => entry && setSeen(entry.isIntersecting));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={box} className="block aspect-video w-full rounded-md bg-black">
      {seen ? children : null}
    </span>
  );
}
