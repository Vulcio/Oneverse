import { barBeatPlaces, followMusicAt, lyricSlideLines, setItemDeckCut, setItemSlides, slideKey, slidesInOrder, stepSlide, structureOf, type ChartBar, type RenderedChart, type SetItemDeck, type SetItemPassage, type SetlistItemText, type SyncPresenting } from "@oneverse/core";
import { AudioLines, ChevronLeft, ChevronRight, MonitorOff } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { slidePlace } from "./operator-rundown";
import { Button } from "@oneverse/ui/components/button";
import { dialogOpen } from "@oneverse/ui/lib/open-dialog";
import { cn } from "@oneverse/ui/lib/utils";
import { useLive, useOperatorHost } from "../host";
import { useDeckAdvance } from "../lib/deck-advance";
import { MediaControls } from "./media-controls";
import { MovesOn } from "./moves-on";

/** After a step back past a song's first slide: the previous song opens on its last. */
let openOnLastSlide = false;

/** Follow the music: on this device until turned off. */
const FOLLOW_KEY = "oneverse.present.followMusic";
/** How far ahead of the music the slides go, in beats: the words are read before they're sung. */
const FOLLOW_AHEAD = 2;

function readFollow(): boolean {
  try {
    return localStorage.getItem(FOLLOW_KEY) === "1";
  } catch {
    return false;
  }
}

function saveFollow(on: boolean) {
  try {
    if (on) localStorage.setItem(FOLLOW_KEY, "1");
    else localStorage.removeItem(FOLLOW_KEY);
  } catch {
    // Not kept: on for this page only.
  }
}

/**
 * Presenting a set on its screens (issues #186, #305), the compact controls
 * at the bottom of a singer's Live, for whoever may present (see host.tsx):
 * the slide the screens show, Previous and Next (and the down and up arrows,
 * or a pedal's Page Down and Up), which go on to the next or previous song
 * at either end, and Black. The screens cut the song into the same slides
 * (setItemSlides), so only "this song, slide N" is sent. Control locked to an
 * operator, they show who has it, and wait. `manage` ends the row (the app's
 * link to its screens).
 *
 * Given the song's `music` (its bars and where the click or the recording
 * is), Follow the music (issue #238) moves the slides on by themselves, a
 * couple of beats ahead of the words sung (`slideAtPosition`, from the
 * beats placed in the words); Previous or Next turns it off.
 *
 * A song's slide shows which of its lines is sung (issue #561): the one
 * tapped in the preview, or the one the music is at while following it. Each
 * device in the session marks it on its chart, and stage monitors on theirs.
 *
 * A passage, a text or an announcement is the operator's to move (issue
 * #561): while someone else runs the screens, these controls wait on it, and
 * the next song is the band's again.
 */
export function PresentControls({
  itemId,
  chart,
  text,
  passage,
  deck,
  next,
  previous,
  onSlidePass,
  manage,
  music,
}: {
  itemId: string;
  chart: RenderedChart | null;
  /** A text item's (issue #305): its slides, when there's no chart. */
  text?: SetlistItemText | null;
  /** A passage item's (issue #301): its verses' slides, where its Bible may be shown on screens. */
  passage?: SetItemPassage | null;
  /** A deck item's (issue #646): its slides as made. */
  deck?: SetItemDeck | null;
  next: (() => void) | null;
  previous: (() => void) | null;
  /** The chart scrolled to the pass a slide's from. */
  onSlidePass: (passId: string) => void;
  manage?: ReactNode;
  /** The song's bars and where the music is in them (in beats; null when nothing plays), to follow it. Left out, it can't be. */
  music?: { bars: readonly ChartBar[]; position: (() => number) | null } | null;
}) {
  const { t } = useTranslation();
  const sync = useLive();
  const slides = useMemo(() => setItemSlides({ chart, text, passage, deck: setItemDeckCut(deck) }), [chart, text, passage, deck]);
  const { presenting, show } = usePresenting(slides);
  const steps = useMemo(() => (chart ? structureOf(chart) : []), [chart]);
  const screens = sync.ready ? sync.members.filter((member) => member.screen) : [];
  // An operator running the screens alone (issues #275, #305): this Live shows what's on them, and waits.
  const lockedAlone = !!sync.session?.screens?.exclusive && !sync.screensMine;
  // Not a song, while someone else runs the screens (issue #561): theirs to move.
  const operatorsItem = !chart && !!sync.session?.screens && !sync.screensMine;
  const locked = lockedAlone || operatorsItem;

  useOpensOtherSong(presenting, itemId, slidesInOrder(slides), show);

  const slide = presenting && presenting.itemId === itemId ? Math.min(presenting.slide, Math.max(0, slides.length - 1)) : 0;
  const current = slides[slide];
  // The line sung on it (issue #561), a song's, once someone says: until then, the slide's lines.
  const line = chart && presenting && presenting.itemId === itemId && presenting.line !== undefined ? Math.min(presenting.line, Math.max(0, (current?.lines.length ?? 1) - 1)) : null;

  // The chart follows the slide.
  const lastPass = useRef<string | null>(null);
  useEffect(() => {
    if (!presenting || !current || lastPass.current === current.passId) return;
    lastPass.current = current.passId;
    onSlidePass(current.passId);
  }, [presenting, current?.passId]);

  const { follow, changeFollow, takeInHand } = useFollowMusic({ chart, music, itemId, locked, presenting, slide, line, show });

  function go(by: 1 | -1) {
    if (!presenting) return;
    takeInHand();
    const to = stepSlide(slides, slide, by);
    if (to !== null) return show({ ...presenting, itemId, slide: to, line: undefined });
    if (by > 0) next?.();
    else if (previous) {
      openOnLastSlide = true;
      previous();
    }
  }
  useSlideKeys(!!presenting && !locked, go);
  // A deck's slide that moves on by itself (PowerPoint's "After"): to its next slide, never into the next item.
  // The server counts it (issue #895); an older one, or a room on its own, leaves it to the devices.
  useDeckAdvance(current, sync.session?.auto === undefined && !!deck && !!presenting && presenting.itemId === itemId && !presenting.black && !locked, () => {
    const to = stepSlide(slides, slide, 1);
    if (presenting && to !== null) show({ ...presenting, itemId, slide: to, line: undefined });
  });

  if (!presenting) return null;

  return (
    <section className="flex shrink-0 flex-col gap-2 border-t-2 border-t-primary bg-card px-2 py-2 sm:px-4" aria-label={t("screens.presenting")} data-testid="present-panel" data-slide={slide} data-black={String(presenting.black)} data-sending={String(!!sync.sending)}>
      {locked ? <LockedNotice alone={lockedAlone} /> : null}
      <MovesOn disabled={locked} />
      {presenting.itemId === itemId ? <MediaControls slides={slides} presenting={presenting} disabled={locked} onPresent={show} /> : null}
      <fieldset disabled={locked} className="contents">
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" className="size-12 shrink-0" onClick={() => go(-1)} aria-label={t("screens.previousSlide")} data-testid="present-previous">
            <ChevronLeft />
          </Button>
          <SlideShown
            presenting={presenting}
            place={slidePlace(t, slides, slide)}
            screens={screens.length}
            lines={current?.lines ?? []}
            line={line}
            // A song's line: tapped, it's the one sung (issue #561), marked on every device in the session.
            onLine={
              chart
                ? (index) => {
                    takeInHand();
                    show({ ...presenting, itemId, slide, line: index });
                  }
                : null
            }
          />
          <Button
            type="button"
            variant={presenting.black ? "default" : "outline"}
            size="icon"
            className="size-12 shrink-0"
            aria-pressed={presenting.black}
            onClick={() => show({ ...presenting, itemId, slide, black: !presenting.black })}
            aria-label={t("screens.blackButton")}
            title={t("screens.blackButton")}
            data-testid="present-black"
          >
            <MonitorOff />
          </Button>
          <Button type="button" size="icon" className="size-12 shrink-0" onClick={() => go(1)} aria-label={t("screens.nextSlide")} data-testid="present-next">
            <ChevronRight />
          </Button>
        </div>
      </fieldset>
      {/* The song's sections, to jump to one: V1 C V2 C B C. */}
      <div className="flex items-center gap-1.5 overflow-x-auto">
        {steps.map((step) => {
          const first = slides.findIndex((one) => one.passId === step.passId);
          if (first < 0) return null;
          return (
            <SectionChip
              key={step.passId}
              step={step}
              here={current?.passId === step.passId}
              disabled={locked}
              onClick={() => {
                takeInHand();
                show({ ...presenting, itemId, slide: first, line: undefined, black: false });
              }}
            />
          );
        })}
        {chart && music ? <FollowButton follow={follow} waiting={follow && !music.position} disabled={locked} onChange={changeFollow} /> : null}
        {manage}
      </div>
    </section>
  );
}

/**
 * What the screens show (`presenting`, null when nothing is presented here),
 * and `show` to change it, with what the slides say (issue #247): a screen
 * whose own differ shows no words rather than the wrong ones. What was last
 * sent counts until the session says so (or otherwise): a pedal pressed
 * twice quickly goes two slides on.
 */
function usePresenting(slides: ReturnType<typeof setItemSlides>) {
  const sync = useLive();
  const { present } = useOperatorHost();
  const confirmed = sync.ready && (sync.leading || sync.canPresent) ? (sync.session?.presenting ?? null) : null;
  const [sent, setSent] = useState<SyncPresenting | null>(null);
  useEffect(() => {
    // Dropped once the session has it (an echo of something else - the song changing - isn't it), or once nobody's presenting.
    if (!confirmed || (sent && samePresenting(confirmed, sent))) setSent(null);
  }, [confirmed]);
  const presenting = confirmed ? (sent ?? confirmed) : null;
  const show = (next: SyncPresenting) => {
    const keyed = { ...next, slideKey: slideKey(slides) };
    setSent(keyed);
    present(keyed);
  };
  return { presenting, show };
}

function samePresenting(a: SyncPresenting, b: SyncPresenting): boolean {
  return a.itemId === b.itemId && a.slide === b.slide && a.line === b.line && a.black === b.black;
}

/**
 * Another song opened while presenting: its first slide (its last, stepping
 * back), as black or not as it was. Not when the set itself went on to
 * another (issue #895): this page follows it there.
 */
function useOpensOtherSong(presenting: SyncPresenting | null, itemId: string, slideCount: number, show: (next: SyncPresenting) => void) {
  const { session } = useLive();
  const movedByItself = session?.autoRev !== undefined && session.autoRev === session.presentingRev;
  const opened = useRef<string | null>(null);
  useEffect(() => {
    const another = opened.current !== itemId;
    opened.current = itemId;
    if (!presenting || presenting.itemId === itemId) return;
    if (movedByItself && !another) return;
    const slide = openOnLastSlide ? Math.max(0, slideCount - 1) : 0;
    openOnLastSlide = false;
    show({ itemId, slide, black: presenting.black });
  }, [presenting?.itemId, itemId, slideCount]);
}

/**
 * Follow the music (issue #238): kept on this device; while on, the slide
 * of the words about to be sung, and the line sung on it, sent when they
 * aren't the ones shown. `takeInHand` turns it off (Previous, Next, a line
 * or a section chosen).
 */
function useFollowMusic({
  chart,
  music,
  itemId,
  locked,
  presenting,
  slide,
  line,
  show,
}: {
  chart: RenderedChart | null;
  music: { bars: readonly ChartBar[]; position: (() => number) | null } | null | undefined;
  itemId: string;
  locked: boolean;
  presenting: SyncPresenting | null;
  slide: number;
  line: number | null;
  show: (next: SyncPresenting) => void;
}) {
  const [follow, setFollow] = useState(readFollow);
  const changeFollow = (on: boolean) => {
    setFollow(on);
    saveFollow(on);
  };
  // A song's slides with each line's ID (the same cut as setItemSlides): which line the music is at.
  const slideLines = useMemo(() => (chart ? lyricSlideLines(chart) : null), [chart]);
  const places = useMemo(() => (chart && music ? barBeatPlaces(chart, music.bars) : null), [chart, music?.bars]);
  const following = follow && !!chart && !!music && !!places;
  const latest = useRef({ presenting, slide, line, show });
  latest.current = { presenting, slide, line, show };
  useEffect(() => {
    const position = music?.position;
    if (!following || !position || !chart || !places || !slideLines || locked) return;
    const timer = window.setInterval(() => {
      const { presenting: now, slide: shown, line: shownLine, show: send } = latest.current;
      if (!now || now.black || now.itemId !== itemId) return;
      const to = followMusicAt(chart, music.bars, places, position(), FOLLOW_AHEAD, slideLines);
      if (to === null) return;
      if (to.slide !== shown || to.line !== shownLine) send({ ...now, itemId, slide: to.slide, line: to.line ?? undefined });
    }, 100);
    return () => window.clearInterval(timer);
  }, [following, music?.position, chart, places, slideLines, locked, itemId]);
  // Taken in hand: no longer following the music.
  const takeInHand = () => {
    if (follow) changeFollow(false);
  };
  return { follow, changeFollow, takeInHand };
}

/** Keys and page-turner pedals, while `on`: down or Page Down for the next slide, up or Page Up for the one before. */
function useSlideKeys(on: boolean, go: (by: 1 | -1) => void) {
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (!on) return;
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]") || dialogOpen()) return;
      if (event.key === "ArrowDown" || event.key === "PageDown") goRef.current(1);
      else if (event.key === "ArrowUp" || event.key === "PageUp") goRef.current(-1);
      else return;
      // Before Live's own keys (which would scroll the chart): this is capture.
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [on]);
}

/** Who runs the screens instead (`alone`: locked to them; else the item is theirs to move), and Take back for the leader. */
function LockedNotice({ alone }: { alone: boolean }) {
  const { t } = useTranslation();
  const sync = useLive();
  const { takeScreens } = useOperatorHost();
  const screens = sync.session?.screens;
  const name = screens?.name ?? "";
  return (
    <div className="flex items-center gap-2">
      <p className="flex-1 text-xs text-muted-foreground" data-testid="present-locked">
        {alone ? t(screens?.online === false ? "screens.operator.lockedByOffline" : "screens.operator.lockedBy", { name }) : t("screens.operator.operatorMoves", { name })}
      </p>
      {/* The leader leads the music: overrules whoever runs the screens (issue #561). */}
      {sync.leading ? (
        <Button type="button" variant="outline" size="sm" onClick={() => takeScreens("shared")} data-testid="present-take">
          {t("screens.operator.takeBack")}
        </Button>
      ) : null}
    </div>
  );
}

/** What the screens show now: the slide's place, the screens, and its lines (a song's, to tap the one sung: `onLine`). */
function SlideShown({
  presenting,
  place,
  screens,
  lines,
  line,
  onLine,
}: {
  presenting: SyncPresenting;
  /** Which slide it is, in words. */
  place: string;
  screens: number;
  lines: readonly string[];
  line: number | null;
  onLine: ((index: number) => void) | null;
}) {
  const { t } = useTranslation();
  const sync = useLive();
  return (
    <div className={cn("min-w-0 flex-1 rounded-md border px-3 py-1.5", presenting.black && "bg-neutral-950 text-neutral-500")} data-testid="present-slide">
      <p className="truncate text-[0.7rem] font-semibold tracking-wide text-muted-foreground uppercase">
        {presenting.black ? t("screens.black") : `${place}${screens ? ` · ${t("screens.screenCount", { count: screens })}` : ` · ${t("screens.noScreens")}`}`}
        {/* Not yet confirmed by the server (issue #247): a weak connection, sent again once it's back. */}
        {sync.sending ? <span data-testid="present-sending">{` · ${t("screens.sending")}`}</span> : null}
      </p>
      {lines.length ? (
        lines.map((words, index) =>
          onLine ? (
            <button
              key={index}
              type="button"
              className={cn("block w-full truncate text-left text-sm leading-snug", line === null ? "" : index === line ? "font-semibold text-primary" : "text-muted-foreground hover:text-foreground")}
              aria-current={index === line ? "true" : undefined}
              onClick={() => onLine(index)}
              data-testid="present-line"
            >
              {words}
            </button>
          ) : (
            <p key={index} className="truncate text-sm leading-snug">
              {words}
            </p>
          ),
        )
      ) : (
        <p className="truncate text-sm leading-snug text-muted-foreground italic">{t("screens.noWords")}</p>
      )}
    </div>
  );
}

/** A section of the song to jump to: V1, C, B. */
function SectionChip({ step, here, disabled, onClick }: { step: ReturnType<typeof structureOf>[number]; here: boolean; disabled: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  const name = `${t(`chart.sections.${step.type}`)}${step.number ? ` ${step.number}` : ""}`;
  return (
    <button
      type="button"
      className={cn("h-7 min-w-8 shrink-0 rounded-full border px-2 text-xs font-semibold", here ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
      disabled={disabled}
      onClick={onClick}
      aria-label={t("live.goToPass", { name })}
      aria-current={here ? "step" : undefined}
      data-testid="present-section"
    >
      {t(`live.short.${step.type}`)}
      {step.number ?? ""}
    </button>
  );
}

/** Follow the music, on or off; `waiting` while nothing plays. */
function FollowButton({ follow, waiting, disabled, onChange }: { follow: boolean; waiting: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={cn("flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-semibold", follow ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent")}
      disabled={disabled}
      aria-pressed={follow}
      title={t("screens.followMusicHint")}
      onClick={() => onChange(!follow)}
      data-testid="present-follow"
      data-waiting={waiting ? "" : undefined}
    >
      <AudioLines className="size-3.5" />
      {waiting ? t("screens.followMusicWaiting") : t("screens.followMusic")}
    </button>
  );
}
