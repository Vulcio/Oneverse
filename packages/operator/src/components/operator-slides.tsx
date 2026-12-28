import { autoProgress, formatTimer, newDeckSlide, type DeckSlide, deckGoTos, deckHtmlElement, deckQuizIds, deckSlideSection, passName, QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, quizAsks, quizQuestionNumber, quizStep, setItemDeck, stepSlide, type QuizClockRequest, type QuizRunView, type RenderedChart, type ScreenSlide, type SetItemDeck, type SongNote } from "@oneverse/core";
import type { TFunction } from "i18next";
import { ChevronLeft, ChevronRight, ListChecks, ListPlus, Lock, LockOpen, Map as MapIcon, Music, Pause, Play, RotateCcw, SlidersHorizontal, Timer, X } from "lucide-react";
import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Kbd } from "@oneverse/ui/components/kbd";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { useLive, useOperatorHost, type OperatorHostQuizRuns } from "../host";
import { useConsole, viewOf } from "../lib/console";
import {
  changeOperatorDisplay,
  OPERATOR_COLUMNS,
  OPERATOR_FONTS,
  OPERATOR_SECTION_COLORS,
  OPERATOR_SIZES,
  OPERATOR_TILES,
  resetOperatorDisplay,
  useOperatorDisplay,
  type OperatorDisplay,
} from "../lib/display-options";
import { useAutoHere } from "../lib/auto-here";
import { HtmlPanel, LinksPanel } from "./operator-html";
import { ProgressOutline } from "./progress-outline";
import { groupText } from "@oneverse/ui/lib/texts";

/** The slides' lettering (issue #358): the app's, a serif, a monospace, or a narrow one that fits more words to a tile. */
const FONT_FAMILY: Record<OperatorDisplay["font"], string> = {
  sans: "var(--font-sans)",
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", serif',
  mono: "var(--font-mono)",
  condensed: '"Roboto Condensed", "Arial Narrow", "Helvetica Neue Condensed", "Liberation Sans Narrow", sans-serif-condensed, sans-serif',
};
const TEXT_SIZE: Record<OperatorDisplay["size"], string> = { s: "text-xs", m: "text-sm", l: "text-base", xl: "text-lg" };
/** Simple's (issue #1025): read from a step away. */
const LARGE_TEXT_SIZE: Record<OperatorDisplay["size"], string> = { s: "text-sm", m: "text-[1.0625rem]", l: "text-xl", xl: "text-2xl" };
const TILE_HEIGHT: Record<OperatorDisplay["size"], string> = { s: "min-h-16", m: "min-h-24", l: "min-h-28", xl: "min-h-32" };

/** Draws the whole of a deck's canvas: an overview, in no deck. */
const WHOLE_CANVAS: DeckSlide = newDeckSlide({ overview: true, background: { color: "#1f2229", fit: "cover" } });

/** A deck of the set as the console draws its slides: the deck, and what a slide of it reacts to. */
const reactsTo = (deck: SetItemDeck, slide: DeckSlide) => slide.overview || deckGoTos(deck.document, slide).size > 0 || slide.elements.some((element) => element.kind === "html") || !!slide.animations?.some((animation) => animation.press);

/** The HTML presentation's page on the screens (issue #768), and what's done on it here; null when it's anything else. */
export function useHtmlHere() {
  const { copy, moves, pointing } = useConsole();
  const { present } = useOperatorHost();
  const { presenting, canPresent, item } = moves;
  const view = viewOf(copy, presenting?.itemId);
  const deck = view ? setItemDeck(view) : null;
  const shown = presenting && item ? item.slides[presenting.slide]?.deck : undefined;
  const slide = shown ? deck?.document.slides.find((one) => one.id === shown.slideId) : undefined;
  if (!presenting || !item || !deck || !shown || !slide || !deckHtmlElement(slide)) return null;
  return {
    deck,
    slide,
    step: shown.step ?? 0,
    presenting,
    canPresent,
    pointing,
    onPage: (page: number) => {
      const index = item.slides.findIndex((one) => one.deck?.slideId === slide.id && (one.deck?.step ?? 0) === page);
      if (index >= 0 && index !== presenting.slide) moves.put({ itemId: item.itemId, slide: index });
    },
    onPresent: present,
  };
}

/**
 * What's on the screens under the presenter's hand (issues #709, #768, #832,
 * #890, #1025): a quiz played now, an HTML presentation's page, a slide with
 * something on it to press, or one shown large to point at. Nothing for
 * anything else. Above its tiles on a wide console, above the list on a phone.
 */
export function LivePanels() {
  const { t } = useTranslation();
  const { copy, moves, quizRuns, pointing, pointOpen, onFull } = useConsole();
  const page = useHtmlHere();
  const { canOperate } = useLive();
  const { present, quizRuns: quizHost } = useOperatorHost();
  const { presenting, canPresent, item } = moves;
  const view = viewOf(copy, presenting?.itemId);
  const deck = view ? setItemDeck(view) : null;
  if (!presenting || !item || !deck) return null;
  const slides = item.slides;
  const here = presenting.slide;
  const next = stepSlide(slides, here, 1);
  const previous = stepSlide(slides, here, -1);
  const send = (slide: number) => moves.put({ itemId: item.itemId, slide });
  const slide = slides[here]?.deck ? deck.document.slides.find((one) => one.id === slides[here]!.deck!.slideId) : undefined;
  const pressed = slide && !page && ((pointOpen && pointing) || reactsTo(deck, slide)) ? slide : undefined;
  const from = slides.findIndex((one) => one.deck?.slideId === slide?.id);
  const runs = deckQuizIds(deck.document).flatMap((quizId) => (quizRuns[quizId] ? [quizRuns[quizId]] : []));
  return (
    <>
      {runs.map((run) => (
        <QuizPanel
          key={run.id}
          run={run}
          canRun={canOperate && !!quizHost}
          host={quizHost ?? null}
          nextLabel={next !== null ? quizStepLabel(deck, slides[next], t) : null}
          onBack={canPresent && previous !== null ? () => send(previous) : null}
          onNext={canPresent && next !== null ? () => send(next) : null}
          onEnd={() => (quizHost ? quizHost.move(run.id, { phase: "ended" }).then(() => undefined, () => undefined) : Promise.resolve())}
        />
      ))}
      {page ? (
        <HtmlPanel {...page} onFull={onFull} />
      ) : null}
      {pressed ? (
        <LinksPanel
          deck={deck}
          slide={pressed}
          step={slides[here]!.deck!.step ?? 0}
          steps={[from, from + slides.filter((one) => one.deck?.slideId === pressed.id).length - 1]}
          presenting={presenting}
          pointing={pointing}
          words={reactsTo(deck, pressed) ? undefined : t("screens.pointing.words")}
          onSlide={canPresent ? (slideId) => goToSlide(slides, slideId, send) : null}
          onPresent={canPresent ? present : null}
        />
      ) : null}
    </>
  );
}

function goToSlide(slides: ScreenSlide[], slideId: string, send: (slide: number) => void) {
  const index = slides.findIndex((one) => one.deck?.slideId === slideId);
  if (index >= 0) send(index);
}

/**
 * The slides of the item looked at, as tiles (issues #275, #358, #1025): the
 * one on the screens and the one after it picked out, a press sends one - or,
 * with Check first, looks at it. How they look is this device's Display
 * options. Advanced adds the section buttons and the notes: all, or those
 * written by people holding one of the team's positions.
 */
export function SlidesBoard() {
  const { t } = useTranslation();
  const { copy, items, itemId, moves, members, positions, quizRuns, unplanned } = useConsole();
  const display = useOperatorDisplay();
  const { advanced } = useConsole();
  const auto = useAutoHere();
  const { presenting, canPresent, forward, picked } = moves;
  const [notesOn, setNotesShown] = useState(false);
  const notesShown = advanced && notesOn;
  const [position, setPosition] = useState("");
  const [canvasShown, setCanvasShown] = useState(false);
  const view = viewOf(copy, itemId);
  const item = items.find((one) => one.itemId === itemId) ?? null;
  const viewDeck = view ? setItemDeck(view) : null;
  if (!view || !item || (!view.song && !view.text && !view.passage && !viewDeck)) return <p className="text-sm text-muted-foreground">{t("screens.operator.noSong")}</p>;
  const { chart, slides, sections } = item;
  const here = presenting?.itemId === item.itemId ? presenting.slide : null;
  const send = (slide: number) => moves.press({ itemId: item.itemId, slide });
  // The notes (issue #275): those on the song, filtered by their writers' team position.
  const holders = new Set(position ? members.filter((member) => member.positionIds?.includes(position)).map((member) => member.userId) : []);
  const notes = notesShown && view.song ? (copy.notes[view.song.id]?.notes ?? []).filter((note) => !note.resolved && (!position || holders.has(note.author.id))) : [];
  const notesFor = (passIndex: number): SongNote[] => {
    const pass = chart?.passes[passIndex];
    if (!pass) return [];
    return notes.filter((note) => note.anchor.kind !== "song" && ("passId" in note.anchor && note.anchor.passId ? note.anchor.passId === pass.id : "sectionId" in note.anchor && note.anchor.sectionId === pass.section.id));
  };
  const songNotes = notes.filter((note) => note.anchor.kind === "song");
  // Each pass's slides together (grouped), or one run of tiles.
  const groups: { passIndex: number; from: number; to: number }[] = [];
  slides.forEach((slide, index) => {
    const last = groups[groups.length - 1];
    if (display.grouped && last && slides[index - 1]!.passIndex === slide.passIndex) last.to = index + 1;
    else if (display.grouped || !last) groups.push({ passIndex: slide.passIndex, from: index, to: index + 1 });
    else last.to = index + 1;
  });
  // The whole canvas (issue #831), for a deck whose view flies over it: a slide pressed is flown to.
  const flies = !!viewDeck && viewDeck.document.slides.some((one) => one.transition?.effect === "canvas" || one.overview);
  const live = here !== null ? viewDeck?.document.slides.find((one) => one.id === slides[here]?.deck?.slideId) : undefined;
  const gridStyle: CSSProperties = { gridTemplateColumns: display.columns === "auto" ? `repeat(auto-fill, minmax(min(100%, ${advanced ? 200 : 220}px), 1fr))` : `repeat(${display.columns}, minmax(0, 1fr))` };
  const autoplay = copy.set.items.find((one) => one.id === item.itemId)?.autoplay !== false;

  return (
    <div className="@container flex flex-col gap-3" data-testid="operator-slides" data-grouped={display.grouped ? "" : undefined} data-section-colors={display.sectionColor} data-tiles={display.tiles}>
      {here !== null ? <LivePanels /> : null}
      {canvasShown && flies && viewDeck && !live?.overview ? <LinksPanel deck={viewDeck} slide={WHOLE_CANVAS} step={0} words={t("screens.operator.links.canvas")} onSlide={canPresent ? (slideId) => goToSlide(slides, slideId, send) : null} /> : null}
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="max-w-full truncate text-lg font-semibold" data-testid="operator-looked">
          {item.title}
        </h2>
        {item.unplanned ? (
          <>
            <span className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground" data-testid="operator-unplanned">
              {t("screens.operator.unplanned.badge")}
            </span>
            {unplanned.finding ? (
              <Button size="sm" variant="outline" onClick={() => void unplanned.keep(item.itemId)} data-testid="operator-unplanned-keep">
                <ListPlus />
                {t("screens.operator.unplanned.keep")}
              </Button>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t(moves.checking ? "screens.operator.pressToLook" : "screens.operator.pressToShow")}</p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {flies ? (
            <Button size="sm" variant={canvasShown ? "default" : "outline"} aria-pressed={canvasShown} onClick={() => setCanvasShown((on) => !on)} data-testid="operator-canvas">
              <MapIcon />
              {t("screens.operator.links.showCanvas")}
            </Button>
          ) : null}
          {advanced ? (
            <>
              <label className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" className="accent-primary" checked={notesShown} onChange={(e) => setNotesShown(e.target.checked)} data-testid="operator-notes" />
                {t("screens.operator.showNotes")}
              </label>
              {notesShown && positions.length > 0 ? (
                <NativeSelect value={position} onChange={(e) => setPosition(e.target.value)} aria-label={t("screens.operator.notesOf")} data-testid="operator-notes-position" compact>
                  <option value="">{t("screens.operator.allNotes")}</option>
                  {positions.map((one) => (
                    <option key={one.id} value={one.id}>
                      {t("screens.operator.notesByPosition", { position: one.name })}
                    </option>
                  ))}
                </NativeSelect>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
      <LockedSaid />
      {unplanned.error ? <p role="alert" className="text-sm text-destructive">{unplanned.error}</p> : null}
      {view.passage && slides.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="operator-passage-hidden">{t(view.passage.projection ? "sets.passage.missing" : "sets.passage.notProjected")}</p> : null}
      {advanced && display.panels.sections && sections.length > 1 ? (
        <nav className="flex flex-wrap gap-1.5" aria-label={t("screens.operator.sections")} data-testid="operator-sections">
          {sections.map((section, index) => {
            const on = here !== null && here >= section.slide && (sections[index + 1] === undefined || here < sections[index + 1]!.slide);
            return (
              <button
                key={section.slide}
                type="button"
                disabled={!canPresent}
                onClick={() => send(section.slide)}
                data-section-color={section.type}
                className={cn("flex items-center gap-1.5 rounded-md border bg-[var(--section-tint)] px-2 py-1 text-xs font-medium enabled:hover:border-[var(--section-line)] disabled:cursor-not-allowed", on ? "border-red-500 ring-2 ring-red-500/30" : "border-[var(--section-line)]/40")}
                aria-current={on ? "true" : undefined}
                data-testid="operator-section"
              >
                {index < 9 ? <Kbd className="h-4 min-w-4 px-1 text-[10px]">{index + 1}</Kbd> : null}
                {section.label}
              </button>
            );
          })}
        </nav>
      ) : null}
      {songNotes.length > 0 ? <NotesList notes={songNotes} /> : null}
      {groups.map((group) => {
        const pass = chart?.passes[group.passIndex];
        const name = pass ? passName(pass, pass.section, pass.section.number, (type) => t(`chart.sections.${type}`)) : null;
        const tiles = (
          <ul className="grid gap-3" style={gridStyle}>
            {slides.slice(group.from, group.to).map((slide, offset) => {
              const index = group.from + offset;
              const first = index === 0 || slides[index - 1]!.passIndex !== slide.passIndex;
              const passNotes = first ? notesFor(slide.passIndex) : [];
              // A deck's section starting here (issue #690): its name across the tiles.
              const deckSection = slide.aside ? (slides[index - 1]?.aside ? null : t("screens.operator.hiddenSlides")) : deckSectionAt(viewDeck, slides, index);
              const on = here === index;
              const state = on ? "live" : picked?.itemId === item.itemId && picked.slide === index ? "ready" : forward?.kind !== "send" && forward?.item.itemId === item.itemId && forward.slide === index ? "next" : null;
              return (
                <Fragment key={index}>
                  {deckSection ? (
                    <li className="col-span-full pt-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase" data-testid="operator-deck-section">
                      {deckSection}
                    </li>
                  ) : null}
                  <li className="flex flex-col gap-1">
                    <div className="relative flex flex-1 flex-col">
                      <SlideTile
                        slide={slide}
                        index={index}
                        pass={chart?.passes[slide.passIndex] ?? null}
                        deck={viewDeck}
                        quizRuns={quizRuns}
                        tag={(first || !advanced) && !display.grouped}
                        state={state}
                        seconds={autoplay ? slide.deck?.advance : undefined}
                        timed={on && !!auto && autoProgress(auto, auto.slideSince, 0) !== null}
                        black={on && !!presenting?.black}
                        disabled={!canPresent}
                        onSend={() => send(index)}
                      />
                      {/* Its time goes round it (issue #895), until the set moves on. */}
                      {auto && on ? <ProgressOutline key={`${index}-${auto.slideSince}`} auto={auto} from={auto.slideSince} radius={10} /> : null}
                    </div>
                    {passNotes.length > 0 ? <NotesList notes={passNotes} /> : null}
                    {/* A deck's slide's own notes (issue #646), for whoever presents it. */}
                    {notesShown && slide.deck && !slide.deck.step ? <DeckNotes deck={viewDeck} slideId={slide.deck.slideId} /> : null}
                  </li>
                </Fragment>
              );
            })}
          </ul>
        );
        if (!display.grouped) return <div key={group.from}>{tiles}</div>;
        return (
          <section key={group.from} className="flex flex-col gap-1.5" data-testid="operator-slide-group" data-section-color={pass?.section.type}>
            <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
              <span className={cn("rounded px-1.5 py-0.5", display.sectionColor === "none" ? "bg-muted text-muted-foreground" : "bg-[var(--section-tag)] text-[var(--section-ink)]")}>{name ?? t("screens.operator.slides")}</span>
              <span className="font-normal text-muted-foreground normal-case tabular-nums">{t("screens.operator.slideCount", { count: group.to - group.from })}</span>
            </h3>
            {tiles}
          </section>
        );
      })}
    </div>
  );
}

/** Why the slides can't be pressed: someone else runs the screens alone. */
export function LockedSaid() {
  const { t } = useTranslation();
  const { session, canPresent } = useLive();
  if (canPresent || !session?.screens?.exclusive) return null;
  return (
    <p className="text-xs text-muted-foreground" data-testid="operator-locked">
      {t(session.screens.online === false ? "screens.operator.lockedByOffline" : "screens.operator.lockedBy", { name: session.screens.name })}
    </p>
  );
}

/** What a slide is now (issue #1025): on the screens, the one after it, or looked at before it's sent. */
export type SlideState = "live" | "next" | "ready" | null;

/** That state in a word, at the end of a slide's first line. */
export function SlideMark({ state }: { state: SlideState }) {
  const { t } = useTranslation();
  return state ? <span className={cn("text-[11px] font-semibold", state === "live" ? "text-red-600 dark:text-red-400" : state === "ready" ? "text-amber-600 dark:text-amber-400" : "text-primary")}>{t(`screens.operator.marks.${state}`)}</span> : null;
}

/** The outline that goes with it; null: its section's. */
export const slideOutline = (state: SlideState, timed: boolean) => (state === "live" ? cn("ring-2 ring-red-500/30", timed ? "border-red-500/25" : "border-red-500") : state === "ready" ? "border-dashed border-amber-500" : state === "next" ? "border-dashed border-primary" : null);

/** What a slide is called on its tile: an HTML presentation's page by its title, a quiz's step, or its click. */
export function useStepLabel(): (deck: SetItemDeck | null, slide: ScreenSlide) => { said: string; kind: "page" | "quiz" | "click" } | null {
  const { t } = useTranslation();
  return (deck, slide) => {
    const deckSlide = slide.deck ? deck?.document.slides.find((one) => one.id === slide.deck!.slideId) : undefined;
    const step = slide.deck?.step ?? 0;
    // An HTML presentation's pages (issue #768) are named by their own titles.
    const html = deckSlide ? deckHtmlElement(deckSlide) : null;
    if (html) return { said: html.titles[step] || t("screens.operator.buildStep", { step: step + 1 }), kind: "page" };
    const quiz = quizStepLabel(deck, slide, t);
    if (quiz) return { said: quiz, kind: "quiz" };
    return step ? { said: t("screens.operator.buildStep", { step }), kind: "click" } : null;
  };
}

/** A slide as a tile, drawn as the Display options say; pressed, it goes on the screens. */
function SlideTile({ slide, index, pass, deck, quizRuns, tag, state, seconds, timed, black, disabled, onSend }: { slide: ScreenSlide; index: number; pass: RenderedChart["passes"][number] | null; deck: SetItemDeck | null; quizRuns: Record<string, QuizRunView>; tag: boolean; state: SlideState; /** How long it stays by itself. */ seconds?: number; timed: boolean; black: boolean; disabled: boolean; onSend: () => void }) {
  const { t } = useTranslation();
  const display = useOperatorDisplay();
  const labelOf = useStepLabel();
  const large = !useConsole().advanced;
  const dark = display.tiles === "dark";
  const color = display.sectionColor;
  const name = pass ? passName(pass, pass.section, pass.section.number, (type) => t(`chart.sections.${type}`)) : null;
  const header = color === "header" && pass;
  const deckSlide = slide.deck ? deck?.document.slides.find((one) => one.id === slide.deck!.slideId) : undefined;
  const label = labelOf(deck, slide);
  const on = state === "live";
  const end = (
    <span className="ml-auto flex shrink-0 items-center gap-2">
      {seconds !== undefined ? (
        <span className="flex items-center gap-1 text-[11px] font-normal tabular-nums normal-case" title={t("screens.operator.staysFor")}>
          <Timer className="size-3" aria-hidden />
          {seconds < 60 ? t("screens.operator.seconds", { count: Math.round(seconds) }) : formatTimer(Math.round(seconds))}
        </span>
      ) : null}
      <SlideMark state={state} />
      {display.numbers && !slide.aside ? <span className={cn("text-[10px] font-normal tabular-nums", header ? null : dark ? "text-neutral-400" : "text-muted-foreground")}>{index + 1}</span> : null}
    </span>
  );
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSend}
      data-section-color={pass?.section.type}
      className={cn(
        "flex w-full flex-1 flex-col overflow-hidden rounded-lg border-2 text-left disabled:cursor-not-allowed",
        TILE_HEIGHT[display.size],
        dark ? "bg-neutral-950 text-neutral-100" : color === "tile" ? "bg-[var(--section-tint)]" : "bg-card",
        // Timed, its border is what the time going round it still has to cover.
        slideOutline(state, timed) ?? (color === "none" || !pass ? "border-border enabled:hover:border-foreground/30" : "border-[var(--section-line)]/40 enabled:hover:border-[var(--section-line)]"),
        dark && color === "tile" && pass && !state && "border-[var(--section-line)]",
        black && "opacity-60",
      )}
      aria-current={on ? "true" : undefined}
      data-testid="operator-slide"
      data-slide={index}
      data-state={state ?? undefined}
      data-hidden={slide.aside ? "" : undefined}
    >
      {header ? (
        <span className="flex min-h-5 items-center gap-1 bg-[var(--section-tag)] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--section-ink)] uppercase" data-testid="operator-slide-header">
          {/* Grouped, the section's name heads the group: the band alone says which. */}
          {display.grouped ? null : <span className="truncate">{name}</span>}
          {end}
        </span>
      ) : tag || display.numbers || state || seconds !== undefined || label?.kind === "page" ? (
        <span className="flex items-center gap-1 px-2.5 pt-2">
          {/* An HTML presentation's page goes by its own title. */}
          {label?.kind === "page" ? (
            <span className={cn("truncate text-xs font-semibold", !dark && "text-muted-foreground")} data-testid="operator-slide-step" data-html-page="">
              {label.said}
            </span>
          ) : null}
          {tag && pass ? <span className={cn("truncate text-xs font-semibold", dark ? "text-[var(--section-line)]" : color === "none" ? "text-muted-foreground" : "text-[var(--section-ink)]")}>{name}</span> : null}
          {end}
        </span>
      ) : null}
      {deckSlide && deck ? (
        // A deck's slide (issue #646), drawn as the screens show it.
        <span className="relative m-1.5 overflow-hidden rounded bg-black" style={{ aspectRatio: `${deck.document.size.width} / ${deck.document.size.height}` }} data-testid="operator-deck-slide">
          {/* A slide's build (issue #652): a tile a click, each as it ends. */}
          <DeckSlideView deck={deck.document} slide={deckSlide} look={{ files: deck.files, brand: deck.brand ?? null, passages: deck.passages, calendars: deck.calendars, quizzes: deck.quizzes, quizRuns }} step={slide.deck?.step ?? 0} />
          {/* A Quiz slide's steps are named (issue #714): Join, 2 · Asking, Leaderboard… */}
          {label && label.kind !== "page" ? (
            <span className="absolute top-1 right-1 rounded bg-black/70 px-1.5 text-[10px] font-semibold text-white" data-testid="operator-slide-step" data-quiz-step={label.kind === "quiz" ? "" : undefined}>
              {label.said}
            </span>
          ) : null}
        </span>
      ) : (
        <span className={cn("flex flex-1 flex-col gap-0.5 px-2.5 pt-1 pb-2.5", (large ? LARGE_TEXT_SIZE : TEXT_SIZE)[display.size], display.uppercase && "uppercase")} style={{ fontFamily: FONT_FAMILY[display.font] }}>
          {slide.lines.length ? (
            slide.lines.map((line, i) => (
              <span key={i} className="leading-snug">
                {line}
              </span>
            ))
          ) : (
            <NoWords className={dark ? "text-neutral-400" : undefined} />
          )}
        </span>
      )}
    </button>
  );
}

/** A slide for the music alone (issue #1025): an intro, an instrumental. */
export function NoWords({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cn("my-auto flex items-center gap-1.5 text-sm text-muted-foreground normal-case", className)}>
      <Music className="size-4 shrink-0" aria-hidden />
      {t("screens.noWords")}
    </span>
  );
}

/** Someone in a quiz (issue #714), removed in two clicks: their name can't be shown. */
function PlayerChip({ name, onRemove }: { name: string; onRemove: (() => Promise<void>) | null }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  return (
    <li className={cn("flex items-center gap-1 rounded-full border bg-background py-0.5 pr-0.5 pl-2.5 text-xs", asking && "border-destructive")} data-testid="operator-quiz-player" data-name={name}>
      {name}
      {onRemove && asking ? (
        <>
          <Button variant="destructive" size="sm" className="h-6 rounded-full px-2 text-xs" onClick={() => void onRemove().finally(() => setAsking(false))} data-testid="operator-quiz-remove-confirm">
            {t("screens.operator.quiz.removeConfirm")}
          </Button>
          <Button variant="ghost" size="sm" className="h-6 rounded-full px-2 text-xs" onClick={() => setAsking(false)}>
            {t("screens.operator.quiz.cancel")}
          </Button>
        </>
      ) : onRemove ? (
        <Button variant="ghost" size="icon" className="size-6 rounded-full" onClick={() => setAsking(true)} aria-label={t("screens.operator.quiz.remove", { name })} data-testid="operator-quiz-remove">
          <X className="size-3" />
        </Button>
      ) : null}
    </li>
  );
}

/** A Quiz slide's step as the console names it (issue #714): Join, "2 · Asking", "2 · Results", Leaderboard, Podium. */
function quizStepLabel(deck: SetItemDeck | null, slide: ScreenSlide | undefined, t: TFunction): string | null {
  const deckSlide = slide?.deck ? deck?.document.slides.find((one) => one.id === slide.deck!.slideId) : undefined;
  const quiz = deckSlide?.quiz ? deck?.quizzes?.[deckSlide.quiz.quizId] : undefined;
  if (!quiz) return null;
  const at = quizStep(quiz.document, slide!.deck!.step ?? 0);
  if (!at) return null;
  if (at.phase === "join" || at.phase === "leaderboard" || at.phase === "podium") return t(`screens.operator.quiz.steps.${at.phase}`);
  if (!quizAsks(at.question)) return t("screens.operator.quiz.steps.slide");
  return t(`screens.operator.quiz.steps.${at.phase}`, { number: quizQuestionNumber(quiz.document, at.index).number });
}

/** The question asked's time left, ticking, by the server's clock; standing still while paused. */
function useQuizSecondsLeft(run: QuizRunView): number | null {
  const [offset] = useState(() => run.now - Date.now());
  const [, setTick] = useState(0);
  const ticking = run.phase === "asking" && !!run.closesAt && !run.paused;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 250);
    return () => clearInterval(timer);
  }, [ticking]);
  if (run.phase !== "asking") return null;
  if (run.paused) return run.paused.left === null ? null : Math.ceil(run.paused.left / 1000);
  return run.closesAt ? Math.max(0, Math.ceil((run.closesAt - (Date.now() + offset)) / 1000)) : null;
}

/**
 * A quiz played now (issues #709, #714): its code and who's in; the question
 * asked with its answers counted (for the console only) and its clock -
 * Pause, Resume, +10 s, Close answers now; Back and the next step; the
 * players, one removed if their name can't be shown; the words given, to
 * hide or show; End the quiz.
 */
function QuizPanel({ run, canRun, host, nextLabel, onBack, onNext, onEnd }: { run: QuizRunView; canRun: boolean; host: NonNullable<OperatorHostQuizRuns> | null; nextLabel: string | null; onBack: (() => void) | null; onNext: (() => void) | null; onEnd: () => Promise<void> }) {
  const { t } = useTranslation();
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const left = useQuizSecondsLeft(run);
  const question = run.question;
  const asking = run.phase === "asking" && !!question;
  const clock = (data: QuizClockRequest) => {
    if (!host?.clock) return;
    setBusy(true);
    void host.clock(run.id, data).finally(() => setBusy(false));
  };
  const joining = () => {
    if (!host?.joining) return;
    setBusy(true);
    void host
      .joining(run.id, { open: run.joiningClosed })
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };
  const hide = canRun && host?.hide && question ? (word: string, hidden: boolean) => host.hide!(run.id, { questionId: question.id, word, hidden }).catch(() => undefined) : null;
  const time = left === null ? null : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="operator-quiz-run" data-phase={run.phase} data-code={run.code} aria-label={t("screens.operator.quiz.panel")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ListChecks className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-medium">{run.name}</span>
        <span className="rounded border bg-background px-1.5 font-mono tracking-widest">{run.code}</span>
        <span className="text-muted-foreground" data-testid="operator-quiz-players" data-count={run.participants}>
          {t("screens.operator.quiz.players", { count: run.participants })}
        </span>
        {canRun && host?.joining ? (
          // Nobody new gets in while it's closed (issue #783); those in it come back as before.
          <Button size="sm" variant="outline" disabled={busy} onClick={joining} data-testid="operator-quiz-joining" data-closed={run.joiningClosed || undefined}>
            {run.joiningClosed ? <LockOpen /> : <Lock />}
            {t(run.joiningClosed ? "screens.operator.quiz.openJoining" : "screens.operator.quiz.closeJoining")}
          </Button>
        ) : null}
        {canRun ? (
          <div className="ml-auto" data-testid="operator-quiz-end">
            <ConfirmButton
              label={t("screens.operator.quiz.end")}
              confirmLabel={t("screens.operator.quiz.endConfirm")}
              busyLabel={t("screens.operator.quiz.ending")}
              cancelLabel={t("screens.operator.quiz.cancel")}
              busy={ending}
              onConfirm={async () => {
                setEnding(true);
                await onEnd().finally(() => setEnding(false));
              }}
            />
          </div>
        ) : null}
      </div>

      {question && run.phase !== "lobby" && run.phase !== "podium" ? (
        <div className="grid gap-3 @3xl:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-2 @3xl:col-span-2" data-testid="operator-quiz-question">
            <span className="text-xs text-muted-foreground">
              {run.number ? t("screens.operator.quiz.questionOf", { number: run.number, of: run.of }) : null} · {t(`screens.operator.quiz.phases.${run.phase}`)}
            </span>
            <span className="text-base font-semibold">{question.prompt}</span>
            {question.choices.length && question.kind !== "order" ? (
              <ul className="grid gap-1.5 @lg:grid-cols-2">
                {question.choices.map((choice, index) => (
                  <li key={choice.id} className="flex items-center gap-2 rounded-md bg-background px-2 py-1.5" data-choice={QUIZ_CHOICE_LETTERS[index]} data-count={run.counts?.[index] ?? 0}>
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: QUIZ_CHOICE_COLORS[index % QUIZ_CHOICE_COLORS.length] }} aria-hidden>
                      {QUIZ_CHOICE_LETTERS[index]}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {choice.text}
                      {choice.correct ? " ✓" : ""}
                    </span>
                    <span className="font-semibold tabular-nums">{run.counts?.[index] ?? 0}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {asking ? (
            <div className={cn("flex flex-col gap-2 rounded-md border bg-background p-3", run.paused && "border-amber-500")} data-testid="operator-quiz-clock" data-seconds={left ?? undefined} data-paused={run.paused ? "" : undefined}>
              {run.paused ? <span className="text-xs font-bold tracking-wide text-amber-600 uppercase dark:text-amber-400">{t("screens.operator.quiz.paused")}</span> : null}
              <span className="text-4xl font-extrabold tabular-nums">{time ?? t("screens.operator.quiz.noLimit")}</span>
              <span className="relative h-1.5 overflow-hidden rounded-full bg-muted">
                <span className="absolute inset-y-0 left-0 rounded-full bg-emerald-500" style={{ width: `${run.participants ? (run.answered / run.participants) * 100 : 0}%` }} />
              </span>
              <span className="text-muted-foreground" data-testid="operator-quiz-answered" data-count={run.answered}>
                {t("screens.operator.quiz.answeredOf", { count: run.answered, of: run.participants })}
              </span>
              {canRun && host?.clock ? (
                <div className="flex flex-wrap gap-1.5">
                  {run.paused ? (
                    <Button size="sm" className="flex-1" disabled={busy} onClick={() => clock({ action: "resume" })} data-testid="operator-quiz-resume">
                      <Play />
                      {t("screens.operator.quiz.resume")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" className="flex-1" disabled={busy} onClick={() => clock({ action: "pause" })} data-testid="operator-quiz-pause">
                      <Pause />
                      {t("screens.operator.quiz.pause")}
                    </Button>
                  )}
                  {left !== null ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => clock({ action: "more", seconds: 10 })} data-testid="operator-quiz-more">
                      {t("screens.operator.quiz.more")}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" className="w-full" disabled={busy || left === 0} onClick={() => clock({ action: "close" })} data-testid="operator-quiz-close">
                    {t("screens.operator.quiz.close")}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {onBack || onNext ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={!onBack} onClick={() => onBack?.()} data-testid="operator-quiz-back">
            <ChevronLeft />
            {t("screens.operator.quiz.back")}
          </Button>
          {onNext && nextLabel ? (
            <Button size="sm" onClick={onNext} data-testid="operator-quiz-next">
              {nextLabel}
              <ChevronRight />
            </Button>
          ) : null}
        </div>
      ) : null}

      {run.review?.length && hide ? (
        // The words given to the question asked (issue #713), to hide one before the screens show it.
        <ul className="flex w-full flex-wrap gap-1.5" data-testid="operator-quiz-words">
          {run.review.map((one) => (
            <li key={one.word} className={cn("flex items-center gap-1 rounded-full border bg-background py-0.5 pr-0.5 pl-2.5 text-xs", one.hidden && "text-muted-foreground")} data-testid="operator-quiz-word" data-word={one.word} data-hidden={one.hidden || undefined}>
              <span className={cn(one.hidden && "line-through")}>{one.word}</span>
              {one.count > 1 ? <span className="tabular-nums text-muted-foreground">×{one.count}</span> : null}
              <Button variant="ghost" size="sm" className="h-6 rounded-full px-2 text-xs" onClick={() => void hide(one.word, !one.hidden)} data-testid={one.hidden ? "operator-quiz-word-show" : "operator-quiz-word-hide"}>
                {t(one.hidden ? "screens.operator.quiz.show" : "screens.operator.quiz.hide")}
              </Button>
            </li>
          ))}
          {run.review.some((one) => one.hidden && !one.caught) ? (
            // Every word waiting shown at once (issue #713), never one on a bad-word list.
            <li>
              <Button
                variant="outline"
                size="sm"
                className="h-7 rounded-full text-xs"
                onClick={async () => {
                  for (const one of run.review!.filter((word) => word.hidden && !word.caught)) await hide(one.word, false);
                }}
                data-testid="operator-quiz-show-all"
              >
                {t("screens.operator.quiz.showAll")}
              </Button>
            </li>
          ) : null}
        </ul>
      ) : null}

      {run.players?.length ? (
        <details className="group" data-testid="operator-quiz-player-list">
          <summary className="cursor-pointer text-muted-foreground select-none">{t("screens.operator.quiz.playerList", { count: run.players.length })}</summary>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {run.players.map((player) => (
              <PlayerChip key={player.id} name={player.name} onRemove={canRun && host?.removePlayer ? () => host.removePlayer!(run.id, player.id).catch(() => undefined) : null} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/** The name of the deck's section that starts at this slide (issue #690): none when it's the same as the slide before's, or none. */
function deckSectionAt(deck: SetItemDeck | null, slides: ScreenSlide[], index: number): string | null {
  const id = slides[index]?.deck?.slideId;
  if (!deck || !id) return null;
  const sectionOf = (slideId: string | undefined) => {
    const slide = slideId ? deck.document.slides.find((one) => one.id === slideId) : undefined;
    return slide ? deckSlideSection(deck.document, slide) : null;
  };
  const here = sectionOf(id);
  return here && here.id !== sectionOf(slides[index - 1]?.deck?.slideId)?.id ? here.name : null;
}

/** A deck's slide's notes (issue #646). */
function DeckNotes({ deck, slideId }: { deck: SetItemDeck | null; slideId: string }) {
  const notes = deck?.document.slides.find((one) => one.id === slideId)?.notes;
  return notes ? (
    <p className="rounded-md bg-muted px-2 py-1 text-xs whitespace-pre-line" data-testid="operator-deck-notes">
      {notes}
    </p>
  ) : null;
}

function NotesList({ notes }: { notes: SongNote[] }) {
  return (
    <ul className="flex flex-col gap-1" data-testid="operator-note-list">
      {notes.map((note) => (
        <li key={note.id} className="rounded-md border border-warning/40 bg-warning/10 px-2 py-1 text-xs" data-testid="operator-note">
          <span className="font-semibold">{note.author.displayName}: </span>
          {note.content}
        </li>
      ))}
    </ul>
  );
}

/**
 * The console's Display options (issue #358), kept on this device: how the
 * slides look, how many to a row, and how the screens are shown.
 */
export function DisplayMenu() {
  const { t } = useTranslation();
  const display = useOperatorDisplay();
  const choice = <K extends keyof OperatorDisplay>(key: K, values: readonly OperatorDisplay[K][], label: string) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <NativeSelect compact value={String(display[key])} onChange={(event) => changeOperatorDisplay({ [key]: event.target.value } as Partial<OperatorDisplay>)} data-testid={`operator-display-${key}`}>
        {values.map((value) => (
          <option key={String(value)} value={String(value)}>
            {groupText(t, "screens.operator.display", `${key}Options.${String(value)}`)}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
  const check = (key: "uppercase" | "grouped" | "numbers", label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={display[key]} onChange={(event) => changeOperatorDisplay({ [key]: event.target.checked })} data-testid={`operator-display-${key}`} />
      {label}
    </label>
  );
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={t("screens.operator.display.button")} title={t("screens.operator.display.button")} data-testid="operator-display" />}>
        <SlidersHorizontal />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-3" data-testid="operator-display-menu">
        <p className="text-xs text-muted-foreground">{t("screens.operator.display.hint")}</p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-semibold text-muted-foreground uppercase">{t("screens.operator.display.slides")}</legend>
          {choice("font", OPERATOR_FONTS, t("screens.operator.display.font"))}
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t("screens.operator.display.size")}</span>
            <div className="flex rounded-md border p-0.5" role="group" aria-label={t("screens.operator.display.size")}>
              {OPERATOR_SIZES.map((size) => (
                <Button key={size} size="sm" variant={display.size === size ? "secondary" : "ghost"} className="h-7 min-w-8 px-2 text-xs" aria-pressed={display.size === size} onClick={() => changeOperatorDisplay({ size })} data-testid={`operator-display-size-${size}`}>
                  {t(`screens.operator.display.sizeOptions.${size}`)}
                </Button>
              ))}
            </div>
          </div>
          {check("uppercase", t("screens.operator.display.uppercase"))}
          {choice("sectionColor", OPERATOR_SECTION_COLORS, t("screens.operator.display.sectionColor"))}
          {check("grouped", t("screens.operator.display.grouped"))}
          {choice("columns", OPERATOR_COLUMNS, t("screens.operator.display.columns"))}
          {check("numbers", t("screens.operator.display.numbers"))}
          {choice("tiles", OPERATOR_TILES, t("screens.operator.display.tiles"))}
        </fieldset>
        <Button variant="ghost" size="sm" className="self-start" onClick={resetOperatorDisplay} data-testid="operator-display-reset">
          <RotateCcw />
          {t("screens.operator.display.reset")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
