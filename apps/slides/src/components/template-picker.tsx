import { DECK_TEMPLATE_GROUPS, DECK_TEMPLATES, deckSlideFromLayout, deckTemplateLook, deckTemplateSlides, newDeckSlide, type DeckBrandView, type DeckDocument, type DeckFileView, type DeckLayout, type DeckSlide, type DeckTemplateGroup } from "@oneverse/core";
import { ChevronDown, ImagePlus, Map as MapIcon, Plus, Square, Type } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { SlideThumb } from "./slide-thumb";
import { groupText } from "@oneverse/ui/lib/texts";

/** A template's slides in the deck's look and size, its placeholders in the app's language. */
export function useTemplateSlides(size: DeckDocument["size"], brand: DeckBrandView | null) {
  const { t } = useTranslation();
  return useMemo(() => {
    const look = deckTemplateLook(brand);
    const words = (key: string, values?: Record<string, string | number>) => groupText(t, "slidesApp.templates.words", key, values);
    return (id: string) => deckTemplateSlides(id, { size, look, words });
  }, [size, brand, t]);
}

/**
 * Add a slide (issue #680): a blank one, a title, a picture from a file - or
 * one of the page templates, by group, each drawn in the deck's brand and
 * size as it will be added. From the toolbar's "Slide" button.
 */
export function TemplatePicker({ size, brand, layouts, files, onAdd, onTitle, onOverview, onPicture, className }: { size: DeckDocument["size"]; brand: DeckBrandView | null; layouts: DeckLayout[]; files: DeckFileView[]; onAdd: (slides: DeckSlide[]) => void; onTitle: () => void; onOverview: () => void; onPicture: () => void; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const pick = (run: () => void) => {
    run();
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="sm" variant="secondary" className={className} data-testid="add-slide" />}>
        <Plus />
        {t("slidesApp.slideButton")}
        <ChevronDown className="opacity-60" />
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="flex max-h-[min(36rem,80vh)] w-[min(46rem,94vw)] flex-col gap-3 p-3" data-testid="template-picker">
        {open ? <TemplateChooser size={size} brand={brand} layouts={layouts} files={files} onPick={pick} onAdd={onAdd} onTitle={onTitle} onOverview={onOverview} onPicture={onPicture} /> : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The layouts to start a slide from (issues #680, #690): the quick ones, then
 * the page templates by group. In the toolbar's picker, or the editor's
 * Layouts panel (`panel`: narrow, the groups as a list on top).
 */
export function TemplateChooser({ size, brand, layouts = [], files = [], onAdd, onTitle, onOverview, onPicture, onPick = (run) => run(), panel }: { size: DeckDocument["size"]; brand: DeckBrandView | null; /** The deck's own layouts (issue #720), first. */ layouts?: DeckLayout[]; files?: DeckFileView[]; onAdd: (slides: DeckSlide[]) => void; onTitle: () => void; onOverview: () => void; onPicture: () => void; onPick?: (run: () => void) => void; panel?: boolean }) {
  const { t } = useTranslation();
  const [group, setGroup] = useState<DeckTemplateGroup | "deck">(layouts.length ? "deck" : "basics");
  const groups: (DeckTemplateGroup | "deck")[] = layouts.length ? ["deck", ...DECK_TEMPLATE_GROUPS] : [...DECK_TEMPLATE_GROUPS];
  const make = useTemplateSlides(size, brand);
  const shown = useMemo(() => DECK_TEMPLATES.filter((one) => one.group === group).map((one) => ({ ...one, preview: make(one.id)[0]! })), [group, make]);
  const pick = onPick;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {panel ? null : <span className="mr-1 text-xs font-medium text-muted-foreground">{t("slidesApp.templates.startFrom")}</span>}
        <QuickButton onClick={() => pick(() => onAdd([newDeckSlide()]))} testId="add-blank-slide" icon={<Square />}>
          {t("slidesApp.blankSlide")}
        </QuickButton>
        <QuickButton onClick={() => pick(onTitle)} testId="add-title-slide" icon={<Type />}>
          {t("slidesApp.titleSlide")}
        </QuickButton>
        <QuickButton onClick={() => pick(onPicture)} testId="add-picture-slide" icon={<ImagePlus />}>
          {t("slidesApp.templates.fromFile")}
        </QuickButton>
        <QuickButton onClick={() => pick(onOverview)} testId="add-overview-slide" icon={<MapIcon />}>
          {t("slidesApp.canvas.overviewSlide")}
        </QuickButton>
      </div>
      <div className={cn("flex min-h-0 flex-1 gap-3 border-t pt-3", panel ? "flex-col" : "max-sm:flex-col")}>
        <nav className={cn("flex shrink-0 gap-0.5", panel ? "flex-wrap" : "sm:w-40 sm:flex-col max-sm:overflow-x-auto")} aria-label={t("slidesApp.templates.choose")}>
          {groups.map((one) => (
            <button
              key={one}
              type="button"
              onClick={() => setGroup(one)}
              className={cn("rounded-md px-2.5 py-1.5 text-left text-sm whitespace-nowrap hover:bg-muted", panel && "px-2 py-1 text-xs", group === one && "bg-muted font-medium")}
              aria-pressed={group === one}
              data-testid={`template-group-${one}`}
            >
              {t(`slidesApp.templates.groups.${one}`)}
            </button>
          ))}
        </nav>
        <div className={cn("grid min-h-0 flex-1 content-start gap-3 overflow-y-auto pr-1", panel ? "grid-cols-1" : "grid-cols-2 md:grid-cols-3")}>
          {group === "deck"
            ? layouts.map((layout) => (
                <button key={layout.id} type="button" className="group flex flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => pick(() => onAdd([deckSlideFromLayout(layout)]))} data-testid="deck-layout" data-layout={layout.name}>
                  <SlideThumb size={size} slide={{ ...newDeckSlide({ background: layout.background, elements: layout.elements }), id: layout.id.replace(/^dlay_/, "sld_") }} files={files} brand={brand} className="w-full transition-shadow group-hover:ring-2 group-hover:ring-primary" />
                  <span className="text-xs font-medium">{layout.name}</span>
                </button>
              ))
            : null}
          {shown.map((template) => (
            <button key={template.id} type="button" className="group flex flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => pick(() => onAdd(make(template.id)))} data-testid={`template-${template.id}`}>
              <SlideThumb size={size} slide={template.preview} files={[]} brand={brand} className="w-full transition-shadow group-hover:ring-2 group-hover:ring-primary" />
              <span className="text-xs font-medium">
                {groupText(t, "slidesApp.templates.names", template.id)}
                {template.slides > 1 ? <span className="font-normal text-muted-foreground"> · {t("slidesApp.templates.slides", { count: template.slides })}</span> : null}
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function QuickButton({ onClick, testId, icon, children }: { onClick: () => void; testId: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Button type="button" size="sm" variant="outline" onClick={onClick} data-testid={testId}>
      {icon}
      {children}
    </Button>
  );
}
