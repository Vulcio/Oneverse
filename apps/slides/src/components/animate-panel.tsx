import {
  deckArrivalWait,
  DECK_EFFECTS,
  DECK_FLIGHTS,
  DECK_FLIGHT_SHAPES,
  deckAddAnimation,
  deckAnimationElements,
  deckCanBounce,
  deckChangeAnimation,
  deckCounts,
  deckMoveAnimation,
  deckNewAnimation,
  deckRemoveAnimation,
  deckSlideBuild,
  deckTidyAnimations,
  deckWithEffect,
  type DeckAnimation,
  type DeckAnimationKind,
  type DeckDirection,
  type DeckDocument,
  type DeckEffect,
  type DeckElement,
  type DeckSlide,
  type DeckTransition,
} from "@oneverse/core";
import { DeckSlideView, type DeckLook } from "@oneverse/screen/components/deck-slide";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Clock, Equal, GripVertical, MousePointerClick, Play, Plus, Repeat, Square, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { CANVAS_SECONDS } from "./canvas-editor";
import { layerName } from "./editor-panels";
import { groupText } from "@oneverse/ui/lib/texts";

/**
 * The Animate tab (issue #652, beside Design as in Figma Slides): the
 * slide's transition and its animations in order when nothing is chosen;
 * the chosen element's (or group's) animations when one is. Simple gives a
 * speed, Advanced the seconds.
 */

const TRANSITIONS = ["none", "fade", "push", "wipe", "cover", "uncover", "zoom", "dissolve", "morph", "canvas"] as const;
const DIRECTED_TRANSITIONS = new Set(["push", "wipe", "cover", "uncover"]);
const DIRECTED_EFFECTS = new Set<DeckEffect>(["fly", "float", "wipe"]);
/** Simple's speeds, in seconds: a transition's, and a flight's over the canvas; an animation's go by how long its effect usually lasts. */
type Speed = "slow" | "medium" | "fast";
type Speeds = Record<Speed, number>;
const TRANSITION_SPEEDS: Speeds = { slow: 1.2, medium: 0.7, fast: 0.4 };
const CANVAS_SPEEDS: Speeds = { slow: 2.4, medium: CANVAS_SECONDS, fast: 1 };
const speedsOf = ({ target, kind, effect }: DeckAnimation): Speeds => {
  const usual = deckNewAnimation(target, kind, effect).duration;
  return { slow: usual * 2, medium: usual, fast: usual / 2 };
};
const nearest = <T extends string>(value: number, of: Record<T, number>): T => (Object.entries(of) as [T, number][]).reduce((best, one) => (Math.abs(one[1] - value) < Math.abs(best[1] - value) ? one : best))[0];
/** How far a loop goes, and how near an element is (issue #862). */
const STRENGTHS = { gentle: 0.5, medium: 1, strong: 2 } as const;
const DEPTHS = { far: -0.6, level: 0, near: 0.6 } as const;
/** The shortest an animation that bounces is when it starts to: time to go past its place and settle. */
const BOUNCE_SECONDS = 0.9;
const DIRECTIONS: { id: DeckDirection; icon: ReactNode }[] = [
  { id: "left", icon: <ArrowRight /> },
  { id: "right", icon: <ArrowLeft /> },
  { id: "up", icon: <ArrowDown /> },
  { id: "down", icon: <ArrowUp /> },
];
const ANIMATION_DRAG = "application/x-oneverse-animation";

/** What an animation's target is called: its element's name, or the group's first element's. */
function targetName(slide: DeckSlide, target: string, kind: (key: string) => string): string {
  const elements = deckAnimationElements(slide, target);
  if (elements.length === 0) return "";
  return elements.length > 1 ? `${kind("group")} · ${layerName(elements[0]!, kind)}` : layerName(elements[0]!, kind);
}

/** What on a slide can be pressed to start an animation: its groups, and what's in none; what already does something else when pressed left out. */
const pressable = (slide: DeckSlide): string[] => [...new Set(slide.elements.filter((element) => !element.goTo && element.kind !== "html").map((element) => element.group ?? element.id))];

/** The chosen element's or group's id, as an animation targets it; null when the choice is anything else. */
export function animationTarget(slide: DeckSlide, selection: string[]): string | null {
  if (selection.length === 1) return selection[0]!;
  const groups = new Set(slide.elements.filter((element) => selection.includes(element.id)).map((element) => element.group));
  const group = groups.size === 1 ? [...groups][0] : undefined;
  return group && deckAnimationElements(slide, group).length === selection.length ? group : null;
}

export function AnimatePanel({
  deck,
  slide,
  selection,
  advanced,
  editable,
  onChange,
  onAllSlides,
  onSelect,
  onPreview,
  onCanvas,
  className,
}: {
  deck: Pick<DeckDocument, "size">;
  slide: DeckSlide;
  selection: string[];
  advanced: boolean;
  editable: boolean;
  onChange: (edit: (slide: DeckSlide) => DeckSlide, gesture?: string) => void;
  /** Every slide given this one's transition. */
  onAllSlides: (transition: DeckTransition | undefined) => void;
  onSelect: (ids: string[]) => void;
  /** Play the slide (null), or one animation on it, on the stage. */
  onPreview: (preview: DeckPreview | null) => void;
  /** Show where the slides are on the deck's canvas (issue #831). */
  onCanvas: () => void;
  className?: string;
}) {
  const target = selection.length ? animationTarget(slide, selection) : null;
  return (
    <div className={cn("flex flex-col overflow-y-auto", className)} data-testid="animate-panel" data-mode={advanced ? "advanced" : "simple"}>
      {selection.length === 0 ? (
        <>
          <TransitionSection slide={slide} advanced={advanced} editable={editable} onChange={onChange} onAllSlides={onAllSlides} onCanvas={onCanvas} />
          <OrderSection slide={slide} editable={editable} onChange={onChange} onSelect={onSelect} onPreview={onPreview} />
        </>
      ) : target ? (
        <ElementSection key={target} deck={deck} slide={slide} target={target} advanced={advanced} editable={editable} onChange={onChange} onPreview={onPreview} />
      ) : (
        <ChooseOne />
      )}
      {selection.length ? <DepthSection slide={slide} selection={selection} editable={editable} onChange={onChange} /> : null}
    </div>
  );
}

/** How near the chosen elements are as the view flies to the slide and away (issue #862). */
function DepthSection({ slide, selection, editable, onChange }: { slide: DeckSlide; selection: string[]; editable: boolean; onChange: (edit: (slide: DeckSlide) => DeckSlide) => void }) {
  const { t } = useTranslation();
  const chosen = slide.elements.filter((element) => selection.includes(element.id));
  const set = (depth: number) =>
    onChange((current) => ({ ...current, elements: current.elements.map((element) => (selection.includes(element.id) ? clean({ ...element, depth: depth || undefined }) : element)) }));
  return (
    <Section title={t("slidesApp.animate.depth.title")} testId="depth-section">
      <Segments options={(["far", "level", "near"] as const).map((id) => ({ id, label: t(`slidesApp.animate.depth.${id}`) }))} value={nearest(chosen[0]?.depth ?? 0, DEPTHS)} label={t("slidesApp.animate.depth.label")} disabled={!editable} onChange={(depth) => set(DEPTHS[depth])} testId="depth" />
      <p className="text-xs text-muted-foreground">{t("slidesApp.animate.depth.hint")}</p>
    </Section>
  );
}

function ChooseOne() {
  const { t } = useTranslation();
  return <p className="p-4 text-sm text-muted-foreground" data-testid="animate-choose-one">{t("slidesApp.animate.chooseOne")}</p>;
}

function Section({ title, action, children, testId }: { title: string; action?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-3 border-b p-4" data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Chip({ label, on, disabled, title, onClick, onPoint, testId }: { label: string; on: boolean; disabled?: boolean; title?: string; onClick: () => void; onPoint?: (pointing: boolean) => void; testId: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-pressed={on}
      onClick={onClick}
      onPointerEnter={() => onPoint?.(true)}
      onPointerLeave={() => onPoint?.(false)}
      className={cn("truncate rounded-md bg-muted/60 px-1 py-2 text-[11px] font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", on && "bg-primary/10 text-foreground ring-1 ring-primary")}
      data-testid={testId}
    >
      {label}
    </button>
  );
}

function Segments<T extends string>({ options, value, label, onChange, disabled, testId }: { options: { id: T; label: string }[]; value: T | null; label: string; onChange: (value: T) => void; disabled?: boolean; testId: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={disabled}
            aria-pressed={value === option.id}
            onClick={() => onChange(option.id)}
            className={cn("flex-1 rounded-md px-1 py-1 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring", value === option.id && "bg-background text-foreground shadow-sm")}
            data-testid={`${testId}-${option.id}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Directions({ label, value, disabled, onChange, testId }: { label: string; value: DeckDirection; disabled?: boolean; onChange: (direction: DeckDirection) => void; testId: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex gap-1">
        {DIRECTIONS.map((one) => (
          <Button key={one.id} size="icon" className="size-8" variant={value === one.id ? "default" : "secondary"} disabled={disabled} aria-pressed={value === one.id} aria-label={t(`slidesApp.animate.directions.${one.id}`)} title={t(`slidesApp.animate.directions.${one.id}`)} onClick={() => onChange(one.id)} data-testid={`${testId}-${one.id}`}>
            {one.icon}
          </Button>
        ))}
      </div>
    </div>
  );
}

function Seconds({ label, value, min = 0, max, step = 0.1, disabled, onChange, testId }: { label: string; value: number; min?: number; max: number; step?: number; disabled?: boolean; onChange: (value: number) => void; testId: string }) {
  return (
    <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input
        type="number"
        className="h-8"
        step={step}
        min={min}
        max={max}
        disabled={disabled}
        value={Math.round(value * 100) / 100}
        onChange={(event) => {
          const number = Number(event.target.value);
          if (event.target.value !== "" && Number.isFinite(number)) onChange(Math.min(max, Math.max(min, number)));
        }}
        data-testid={testId}
      />
    </label>
  );
}

function TransitionSection({ slide, advanced, editable, onChange, onAllSlides, onCanvas }: { slide: DeckSlide; advanced: boolean; editable: boolean; onChange: (edit: (slide: DeckSlide) => DeckSlide, gesture?: string) => void; onAllSlides: (transition: DeckTransition | undefined) => void; onCanvas: () => void }) {
  const { t } = useTranslation();
  const transition = slide.transition;
  const effect = transition?.effect ?? "none";
  const speeds = effect === "canvas" ? CANVAS_SPEEDS : TRANSITION_SPEEDS;
  const set = (next: Partial<DeckTransition> | null, gesture?: string) =>
    onChange((current) => {
      const copy = { ...current };
      if (next === null) delete copy.transition;
      else copy.transition = { effect: "fade", duration: 0.7, ...current.transition, ...next };
      // How it flies is the canvas's only; Glide is what's left out.
      if (copy.transition && (copy.transition.effect !== "canvas" || copy.transition.flight === "glide")) delete copy.transition.flight;
      for (const own of ["curve", "lean"] as const) if (copy.transition && (copy.transition.effect !== "canvas" || copy.transition[own] === undefined)) delete copy.transition[own];
      if (copy.transition && !copy.transition.overlap) delete copy.transition.overlap;
      return copy;
    }, gesture);
  return (
    <Section
      title={t("slidesApp.animate.transition.title")}
      testId="transition-section"
      action={
        editable ? (
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => onAllSlides(transition)} data-testid="transition-all">
            {t("slidesApp.animate.transition.all")}
          </Button>
        ) : null
      }
    >
      <div className="grid grid-cols-4 gap-1.5">
        {TRANSITIONS.map((one) => (
          <Chip key={one} label={t(`slidesApp.animate.transition.effects.${one}`)} on={effect === one} disabled={!editable} onClick={() => set(one === "none" ? null : { effect: one, ...((one === "canvas") !== (effect === "canvas") && { duration: (one === "canvas" ? CANVAS_SPEEDS : TRANSITION_SPEEDS).medium }) })} testId={`transition-${one}`} />
        ))}
      </div>
      {transition?.effect === "morph" ? (
        <p className="text-xs text-muted-foreground" data-testid="morph-hint">
          {t("slidesApp.animate.transition.morphHint")}
        </p>
      ) : null}
      {transition?.effect === "canvas" ? (
        <div className="flex flex-col items-start gap-2" data-testid="canvas-hint">
          <p className="text-xs text-muted-foreground">{t("slidesApp.animate.transition.canvasHint")}</p>
          <Button size="sm" variant="outline" className="h-7 px-2" onClick={onCanvas} data-testid="canvas-open">
            {t("slidesApp.canvas.open")}
          </Button>
          <div className="w-full">
            <Segments options={DECK_FLIGHTS.map((id) => ({ id, label: t(`slidesApp.animate.flights.${id}`) }))} value={transition.curve === undefined && transition.lean === undefined ? (transition.flight ?? "glide") : null} label={t("slidesApp.animate.flight")} disabled={!editable} onChange={(flight) => set({ flight, curve: undefined, lean: undefined })} testId="transition-flight" />
          </div>
          {advanced ? (
            <div className="flex w-full gap-2">
              <Seconds label={t("slidesApp.animate.flightCurve")} value={transition.curve ?? DECK_FLIGHT_SHAPES[transition.flight ?? "glide"].curve} min={0.3} max={3} disabled={!editable} onChange={(curve) => set({ curve }, `transition-curve-${slide.id}`)} testId="transition-curve" />
              <Seconds label={t("slidesApp.animate.flightLean")} value={transition.lean ?? DECK_FLIGHT_SHAPES[transition.flight ?? "glide"].lean} min={-45} max={45} step={1} disabled={!editable} onChange={(lean) => set({ lean }, `transition-lean-${slide.id}`)} testId="transition-lean" />
            </div>
          ) : null}
        </div>
      ) : null}
      {transition && DIRECTED_TRANSITIONS.has(transition.effect) ? <Directions label={t("slidesApp.animate.from")} value={transition.direction ?? "right"} disabled={!editable} onChange={(direction) => set({ direction })} testId="transition-from" /> : null}
      {transition && transition.effect !== "none" ? (
        advanced ? (
          <Seconds label={t("slidesApp.animate.duration")} value={transition.duration} max={10} disabled={!editable} onChange={(duration) => set({ duration }, `transition-duration-${slide.id}`)} testId="transition-duration" />
        ) : (
          <Segments options={(["slow", "medium", "fast"] as const).map((id) => ({ id, label: t(`slidesApp.animate.speeds.${id}`) }))} value={nearest(transition.duration, speeds)} label={t("slidesApp.animate.speed")} disabled={!editable} onChange={(speed) => set({ duration: speeds[speed] })} testId="transition-speed" />
        )
      ) : null}
      {transition && transition.effect !== "none" && slide.animations?.length ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={!!transition.overlap} disabled={!editable} onChange={(event) => set({ overlap: event.target.checked || undefined })} data-testid="transition-overlap" />
          {t("slidesApp.animate.transition.overlap")}
        </label>
      ) : null}
      {/* Moving on by itself (PowerPoint's "After"), counted from the slide's last click. */}
      <Segments
        options={(["click", "after"] as const).map((id) => ({ id, label: t(`slidesApp.animate.advance.${id}`) }))}
        value={typeof slide.seconds === "number" ? "after" : "click"}
        label={t("slidesApp.animate.advance.title")}
        disabled={!editable}
        onChange={(mode) => onChange((current) => ({ ...current, seconds: mode === "click" ? null : (current.seconds ?? 5) }))}
        testId="advance-mode"
      />
      {typeof slide.seconds === "number" ? <Seconds label={t("slidesApp.animate.advance.seconds")} value={slide.seconds} max={3600} disabled={!editable} onChange={(seconds) => onChange((current) => ({ ...current, seconds }), `advance-${slide.id}`)} testId="advance-seconds" /> : null}
    </Section>
  );
}

/** The badge an animation shows in a list: its click's number, or how it follows the one before. */
/** The click each animation plays on, "1–3" for one a paragraph at a time. */
function clicksOf(build: ReturnType<typeof deckSlideBuild>): Map<string, string> {
  const steps = new Map<string, number[]>();
  for (const one of build.scheduled) if (!one.press) steps.set(one.animation.id, [...(steps.get(one.animation.id) ?? []), one.step]);
  return new Map([...steps].map(([id, all]) => [id, Math.min(...all) === Math.max(...all) ? String(all[0]) : `${Math.min(...all)}–${Math.max(...all)}`]));
}

function StartBadge({ animation, step }: { animation: DeckAnimation; step: string | undefined }) {
  const { t } = useTranslation();
  if (animation.kind === "loop")
    return (
      <span className="grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-3.5" title={t("slidesApp.animate.kinds.loop")}>
        <Repeat />
      </span>
    );
  if (animation.start === "click" && animation.press)
    return (
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground [&_svg]:size-3" title={t("slidesApp.animate.press.label")} data-testid="animation-pressed">
        <MousePointerClick />
      </span>
    );
  if (animation.start === "click") return <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground tabular-nums">{step}</span>;
  return (
    <span className="grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-3.5" title={t(`slidesApp.animate.starts.${animation.start}`)}>
      {animation.start === "with" ? <Equal /> : <Clock />}
    </span>
  );
}

function OrderSection({ slide, editable, onChange, onSelect, onPreview }: { slide: DeckSlide; editable: boolean; onChange: (edit: (slide: DeckSlide) => DeckSlide) => void; onSelect: (ids: string[]) => void; onPreview: (preview: DeckPreview | null) => void }) {
  const { t } = useTranslation();
  const kind = (key: string) => groupText(t, "slidesApp.kind", key);
  const tidy = deckTidyAnimations(slide);
  const animations = tidy.animations ?? [];
  const build = useMemo(() => deckSlideBuild(tidy), [tidy]);
  const stepOf = clicksOf(build);
  const [over, setOver] = useState<string | null>(null);
  const drop = (event: DragEvent, before: string | null) => {
    const id = event.dataTransfer.getData(ANIMATION_DRAG);
    setOver(null);
    if (!id) return;
    event.preventDefault();
    onChange((current) => deckMoveAnimation(deckTidyAnimations(current), id, before));
  };
  return (
    <Section
      title={t("slidesApp.animate.list.title")}
      testId="animation-order"
      action={
        <Button size="sm" variant="outline" className="h-7 px-2" disabled={animations.length === 0 && !slide.transition} onClick={() => onPreview({ slide: tidy })} data-testid="animate-preview">
          <Play />
          {t("slidesApp.animate.preview")}
        </Button>
      }
    >
      {animations.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("slidesApp.animate.list.none")}</p>
      ) : (
        <ol className="flex flex-col gap-0.5" onDragOver={(event) => event.dataTransfer.types.includes(ANIMATION_DRAG) && event.preventDefault()} onDrop={(event) => drop(event, null)}>
          {animations.map((animation) => (
            <li
              key={animation.id}
              draggable={editable}
              onDragStart={(event) => {
                event.dataTransfer.setData(ANIMATION_DRAG, animation.id);
                event.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(ANIMATION_DRAG)) return;
                event.preventDefault();
                setOver(animation.id);
              }}
              onDragLeave={() => setOver((now) => (now === animation.id ? null : now))}
              onDrop={(event) => {
                event.stopPropagation();
                drop(event, animation.id);
              }}
              className={cn("flex items-center gap-1.5 rounded-md py-1 pr-1 pl-0.5", animation.start !== "click" && "pl-3", over === animation.id && "shadow-[inset_0_2px_0_var(--color-primary)]")}
              data-testid="animation-row"
              data-animation-id={animation.id}
            >
              {editable ? <GripVertical className="size-3.5 shrink-0 cursor-grab text-muted-foreground/60" aria-label={t("slidesApp.animate.drag")} /> : null}
              <StartBadge animation={animation} step={stepOf.get(animation.id)} />
              <button type="button" className="flex min-w-0 flex-1 flex-col rounded px-1 text-left hover:bg-muted" onClick={() => onSelect(deckAnimationElements(slide, animation.target).map((element) => element.id))} data-testid="animation-row-choose">
                <span className="truncate text-xs font-medium">{targetName(slide, animation.target, kind)}</span>
                <span className="truncate text-[11px] text-muted-foreground">{groupText(t, `slidesApp.animate.effects.${animation.kind}`, animation.effect)}</span>
              </button>
              {editable ? (
                <Button size="icon" className="size-7" variant="ghost" aria-label={t("slidesApp.animate.remove")} onClick={() => onChange((current) => deckRemoveAnimation(current, animation.id))} data-testid="animation-row-remove">
                  <X />
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {animations.length ? <p className="text-xs text-muted-foreground" data-testid="animation-clicks">{`${t("slidesApp.animate.list.clicks", { count: build.steps - 1 })}. ${t("slidesApp.animate.list.hint")}`}</p> : null}
    </Section>
  );
}

/** What the stage plays: the slide, or one animation on it (`only`). */
export interface DeckPreview {
  slide: DeckSlide;
  only?: string;
}

function ElementSection({ slide, target, advanced, editable, onChange, onPreview }: { deck: Pick<DeckDocument, "size">; slide: DeckSlide; target: string; advanced: boolean; editable: boolean; onChange: (edit: (slide: DeckSlide) => DeckSlide, gesture?: string) => void; onPreview: (preview: DeckPreview | null) => void }) {
  const { t } = useTranslation();
  const kind = (key: string) => groupText(t, "slidesApp.kind", key);
  const own = (slide.animations ?? []).filter((animation) => animation.target === target);
  const [current, setCurrent] = useState<string | null>(own[0]?.id ?? null);
  const [menu, setMenu] = useState(false);
  const animation = own.find((one) => one.id === current) ?? own[0];
  const build = useMemo(() => deckSlideBuild(slide), [slide]);
  const stepOf = clicksOf(build);
  const elements = deckAnimationElements(slide, target);
  const text = elements.length === 1 && elements[0]!.kind === "text" ? (elements[0] as Extract<DeckElement, { kind: "text" }>) : null;
  // Counting up needs a number to count to.
  const effectsOf = (kindOf: DeckAnimationKind): readonly DeckEffect[] => DECK_EFFECTS[kindOf].filter((effect) => effect !== "count" || elements.some(deckCounts) || animation?.effect === "count");
  const paragraphs = text ? text.paragraphs.filter((paragraph) => paragraph.runs.some((run) => run.text.trim())).length : 0;

  /** One animation played on the stage, by itself, as it comes in. */
  const preview = (one: DeckAnimation | null) => onPreview(one ? { slide: { ...slide, transition: undefined, animations: [{ ...one, start: "after", delay: 0 }] }, only: one.id } : null);
  const change = (edit: (animation: DeckAnimation) => DeckAnimation, gesture?: string) => {
    if (!animation) return;
    onChange((current) => deckChangeAnimation(current, animation.id, edit), gesture);
  };
  const add = (kindOf: DeckAnimationKind, effect: DeckEffect) => {
    const made = deckNewAnimation(target, kindOf, effect);
    onChange((current) => deckAddAnimation(deckTidyAnimations(current), made));
    setCurrent(made.id);
    setMenu(false);
    preview(made);
  };
  useEffect(() => () => onPreview(null), []);

  return (
    <>
      <Section
        title={targetName(slide, target, kind)}
        testId="element-animations"
        action={
          editable ? (
            <Popover open={menu} onOpenChange={setMenu}>
              <PopoverTrigger render={<Button size="sm" className="h-7 px-2" data-testid="animation-add" />}>
                <Plus />
                {t("slidesApp.animate.add")}
              </PopoverTrigger>
              <PopoverContent side="left" align="start" className="grid w-[26rem] grid-cols-2 gap-3 p-3" data-testid="animation-menu">
                {(Object.keys(DECK_EFFECTS) as DeckAnimationKind[]).map((kindOf) => (
                  <div key={kindOf} className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t(`slidesApp.animate.kinds.${kindOf}`)}</span>
                    <div className="grid grid-cols-2 gap-1">
                      {effectsOf(kindOf).map((effect) => (
                        <Chip
                          key={effect}
                          label={groupText(t, `slidesApp.animate.effects.${kindOf}`, effect)}
                          on={false}
                          onClick={() => add(kindOf, effect)}
                          onPoint={(pointing) => preview(pointing ? deckNewAnimation(target, kindOf, effect) : null)}
                          testId={`animation-add-${kindOf}-${effect}`}
                        />
                      ))}
                    </div>
                  </div>
                ))}
                <p className="col-span-2 text-xs text-muted-foreground">{t("slidesApp.animate.menuHint")}</p>
              </PopoverContent>
            </Popover>
          ) : null
        }
      >
        {own.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("slidesApp.animate.none")}</p>
        ) : (
          <ol className="flex flex-col gap-0.5">
            {own.map((one) => (
              <li key={one.id}>
                <button type="button" aria-pressed={one.id === animation?.id} onClick={() => setCurrent(one.id)} className={cn("flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted", one.id === animation?.id && "bg-primary/10 ring-1 ring-primary/40")} data-testid="element-animation" data-animation-id={one.id}>
                  <StartBadge animation={one} step={stepOf.get(one.id)} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-xs font-medium">{t(`slidesApp.animate.kinds.${one.kind}`)}</span>
                    <span className="truncate text-[11px] text-muted-foreground">{groupText(t, `slidesApp.animate.effects.${one.kind}`, one.effect)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </Section>
      {animation ? (
        <Section
          title={t(`slidesApp.animate.kinds.${animation.kind}`)}
          testId="animation-detail"
          action={
            editable ? (
              <span className="flex gap-1">
                <Button size="icon" className="size-7" variant="ghost" aria-label={t("slidesApp.animate.preview")} title={t("slidesApp.animate.preview")} onClick={() => preview(animation)} data-testid="animation-play">
                  <Play />
                </Button>
                <Button size="icon" className="size-7" variant="ghost" aria-label={t("slidesApp.animate.remove")} title={t("slidesApp.animate.remove")} onClick={() => onChange((current) => deckRemoveAnimation(current, animation.id))} data-testid="animation-remove">
                  <Trash2 />
                </Button>
              </span>
            ) : null
          }
        >
          <div className="grid grid-cols-4 gap-1">
            {effectsOf(animation.kind).map((effect) => (
              <Chip
                key={effect}
                label={groupText(t, `slidesApp.animate.effects.${animation.kind}`, effect)}
                on={animation.effect === effect}
                disabled={!editable}
                onClick={() => {
                  change((current) => deckWithEffect(current, effect));
                  preview(deckWithEffect(animation, effect));
                }}
                testId={`animation-effect-${effect}`}
              />
            ))}
          </div>
          {DIRECTED_EFFECTS.has(animation.effect) && animation.kind !== "loop" ? (
            <Directions
              label={t(animation.kind === "exit" ? "slidesApp.animate.to" : "slidesApp.animate.from")}
              value={animation.direction ?? (animation.effect === "wipe" ? "left" : animation.effect === "float" ? "down" : "down")}
              disabled={!editable}
              onChange={(direction) => {
                change((current) => ({ ...current, direction }));
                preview({ ...animation, direction });
              }}
              testId="animation-from"
            />
          ) : null}
          {animation.kind === "path" ? (
            <div className="flex gap-2">
              <Seconds label={t("slidesApp.animate.across")} value={animation.to?.[0] ?? 0} max={100000} disabled={!editable} onChange={(x) => change((current) => ({ ...current, to: [x, current.to?.[1] ?? 0] }), `path-x-${animation.id}`)} testId="animation-path-x" />
              <Seconds label={t("slidesApp.animate.down")} value={animation.to?.[1] ?? 0} max={100000} disabled={!editable} onChange={(y) => change((current) => ({ ...current, to: [current.to?.[0] ?? 0, y] }), `path-y-${animation.id}`)} testId="animation-path-y" />
            </div>
          ) : null}
          {animation.kind === "loop" && animation.effect !== "spin" ? (
            <Segments
              options={(["gentle", "medium", "strong"] as const).map((id) => ({ id, label: t(`slidesApp.animate.strengths.${id}`) }))}
              value={nearest(animation.amount ?? 1, STRENGTHS)}
              label={t("slidesApp.animate.strength")}
              disabled={!editable}
              onChange={(strength) => {
                const amount = strength === "medium" ? undefined : STRENGTHS[strength];
                change((current) => clean({ ...current, amount }));
                preview(clean({ ...animation, amount }));
              }}
              testId="animation-strength"
            />
          ) : null}
          {animation.effect === "count" ? <Seconds label={t("slidesApp.animate.countFrom")} value={animation.amount ?? 0} max={3600} disabled={!editable} onChange={(from) => change((current) => clean({ ...current, amount: from || undefined }), `count-${animation.id}`)} testId="animation-count-from" /> : null}
          <Segments options={(["click", "with", "after"] as const).map((id) => ({ id, label: t(`slidesApp.animate.starts.${id}`) }))} value={animation.start} label={t("slidesApp.animate.start")} disabled={!editable} onChange={(start) => change((current) => clean({ ...current, start, press: start === "click" ? current.press : undefined }))} testId="animation-start" />
          {animation.start === "click" ? (
            <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
              {t("slidesApp.animate.press.label")}
              <NativeSelect value={animation.press ?? ""} disabled={!editable} onChange={(event) => change((current) => clean({ ...current, press: event.target.value || undefined }))} data-testid="animation-press">
                <option value="">{t("slidesApp.animate.press.anywhere")}</option>
                {pressable(slide).map((id) => (
                  <option key={id} value={id}>
                    {targetName(slide, id, kind)}
                  </option>
                ))}
              </NativeSelect>
              {animation.press ? t("slidesApp.animate.press.hint") : null}
            </label>
          ) : null}
          {advanced ? (
            <div className="flex gap-2">
              <Seconds label={t("slidesApp.animate.delay")} value={animation.delay} max={60} disabled={!editable} onChange={(delay) => change((current) => ({ ...current, delay }), `delay-${animation.id}`)} testId="animation-delay" />
              <Seconds label={t(animation.kind === "loop" ? "slidesApp.animate.round" : "slidesApp.animate.duration")} value={animation.duration} max={60} disabled={!editable} onChange={(duration) => change((current) => ({ ...current, duration }), `duration-${animation.id}`)} testId="animation-duration" />
            </div>
          ) : (
            <Segments options={(["slow", "medium", "fast"] as const).map((id) => ({ id, label: t(`slidesApp.animate.speeds.${id}`) }))} value={nearest(animation.duration, speedsOf(animation))} label={t("slidesApp.animate.speed")} disabled={!editable} onChange={(speed) => change((current) => ({ ...current, duration: speedsOf(current)[speed] }))} testId="animation-speed" />
          )}
          {deckCanBounce(animation) ? (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={!!animation.bounce}
                disabled={!editable}
                onChange={(event) => {
                  const bounce = event.target.checked || undefined;
                  const next = (one: DeckAnimation) => clean({ ...one, bounce, duration: bounce ? Math.max(one.duration, BOUNCE_SECONDS) : one.duration });
                  change(next);
                  preview(next(animation));
                }}
                data-testid="animation-bounce"
              />
              {t("slidesApp.animate.bounce")}
            </label>
          ) : null}
          {paragraphs > 1 && !["path", "loop"].includes(animation.kind) && animation.effect !== "confetti" ? (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" className="size-4 accent-primary" checked={!!animation.byParagraph} disabled={!editable} onChange={(event) => change((current) => clean({ ...current, byParagraph: event.target.checked || undefined }))} data-testid="animation-by-paragraph" />
              {t("slidesApp.animate.byParagraph")}
            </label>
          ) : null}
        </Section>
      ) : null}
    </>
  );
}

function clean<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) as T;
}

/**
 * The slide played on the stage (Preview): its transition, then each click
 * after the one before has played; or one animation as it comes in. Gone
 * once it ends, or on a click.
 */
export function AnimationPreview({ deck, preview, before, look, onDone }: { deck: Pick<DeckDocument, "size" | "slides">; preview: DeckPreview; before?: DeckSlide | null; look: DeckLook; onDone: () => void }) {
  const { t } = useTranslation();
  const build = useMemo(() => deckSlideBuild(preview.slide), [preview.slide]);
  const [step, setStep] = useState(0);
  useEffect(() => setStep(0), [preview]);
  useEffect(() => {
    const ends = Math.max(0, ...build.scheduled.filter((one) => one.step === step).map((one) => (one.animation.kind !== "loop" ? one.end : preview.only ? Math.min(one.end, 6) : one.at)));
    const coming = step === 0 ? deckArrivalWait(preview.slide.transition) : 0;
    // The next click once this one's played, a beat after; the last one stays a moment longer.
    const timer = setTimeout(() => (step + 1 < build.steps ? setStep(step + 1) : onDone()), (coming + ends) * 1000 + (step + 1 < build.steps ? 500 : 1200));
    return () => clearTimeout(timer);
  }, [step, build, preview]);
  // A Morph or a flight over the canvas plays from the slide before, going out under it (issue #652).
  const effect = preview.slide.transition?.effect;
  const morph = (effect === "morph" || effect === "canvas") && before ? before : null;
  const [leaving, setLeaving] = useState(!!morph);
  useEffect(() => {
    setLeaving(!!morph);
    if (!morph) return;
    const timer = setTimeout(() => setLeaving(false), (preview.slide.transition?.duration ?? 0) * 1000 + 50);
    return () => clearTimeout(timer);
  }, [preview, morph]);
  const key = `${preview.only ?? "slide"}-${preview.slide.animations?.[0]?.effect ?? ""}-${preview.slide.animations?.[0]?.direction ?? ""}`;
  return (
    <button type="button" className="absolute inset-0 z-10 cursor-pointer overflow-hidden rounded-md bg-black" onClick={onDone} aria-label={t("slidesApp.animate.stop")} data-testid="animate-preview-stage" data-step={step}>
      {morph && leaving ? <DeckSlideView key={`${key}-out`} deck={deck} slide={morph} look={look} phase="out" transition={preview.slide.transition} morphWith={preview.slide} /> : null}
      <DeckSlideView key={key} deck={deck} slide={preview.slide} look={look} phase={preview.slide.transition ? "in" : "still"} transition={preview.slide.transition} morphWith={morph} step={step} animate wait={deckArrivalWait(preview.slide.transition) * 1000} />
      <span className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
        <Square className="size-3" />
        {t("slidesApp.animate.stop")}
      </span>
    </button>
  );
}

/** Where a slide's animated elements show their clicks on the stage: a badge each, its steps ("2 · 3"). */
export function animationBadges(slide: DeckSlide): { id: string; x: number; y: number; label: string }[] {
  const build = deckSlideBuild(slide);
  const steps = new Map<string, Set<number>>();
  for (const one of build.scheduled.filter((each) => each.animation.kind !== "loop" && !each.press)) for (const element of one.elements.slice(0, 1)) steps.set(element, (steps.get(element) ?? new Set()).add(one.step));
  return [...steps].flatMap(([id, set]) => {
    const element = slide.elements.find((one) => one.id === id);
    return element ? [{ id, x: element.x, y: element.y, label: [...set].join(" · ") }] : [];
  });
}
