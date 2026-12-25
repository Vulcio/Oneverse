import { autoProgress, newDeckSlide, type DeckSlide, deckGoTos, deckHtmlElement, deckQuizIds, deckSlideSection, passName, QUIZ_CHOICE_COLORS, QUIZ_CHOICE_LETTERS, quizAsks, quizQuestionNumber, quizStep, setItemDeck, slideKey, stepSlide, type QuizClockRequest, type QuizRunView, type RenderedChart, type ScreenSlide, type SetItemDeck, type SetlistOfflineCopy, type SetlistSongView, type SongNote, type TeamMember, type TeamPosition } from "@oneverse/core";
import type { TFunction } from "i18next";
import { ChevronLeft, ChevronRight, EyeOff, ListChecks, Lock, LockOpen, MonitorOff, PanelLeft, PanelTop, Pause, Play, RotateCcw, SlidersHorizontal, Square, X, Map as MapIcon, Pointer } from "lucide-react";
import { Fragment, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Kbd } from "@oneverse/ui/components/kbd";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { setItemView } from "@oneverse/screen/lib/set-items";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { usePointing } from "@oneverse/screen/lib/use-pointing";
import { useLive, useOperatorHost, type OperatorHostQuizRuns } from "../host";
import { setShowsQuizzes, useOperatorQuizRuns } from "../lib/quiz-runs";
import {
  changeOperatorDisplay,
  OPERATOR_COLUMNS,
  OPERATOR_FONTS,
  OPERATOR_SECTION_COLORS,
  OPERATOR_SIZES,
  OPERATOR_RUNDOWNS,
  OPERATOR_TILES,
  resetOperatorDisplay,
  useOperatorDisplay,
  type OperatorDisplay,
} from "../lib/display-options";
import type { OperatorItem } from "./operator-rundown";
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
const TILE_HEIGHT: Record<OperatorDisplay["size"], string> = { s: "min-h-16", m: "min-h-24", l: "min-h-28", xl: "min-h-32" };

/** Draws the whole of a deck's canvas: an overview, in no deck. */
const WHOLE_CANVAS: DeckSlide = newDeckSlide({ overview: true, background: { color: "#1f2229", fit: "cover" } });

/**
 * An item's slides as tiles (issues #275, #358), the one on the screens
 * picked out: a tile sends its slide. How they look is this device's
 * Display options: lettering, size, capitals, the section's colour on the
 * whole tile or its header, grouped by section, slides to a row, numbers,
 * light or dark. Its notes beside them, if asked: all, or those written by
 * people holding one of the team's positions.
 */
export function SlidesTab({ copy, view, item, members, positions }: { copy: SetlistOfflineCopy; view: SetlistSongView | null; item: OperatorItem | null; members: TeamMember[]; positions: TeamPosition[] }) {
  const { t } = useTranslation();
  const { session, canPresent, canOperate } = useLive();
  const { present: presentScreens, point, quizRuns: quizHost } = useOperatorHost();
  // The set's quizzes played from Live (issue #709): their codes and answers on the Quiz slides' tiles.
  const quizRuns = useOperatorQuizRuns(setShowsQuizzes(copy));
  const display = useOperatorDisplay();
  const auto = useAutoHere();
  const presenting = session?.presenting ?? null;
  const [notesShown, setNotesShown] = useState(false);
  const [position, setPosition] = useState("");
  const [canvasShown, setCanvasShown] = useState(false);
  // Any slide shown large to point at (issue #890); one with something to press is already.
  const [pointOpen, setPointOpen] = useState(false);
  const pointingAt = usePointing(point);
  const pointer = canPresent && point ? pointingAt : null;
  // A song's chart and lyrics, a text's paragraphs (issue #305), or a passage's verses (issue #301).
  const { chart, slides } = useMemo(() => (item ? item : view ? setItemView(view) : { chart: null, slides: [] }), [item, view]);
  const viewDeck = view ? setItemDeck(view) : null;
  if (!view || (!view.song && !view.text && !view.passage && !viewDeck)) return <p className="text-sm text-muted-foreground">{t("screens.operator.noSong")}</p>;
  if (view.passage && slides.length === 0) return <p className="text-sm text-muted-foreground" data-testid="operator-passage-hidden">{t(view.passage.projection ? "sets.passage.missing" : "sets.passage.notProjected")}</p>;
  const itemId = view.item.id;
  const here = presenting?.itemId === itemId ? presenting.slide : null;
  const next = here !== null ? stepSlide(slides, here, 1) : null;
  const previous = here !== null ? stepSlide(slides, here, -1) : null;
  const send = (slide: number) => presentScreens({ itemId, slide, black: false, slideKey: item?.key ?? slideKey(slides) });
  const sections = item?.sections ?? [];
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
  // A quiz this item shows, played now (issue #709): who's in, who answered, and ending it.
  const itemRuns = viewDeck ? deckQuizIds(viewDeck.document).flatMap((quizId) => (quizRuns[quizId] ? [quizRuns[quizId]] : [])) : [];
  // An HTML presentation's page on the screens (issue #768): live under the presenter's hand.
  const hereSlide = here !== null ? slides[here] : undefined;
  const htmlSlide = viewDeck && hereSlide?.deck ? viewDeck.document.slides.find((one) => one.id === hereSlide.deck!.slideId && deckHtmlElement(one)) : undefined;
  const reacts = (one: DeckSlide) => one.overview || deckGoTos(viewDeck!.document, one).size > 0 || one.elements.some((element) => element.kind === "html") || one.animations?.some((animation) => animation.press);
  // A slide with something on it that goes to another (issue #768), that starts an animation or is an HTML piece (issue #832): under the presenter's hand too.
  const linkSlide = viewDeck && hereSlide?.deck && !htmlSlide ? viewDeck.document.slides.find((one) => one.id === hereSlide.deck!.slideId && ((pointOpen && pointer) || reacts(one))) : undefined;
  // The whole canvas (issue #831), for a deck whose view flies over it: a slide pressed is flown to.
  const flies = !!viewDeck && viewDeck.document.slides.some((one) => one.transition?.effect === "canvas" || one.overview);
  const goToSlide = canPresent
    ? (slideId: string) => {
        const index = slides.findIndex((one) => one.deck?.slideId === slideId);
        if (index >= 0) send(index);
      }
    : null;
  const stepsOf = (slideId: string): [number, number] => {
    const from = slides.findIndex((one) => one.deck?.slideId === slideId);
    return [from, from + slides.filter((one) => one.deck?.slideId === slideId).length - 1];
  };
  const pageAt = (page: number) => slides.findIndex((one) => one.deck?.slideId === htmlSlide?.id && (one.deck?.step ?? 0) === page);
  const gridStyle: CSSProperties | undefined = display.columns === "auto" ? undefined : { gridTemplateColumns: `repeat(${display.columns}, minmax(0, 1fr))` };

  return (
    <div className="@container flex flex-col gap-3" data-testid="operator-slides" data-grouped={display.grouped ? "" : undefined} data-section-colors={display.sectionColor} data-tiles={display.tiles}>
      {itemRuns.map((run) => (
        <QuizPanel
          key={run.id}
          run={run}
          canRun={canOperate && !!quizHost}
          host={quizHost ?? null}
          nextLabel={next !== null ? quizStepLabel(viewDeck, slides[next], t) : null}
          onBack={canPresent && previous !== null ? () => send(previous) : null}
          onNext={canPresent && next !== null ? () => send(next) : null}
          onEnd={() => (quizHost ? quizHost.move(run.id, { phase: "ended" }).then(() => undefined, () => undefined) : Promise.resolve())}
        />
      ))}
      {htmlSlide && viewDeck && presenting && hereSlide ? (
        <HtmlPanel
          deck={viewDeck}
          slide={htmlSlide}
          step={hereSlide.deck?.step ?? 0}
          presenting={presenting}
          canPresent={canPresent}
          pointing={pointer}
          onPage={(page) => {
            const index = pageAt(page);
            if (index >= 0 && index !== here) send(index);
          }}
          onPresent={presentScreens}
        />
      ) : null}
      {linkSlide && viewDeck && hereSlide ? (
        <LinksPanel
          deck={viewDeck}
          slide={linkSlide}
          step={hereSlide.deck?.step ?? 0}
          steps={stepsOf(linkSlide.id)}
          presenting={presenting}
          pointing={pointer}
          words={reacts(linkSlide) ? undefined : t("screens.pointing.words")}
          onSlide={goToSlide}
          onPresent={canPresent ? presentScreens : null}
        />
      ) : null}
      {canvasShown && flies && viewDeck && !linkSlide?.overview ? <LinksPanel deck={viewDeck} slide={WHOLE_CANVAS} step={0} words={t("screens.operator.links.canvas")} onSlide={goToSlide} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="icon" variant="outline" disabled={!canPresent || previous === null} onClick={() => previous !== null && send(previous)} aria-label={t("screens.previousSlide")}>
          <ChevronLeft />
        </Button>
        <Button size="icon" variant="outline" disabled={!canPresent || (here !== null && next === null)} onClick={() => send(next ?? 0)} aria-label={t("screens.nextSlide")} data-testid="operator-next">
          <ChevronRight />
        </Button>
        <Button
          size="sm"
          variant={presenting?.black ? "default" : "outline"}
          disabled={!canPresent || !presenting}
          aria-pressed={!!presenting?.black}
          onClick={() => presenting && presentScreens({ ...presenting, black: !presenting.black })}
          data-testid="operator-black"
        >
          <MonitorOff />
          {t("screens.blackButton")}
        </Button>
        <Button size="sm" variant="ghost" disabled={!canPresent || !presenting} onClick={() => presentScreens(null)} data-testid="operator-stop">
          <Square />
          {t("screens.stopPresenting")}
        </Button>
        {pointer && viewDeck && hereSlide && !htmlSlide && (pointOpen || !linkSlide) ? (
          <Button size="sm" variant={pointOpen ? "default" : "outline"} aria-pressed={pointOpen} onClick={() => setPointOpen((on) => !on)} data-testid="operator-point">
            <Pointer />
            {t("screens.pointing.open")}
          </Button>
        ) : null}
        {flies ? (
          <Button size="sm" variant={canvasShown ? "default" : "outline"} aria-pressed={canvasShown} onClick={() => setCanvasShown((on) => !on)} data-testid="operator-canvas">
            <MapIcon />
            {t("screens.operator.links.showCanvas")}
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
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
        </div>
      </div>
      {!canPresent && session?.screens?.exclusive ? (
        <p className="text-xs text-muted-foreground" data-testid="operator-locked">
          {t(session.screens.online === false ? "screens.operator.lockedByOffline" : "screens.operator.lockedBy", { name: session.screens.name })}
        </p>
      ) : null}
      {sections.length > 1 ? (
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
                className={cn("flex items-center gap-1.5 rounded-md border bg-[var(--section-tint)] px-2 py-1 text-xs font-medium enabled:hover:border-[var(--section-line)] disabled:cursor-not-allowed", on ? "border-primary ring-2 ring-primary/30" : "border-[var(--section-line)]/40")}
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
          <ul className={cn("grid gap-3", display.columns === "auto" && "grid-cols-2 @xl:grid-cols-3 @4xl:grid-cols-4")} style={gridStyle}>
            {slides.slice(group.from, group.to).map((slide, offset) => {
              const index = group.from + offset;
              const tilePass = chart?.passes[slide.passIndex];
              const first = index === 0 || slides[index - 1]!.passIndex !== slide.passIndex;
              const passNotes = first ? notesFor(slide.passIndex) : [];
              // A deck's section starting here (issue #690): its name across the tiles.
              const deckSection = slide.aside ? (slides[index - 1]?.aside ? null : t("screens.operator.hiddenSlides")) : deckSectionAt(viewDeck, slides, index);
              return (
                <Fragment key={index}>
                {deckSection ? (
                  <li className="col-span-full pt-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase" data-testid="operator-deck-section">
                    {deckSection}
                  </li>
                ) : null}
                <li className="flex flex-col gap-1">
                  <div className="relative">
                  <SlideTile slide={slide} index={index} pass={tilePass ?? null} deck={viewDeck} quizRuns={quizRuns} tag={first && !display.grouped} on={here === index} timed={here === index && !!auto && autoProgress(auto, auto.slideSince, 0) !== null} black={here === index && !!presenting?.black} disabled={!canPresent} onSend={() => send(index)} />
                  {/* Its time goes round it (issue #895), until the set moves on. */}
                  {auto && here === index ? <ProgressOutline key={`${index}-${auto.slideSince}`} auto={auto} from={auto.slideSince} radius={10} /> : null}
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

/** A slide as a tile, drawn as the Display options say; pressed, it goes on the screens. */
function SlideTile({ slide, index, pass, deck, quizRuns, tag, on, timed, black, disabled, onSend }: { slide: ScreenSlide; index: number; pass: RenderedChart["passes"][number] | null; deck: SetItemDeck | null; quizRuns: Record<string, QuizRunView>; tag: boolean; on: boolean; timed: boolean; black: boolean; disabled: boolean; onSend: () => void }) {
  const { t } = useTranslation();
  const display = useOperatorDisplay();
  const dark = display.tiles === "dark";
  const color = display.sectionColor;
  const name = pass ? passName(pass, pass.section, pass.section.number, (type) => t(`chart.sections.${type}`)) : null;
  const header = color === "header" && pass;
  const deckSlide = slide.deck ? deck?.document.slides.find((one) => one.id === slide.deck!.slideId) : undefined;
  const quizLabel = quizStepLabel(deck, slide, t);
  // An HTML presentation's pages (issue #768) are named by their own titles.
  const html = deckSlide ? deckHtmlElement(deckSlide) : null;
  const pageLabel = html ? html.titles[slide.deck?.step ?? 0] || t("screens.operator.buildStep", { step: (slide.deck?.step ?? 0) + 1 }) : null;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSend}
      data-section-color={pass?.section.type}
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-lg border-2 text-left disabled:cursor-not-allowed",
        TILE_HEIGHT[display.size],
        dark ? "bg-neutral-950 text-neutral-100" : color === "tile" ? "bg-[var(--section-tint)]" : "bg-card",
        // Timed, its border is what the time going round it still has to cover.
        on ? cn("ring-2 ring-primary/30", timed ? "border-primary/25" : "border-primary") : color === "none" || !pass ? "border-border enabled:hover:border-foreground/30" : "border-[var(--section-line)]/40 enabled:hover:border-[var(--section-line)]",
        dark && color === "tile" && pass && !on && "border-[var(--section-line)]",
        black && "opacity-60",
      )}
      aria-current={on ? "true" : undefined}
      data-testid="operator-slide"
      data-slide={index}
      data-hidden={slide.aside ? "" : undefined}
    >
      {header ? (
        <span className="flex min-h-5 items-center gap-1 bg-[var(--section-tag)] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--section-ink)] uppercase" data-testid="operator-slide-header">
          {/* Grouped, the section's name heads the group: the band alone says which. */}
          {display.grouped ? null : <span className="truncate">{name}</span>}
          {display.numbers ? <span className="ml-auto font-normal tabular-nums">{index + 1}</span> : null}
        </span>
      ) : tag || display.numbers ? (
        <span className="flex items-center gap-1 px-2 pt-1.5">
          {tag && pass ? (
            <span className={cn("rounded px-1.5 text-[10px] font-semibold tracking-wide uppercase", color === "none" ? "bg-muted text-muted-foreground" : "bg-[var(--section-tag)] text-[var(--section-ink)]")}>{name}</span>
          ) : null}
          {display.numbers && !slide.aside ? <span className={cn("ml-auto text-[10px] tabular-nums", dark ? "text-neutral-400" : "text-muted-foreground")}>{index + 1}</span> : null}
        </span>
      ) : null}
      {deckSlide && deck ? (
        // A deck's slide (issue #646), drawn as the screens show it.
        <span className="relative m-1.5 flex-1 overflow-hidden rounded bg-black" data-testid="operator-deck-slide">
          {/* A slide's build (issue #652): a tile a click, each as it ends. */}
          <DeckSlideView deck={deck.document} slide={deckSlide} look={{ files: deck.files, brand: deck.brand ?? null, passages: deck.passages, calendars: deck.calendars, quizzes: deck.quizzes, quizRuns }} step={slide.deck?.step ?? 0} />
          {/* A Quiz slide's steps are named (issue #714): Join, 2 · Asking, Leaderboard… */}
          {pageLabel ? (
            <span className="absolute top-1 right-1 left-1 truncate rounded bg-black/70 px-1.5 text-[10px] font-semibold text-white" data-testid="operator-slide-step" data-html-page="">
              {pageLabel}
            </span>
          ) : quizLabel ? (
            <span className="absolute top-1 right-1 rounded bg-black/70 px-1.5 text-[10px] font-semibold text-white" data-testid="operator-slide-step" data-quiz-step="">
              {quizLabel}
            </span>
          ) : slide.deck?.step ? (
            <span className="absolute top-1 right-1 rounded bg-black/70 px-1.5 text-[10px] font-semibold text-white" data-testid="operator-slide-step">
              {t("screens.operator.buildStep", { step: slide.deck.step })}
            </span>
          ) : null}
        </span>
      ) : (
      <span className={cn("flex flex-1 flex-col gap-0.5 px-2 pt-1 pb-2", TEXT_SIZE[display.size], display.uppercase && "uppercase")} style={{ fontFamily: FONT_FAMILY[display.font] }}>
        {slide.lines.length ? (
          slide.lines.map((line, i) => (
            <span key={i} className="leading-snug">
              {line}
            </span>
          ))
        ) : (
          <span className={cn("italic normal-case", dark ? "text-neutral-400" : "text-muted-foreground")}>{t("screens.noWords")}</span>
        )}
      </span>
      )}
    </button>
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
      <PopoverTrigger render={<Button variant="outline" title={t("screens.operator.display.button")} data-testid="operator-display" />}>
        <SlidersHorizontal />
        <span className="@max-3xl:sr-only">{t("screens.operator.display.button")}</span>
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
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-semibold text-muted-foreground uppercase">{t("screens.operator.display.rundown")}</legend>
          <div className="grid grid-cols-3 gap-0.5 rounded-md border p-0.5" role="group" aria-label={t("screens.operator.display.rundown")}>
            {OPERATOR_RUNDOWNS.map((rundown) => (
              <Button key={rundown} size="sm" variant={display.rundown === rundown ? "secondary" : "ghost"} className="h-auto min-w-0 flex-col gap-1 px-1 py-1.5 text-xs whitespace-normal" aria-pressed={display.rundown === rundown} onClick={() => changeOperatorDisplay({ rundown })} data-testid={`operator-display-rundown-${rundown}`}>
                {rundown === "left" ? <PanelLeft /> : rundown === "top" ? <PanelTop /> : <EyeOff />}
                {t(`screens.operator.display.rundownOptions.${rundown}`)}
              </Button>
            ))}
          </div>
          {display.rundown === "left" ? <p className="text-xs text-muted-foreground">{t("screens.operator.display.rundownHint")}</p> : null}
        </fieldset>
        <Button variant="ghost" size="sm" className="self-start" onClick={resetOperatorDisplay} data-testid="operator-display-reset">
          <RotateCcw />
          {t("screens.operator.display.reset")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
