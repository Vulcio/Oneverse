import { DECK_CANVAS_LAYOUTS, DECK_LIGHTS, deckCanvasView, deckTopicLines, deckTopics, type DeckBackground, type DeckCanvasLayout, type DeckLight, type DeckOnCanvas } from "@oneverse/core";
import { LayoutDashboard, SunMoon } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ColorInput } from "@oneverse/ui/components/color-input";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";

/** A topic with one slide, five times: what the drawings of the layouts show. */
const SAMPLE = Array.from({ length: 5 }, (_, index) => ({ id: `sld_${index}`, section: `dsec_${index}` }));

/** A layout drawn small: where five topics go, and the lines between them. */
function LayoutDrawing({ layout }: { layout: DeckCanvasLayout | null }) {
  const size = { width: 16, height: 9 };
  const deck = { size, slides: SAMPLE, sections: SAMPLE.map(({ section }) => ({ id: section, name: section })), ...(layout ? { canvas: { layout } } : {}) } as unknown as DeckOnCanvas;
  const boxes = layout ? deckTopics(deck).map((topic) => topic.place) : SAMPLE.map((_, index) => ({ x: index * 1.35, y: 0, scale: 1, turn: 0 }));
  const lines = layout ? deckTopicLines(deck) : [boxes.map(({ x, y }): [number, number] => [x, y])];
  const view = layout ? deckCanvasView(deck) : { x: 2.7, y: 0, scale: 7 };
  const [w, h] = [view.scale * 16, view.scale * 9];
  return (
    <svg viewBox={`${view.x * 16 - w / 2} ${view.y * 9 - h / 2} ${w} ${h}`} className="aspect-video w-full rounded bg-muted text-muted-foreground" aria-hidden>
      {lines.map((line, index) => (
        <polyline key={index} points={line.map(([x, y]) => `${x * 16},${y * 9}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={w / 160} />
      ))}
      {boxes.map(({ x, y, scale, turn }, index) => (
        <rect key={index} x={(x - scale / 2) * 16} y={(y - scale / 2) * 9} width={scale * 16} height={scale * 9} rx={w / 100} transform={`rotate(${turn} ${x * 16} ${y * 9})`} className={index === 0 ? "fill-primary" : "fill-background"} stroke="currentColor" strokeWidth={w / 160} />
      ))}
    </svg>
  );
}

/** One path, or one of the ways to lay topics out (issue #859), each drawn. */
export function LayoutTiles({ value, onPick, topics = true }: { value: DeckCanvasLayout | null; onPick: (layout: DeckCanvasLayout | null) => void; /** Whether there are topics to lay out: without, only the path. */ topics?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label={t("slidesApp.canvas.layout")}>
      {[null, ...DECK_CANVAS_LAYOUTS].map((layout) => (
        <button
          key={layout ?? "path"}
          type="button"
          disabled={!!layout && !topics}
          title={t(`slidesApp.canvas.layoutHints.${layout ?? "path"}`)}
          aria-pressed={value === layout}
          onClick={() => onPick(layout)}
          className={cn("flex flex-col gap-1 rounded-md border p-1.5 text-left text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", value === layout && "border-primary ring-1 ring-primary")}
          data-testid={`layout-${layout ?? "path"}`}
        >
          <LayoutDrawing layout={layout} />
          <span className="font-medium">{t(`slidesApp.canvas.layouts.${layout ?? "path"}`)}</span>
        </button>
      ))}
    </div>
  );
}

/** How the canvas is laid out, chosen from drawings. It asks first when something was placed by hand: those places go. */
export function LayoutButton({ layout, sections, placed, onLay }: { layout: DeckCanvasLayout | null; sections: boolean; placed: boolean; onLay: (layout: DeckCanvasLayout | null) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<DeckCanvasLayout | "path" | null>(null);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setAsking(null);
      }}
    >
      <PopoverTrigger render={<Button size="sm" variant="outline" data-testid="canvas-layout" />}>
        <LayoutDashboard />
        {t("slidesApp.canvas.layout")}
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="flex w-[min(36rem,calc(100vw-2rem))] flex-col gap-3 text-sm">
        <LayoutTiles
          value={asking ? (asking === "path" ? null : asking) : layout}
          topics={sections}
          onPick={(next) => {
            if (placed) setAsking(next ?? "path");
            else onLay(next);
          }}
        />
        {!sections ? <p className="text-muted-foreground">{t("slidesApp.canvas.needsSections")}</p> : null}
        {asking ? (
          <div className="flex items-center gap-3">
            <p className="flex-1">{t("slidesApp.canvas.placedGo")}</p>
            <Button
              size="sm"
              onClick={() => {
                setAsking(null);
                onLay(asking === "path" ? null : asking);
              }}
              data-testid="canvas-lay-out"
            >
              {t("slidesApp.canvas.layOut")}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/** What each light looks like, from its first topic to its last. */
const LIGHT_LOOKS: Record<DeckLight, string> = {
  bright: "#f4f4f1",
  dark: "#1c202a",
  dusk: "linear-gradient(90deg, #f4f4f1, #d6dddd 25%, #1c202a 50%, #d6dddd 75%, #f4f4f1)",
};

/** The three lights to choose from (issue #859). */
export function LightChoices({ value, onPick }: { value?: DeckLight; onPick: (light: DeckLight) => void }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("slidesApp.canvas.light")}>
      {DECK_LIGHTS.map((light) => (
        <button key={light} type="button" onClick={() => onPick(light)} aria-pressed={value === undefined ? undefined : value === light} className={cn("flex flex-col gap-1 rounded-md border p-1.5 text-left text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", value === light && "border-primary ring-1 ring-primary")} data-testid={`light-${light}`}>
          <span className="h-8 w-full rounded border" style={{ background: LIGHT_LOOKS[light] }} />
          <span className="font-medium">{t(`slidesApp.canvas.lights.${light}`)}</span>
        </button>
      ))}
    </div>
  );
}

/** What's behind the whole canvas: a light, a colour or a picture, put behind every slide at once. */
export function LightButton({ color, onLight, onBackground, onPicture }: { /** Behind the first slide now. */ color: string; onLight: (light: DeckLight) => void; onBackground: (background: DeckBackground, gesture?: string) => void; onPicture: (file: File) => Promise<string | null> }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  return (
    <Popover>
      <PopoverTrigger render={<Button size="sm" variant="outline" data-testid="canvas-light" />}>
        <SunMoon />
        {t("slidesApp.canvas.light")}
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-3 text-sm">
        <LightChoices onPick={onLight} />
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex flex-1 items-center gap-1.5">
            <ColorInput value={/^#[0-9a-f]{6}$/i.test(color) ? color : "#1c202a"} onChange={(next) => onBackground({ color: next, fit: "cover" }, "canvas-background")} testId="canvas-background-color" />
            {t("slidesApp.canvas.oneColor")}
          </label>
          <Button size="sm" variant="outline" onClick={() => input.current?.click()} data-testid="canvas-background-picture">
            {t("slidesApp.choosePicture")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("slidesApp.canvas.lightHint")}</p>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const [file] = event.target.files ?? [];
            event.target.value = "";
            if (file) void onPicture(file).then((id) => (id ? onBackground({ color: "#000000", file: id, kind: "picture", fit: "cover" }) : undefined));
          }}
          data-testid="canvas-background-file"
        />
      </PopoverContent>
    </Popover>
  );
}
