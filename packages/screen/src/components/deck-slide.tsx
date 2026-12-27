import { type PointPlace, deckAnimationElements, deckBuildStates, deckElementName, deckPressables, type DeckBuild, type DeckPress, deckColor, deckFirstLineLift, deckListMarkers, deckTabStop, deckGoTos, deckShadowCss, deckSlideName, deckGradientCss, deckMorphPairs, deckOverviewStops, deckPassed, deckPlaces, deckSeenFrom, deckSlideFace, deckSlidesOn, deckTopicLines, deckTopics, contrastRatio, type DeckBackground, type DeckPlace, deckYouTubeEmbed, deckYouTubePicture, mediaPositionAt, playedAudio, deckSlideBuild, deckFont, deckPassageKey, deckPassageText, type DeckBrandView, type DeckCalendars, type DeckPassages, type DeckQuizzes, type DeckDocument, type QuizRunView, type DeckElement, type DeckFileView, type DeckFilter, type DeckLineEnd, type DeckParagraph, type DeckSlide, type DeckTextRun, type DeckTransition } from "@oneverse/core";
import { Volume2 } from "lucide-react";
import { createContext, Fragment, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import { deckAnimatedBoxes, deckMoves, useDeckBuild, useDeckCanvas, useDeckLoops, useDeckMorph, useDeckTransition } from "../lib/deck-motion.js";
import { useDeckLook } from "../lib/deck-brand.js";
import { useDeckEmbeddedFonts, useDeckFonts } from "../lib/deck-fonts.js";
import { useCaptions, useVideoSound } from "../lib/video-tracks.js";
import { useMediaHere, useMediaPlayer, useYouTubePlayer, type MediaHere } from "../lib/media-playback.js";
import { fontMetrics, useFontsLoaded } from "../lib/font-metrics.js";
import { DeckWidgetElement } from "./deck-widget.js";
import { DeckQuizElement, QuizHere, useQuizShown } from "./deck-quiz.js";
import { DeckScale, FilteredMedia } from "./filtered-media.js";
import { DeckPointingHere, placeIn, PointedAt, usePressShown } from "./deck-pointing.js";
import { DeckHtmlPart, DeckHtmlPartMark, DeckPartsHere } from "./deck-html-part.js";
import { DeckGoToHere, DeckHtml, DeckPressHere, DeckStepHere, NO_PRESSES, UNPRESSED } from "./deck-html.js";

/** What a deck's slides are drawn with (issue #646): its files' addresses, and the brand its colours and fonts may name. */
export interface DeckLook {
  files: Pick<DeckFileView, "id" | "url" | "kind">[];
  /** A brand's colours by id (`brand:<id>`); one it doesn't have draws as the default. */
  brandColors?: Record<string, string>;
  /** A brand's fonts by role (`brand:heading`), as CSS families. */
  brandFonts?: Record<string, string>;
  /** The deck's brand kit (issue #648): its colours and fonts where the look doesn't say its own. */
  brand?: DeckBrandView | null;
  /** Its Bible passages' verses, by `deckPassageKey` (issue #648): never in the deck, read with it as their Bibles allow. */
  passages?: DeckPassages;
  /** Its calendars' events, by `deckCalendarKey` (issue #650): read with it, those shown on screens only. */
  calendars?: DeckCalendars;
  /** Its Quiz slides' quizzes (issue #649), by id: sent with the deck, as its viewer may see them. */
  quizzes?: DeckQuizzes;
  /** The runs its quizzes are played with (issue #700), by quiz: their code and answers on the Quiz slides. */
  quizRuns?: Record<string, QuizRunView>;
  /** A passage without its verses shows its reference, faded (the editor), rather than nothing (a screen). */
  placeholders?: boolean;
}

/**
 * Whether the slides drawn inside play what plays online (a YouTube video, issue #688): yes on a screen and in
 * Play; an operator's previews and a presenter's screen say no, so the video plays (and sounds) once, on the
 * screen people watch. Left out: yes.
 */
export const DeckPlaysOnline = createContext(true);

const FALLBACK_FONT = '"Inter Variable", Inter, system-ui, sans-serif';

/**
 * A deck's slide (Oneverse Slides, issue #646), as every screen draws it:
 * laid out in the deck's own canvas units and scaled to fit its box, black
 * around it when the shapes differ - the same on a TV, Pulse, a preview or
 * the editor. Plain DOM: text stays sharp at any size, and a video plays.
 */
export function DeckSlideView({
  deck,
  slide,
  look: given,
  className,
  phase,
  step,
  animate = false,
  wait = 0,
  bare = false,
  transition,
  morphWith,
  children,
}: {
  /** Its size, and the fonts that came with it (drawn before any stand-in). */
  deck: Pick<DeckDocument, "size"> & Partial<Pick<DeckDocument, "fonts" | "slides" | "sections" | "canvas">>;
  slide: DeckSlide;
  look: DeckLook;
  className?: string;
  /** Without its background: drawn on one like it. */
  bare?: boolean;
  /** On a stage: coming in, going out, or still. */
  phase?: "in" | "out" | "still";
  /** Its build's step (issue #652): what its animations have shown, moved or taken away by then. Left out: drawn as made, everything shown (the editor). A still one takes `deckSlideFace`. */
  step?: number;
  /** Play the step's animations when it's the next one, rather than only show where they end. */
  animate?: boolean;
  /** How long its first animations wait as it arrives (its transition's length), in ms. */
  wait?: number;
  /** The transition it comes in with, or (going out) the one the slide after it comes in with: the slide's own, not the template's. */
  transition?: DeckTransition | null;
  /** With a Morph (issue #652) or on the canvas (issue #831): the slide going out (coming in), or the one coming in (going out). */
  morphWith?: DeckSlide | null;
  children?: ReactNode;
}) {
  const goTo = useContext(DeckGoToHere);
  const pressing = useContext(DeckPressHere);
  const pointed = useContext(DeckPointingHere);
  const showPress = usePressShown(slide.id);
  const presses = pressing.lists[slide.id] ?? NO_PRESSES;
  // What was done inside an HTML piece is its own business: it plays no animation, and is no new list, or those that played would again.
  const said = JSON.stringify(presses.filter((one) => !one.act));
  const pressed = useMemo(() => JSON.parse(said) as DeckPress[], [said]);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const parts = useWorkingParts(slide, { runs: (animate || !!pressing.onPress) && phase !== "out" && !given.placeholders, arrives: animate && phase !== "out", wait, step });
  // A Quiz slide's step is its quiz's (issue #649), not its animations'.
  const build = useMemo(() => (step !== undefined && slide.animations?.length && !slide.quiz ? deckSlideBuild(slide) : null), [slide, step !== undefined]);
  const animated = useMemo(() => deckAnimatedBoxes(build), [build]);
  const [scale, setScale] = useState(0);
  const look = useDeckLook(given);
  useDeckFonts(slide);
  useDeckEmbeddedFonts(deck.fonts, look.files);
  const quiz = useQuizShown(slide, look.quizzes, step, look.quizRuns);
  // Quiz parts moved (issue #700): while people join, how to join fills the place of the media and the answers, big
  // enough to scan from the back; a question without media gives its place to the choices, when it's above them.
  const grow = useMemo(() => {
    if (!quiz) return null;
    const media = slide.elements.find((element) => element.kind === "media");
    const choices = slide.elements.find((element) => element.kind === "choices");
    const join = slide.elements.find((element) => element.kind === "join");
    if (quiz.phase === "join") {
      if (!join || !choices) return null;
      const top = Math.min(choices.y, media?.y ?? choices.y);
      const height = choices.y + choices.h - top;
      const side = Math.min(height, choices.w) * 0.94;
      return { id: join.id, box: { left: choices.x + (choices.w - side) / 2, top: top + (height - side) / 2, width: side, height: side } };
    }
    // A Pin answer's picture takes the answers' place too: it's what's answered on.
    if (quiz.question.kind === "pin" && media && choices && media.y < choices.y) return { id: media.id, box: { top: media.y, height: choices.y + choices.h - media.y, left: Math.min(media.x, choices.x), width: Math.max(media.x + media.w, choices.x + choices.w) - Math.min(media.x, choices.x) } };
    if (quiz.media || !media || !choices || media.y >= choices.y || media.x + media.w <= choices.x || media.x >= choices.x + choices.w) return null;
    return { id: choices.id, box: { top: media.y, height: choices.y + choices.h - media.y } };
  }, [quiz, slide.elements]);
  const { width, height } = deck.size;
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => setScale(Math.min(element.clientWidth / width, element.clientHeight / height) || 0);
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width, height]);
  useDeckBuild(canvas, build, step, deck.size, animate, wait, pressed);
  useDeckLoops(canvas, slide.id, build, step, deck.size, animate, phase === "out", wait, pressed);
  useDeckTransition(box, phase, transition);
  // A Morph: each element's place here and on the other slide (null: only on this one).
  const morphing = transition?.effect === "morph" && !!morphWith && (phase === "in" || phase === "out");
  const plan = useMemo(() => {
    if (!morphing || !morphWith) return null;
    const pairs = phase === "in" ? deckMorphPairs(morphWith, slide) : new Map([...deckMorphPairs(slide, morphWith)].map(([to, from]) => [from, to]));
    const others = new Map(morphWith.elements.map((element) => [element.id, element]));
    return new Map(slide.elements.map((element) => [element.id, { own: element, other: others.get(pairs.get(element.id) ?? "") ?? null }]));
  }, [morphing, morphWith, slide, phase]);
  useDeckMorph(canvas, phase, transition, plan);
  // On the deck's canvas (issue #831): where the view flies from and to.
  const flying = transition?.effect === "canvas" && !!morphWith && !!deck.slides && (phase === "in" || phase === "out");
  const spread = useMemo(() => {
    if (!deck.slides || !(flying || slide.overview || deck.canvas)) return null;
    // An overview needn't be one of the deck's slides: the operator's console draws one of its own.
    const added = slide.overview && !deck.slides.some((one) => one.id === slide.id);
    return deckPlaces({ ...deck, slides: added ? [...deck.slides, slide] : deck.slides });
  }, [deck.slides, deck.sections, deck.canvas, width, height, flying, slide.overview, slide.id]);
  const places = useMemo(() => {
    if (!flying || !spread) return null;
    const [here, there] = [spread.get(slide.id), spread.get(morphWith.id)];
    if (!here || !there) return null;
    return phase === "in" ? { from: there, to: here } : { from: here, to: there };
  }, [flying, morphWith?.id, slide.id, phase]);
  // What's around it there (issue #858): the slides seen on it, and those a flight to it passes.
  const around = useMemo(() => {
    if (!spread || !deck.slides) return null;
    const whole = { ...deck, slides: deck.slides };
    return { on: deckSlidesOn(whole, slide, spread), ...(places && phase === "in" ? deckPassed(whole, morphWith!, slide, spread) : { beside: [], under: [] }) };
  }, [spread, places, slide.id]);
  // Seen from an overview everything's flat: it draws the slide too, and the two must lie on each other.
  const flat = !!slide.overview || !!morphWith?.overview;
  const depths = useMemo(() => new Map(slide.elements.flatMap((element) => (element.depth && !flat ? [[element.id, element.depth] as const] : []))), [slide.elements, flat]);
  useDeckCanvas(canvas, phase, transition, places, deck.size, depths);
  const file = (id: string | undefined) => (id ? look.files.find((one) => one.id === id) : undefined);
  // A YouTube video plays on a slide that's shown and playing its step, not in the editor, a thumbnail or a preview.
  const plays = useContext(DeckPlaysOnline) && animate && !look.placeholders && phase !== "out";
  const color = (value: string | undefined, fallback: string | null = null) => deckColor(value, look.brandColors) ?? fallback;
  const groundOf = ({ background }: DeckSlide) => [deckGradientCss(background.gradient, look.brandColors), color(background.color, "#000000")].filter(Boolean).join(", ");
  const backdropOf = ({ background }: DeckSlide) => {
    const media = file(background.file);
    return media ? <FilterableMedia url={media.url} video={background.kind === "video" || media.kind === "video"} fit={background.fit} loop muted style={{ position: "absolute", inset: 0, opacity: background.opacity }} filter={background.filter} files={look.files} box={{ w: width, h: height }} /> : null;
  };
  const ground = groundOf(slide);
  const backdrop = backdropOf(slide);
  // Going on top of the slide coming: its background fades out as a layer of its own (Morph), or under the coming one's elements (the canvas).
  const over = phase === "out" && (morphing || !!places);
  const sameGround = !!morphWith && JSON.stringify(slide.background) === JSON.stringify(morphWith.background);
  return (
    <QuizHere.Provider value={quiz}>
      <DeckScale.Provider value={scale}>
      <DeckStepHere.Provider value={step ?? 0}>
      <DeckPartsHere.Provider value={parts.works}>
      <div ref={box} className={className} style={{ position: "absolute", inset: 0, overflow: "hidden", zIndex: over ? 1 : undefined }} onClickCapture={showPress ? (event) => pressedAt(event, showPress) : undefined} data-testid="deck-slide" data-slide-id={slide.id} data-phase={phase} data-step={step} data-own-transition={transition ? transition.effect : undefined}>
        <div
          ref={canvas}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width,
            height,
            transform: `translate(-50%, -50%) scale(${scale})`,
            transformOrigin: "center",
            background: over || bare ? undefined : ground,
            overflow: "hidden",
            visibility: scale > 0 ? "visible" : "hidden",
          }}
        >
          {morphing && phase === "out" ? (
            // Going with a Morph, on top of the slide coming: its background fades out (useDeckMorph), at once when they're the same.
            <div data-morph-bg="" style={{ position: "absolute", inset: 0, background: ground, opacity: sameGround ? 0 : undefined }}>
              {backdrop}
            </div>
          ) : over || bare ? null : (
            backdrop
          )}
          {places && phase === "in" && morphWith && !sameGround ? (
            <div data-canvas-ground="" style={{ position: "absolute", inset: 0, background: groundOf(morphWith) }}>
              {backdropOf(morphWith)}
            </div>
          ) : null}
          {around && spread ? (
            <>
              <Around layer="under" deck={deck} slides={around.under} seen={spread} from={slide.id} look={given} ground={slide.background} />
              <Around layer="beside" deck={deck} slides={around.beside} seen={spread} from={slide.id} look={given} ground={slide.background} />
              {slide.overview ? <Overview deck={{ ...deck, slides: deck.slides! }} slide={slide} seen={spread} look={given} ground={color(slide.background.color, "#000000")!} background={(cover) => ({ css: [deckGradientCss(cover.gradient, look.brandColors), color(cover.color, "#000000")].filter(Boolean).join(", "), media: backdropOf({ ...slide, background: cover }) })} brandFont={look.brandFonts?.heading} goTo={phase !== "out" ? goTo : null} /> : null}
            </>
          ) : null}
          <CanvasWorld flying={!!places && depths.size === 0}>
          {slide.elements.map((element) => {
            const drawn = (
              <>
                <Shadow element={element} look={look}>
                  {element.kind === "html" && element.part ? (
                    parts.runs(element.id) ? <DeckHtmlPart element={{ ...element, part: element.part }} url={file(element.file)?.url} place={{ position: "absolute", left: element.x, top: element.y, width: element.w, height: element.h, transform: transformOf(element), opacity: element.opacity }} slideId={slide.id} plays={plays} shown={parts.shown(element.id)} size={{ w: width, h: height }} /> : look.placeholders ? <DeckHtmlPartMark place={{ position: "absolute", left: element.x, top: element.y, width: element.w, height: element.h, transform: transformOf(element) }} /> : null
                  ) : (
                    <Element element={element} look={look} file={file} slideId={slide.id} plays={plays} moves={look.placeholders ? "still" : phase === "out" ? "going" : animate ? "on" : "still"} grow={grow?.id === element.id ? grow.box : null} />
                  )}
                </Shadow>
                {element.kind === "picture" && element.credit ? <Credit element={element} /> : null}
              </>
            );
            // An animated element in a box the size of what its animations move (issue #652), the slide placed back around it.
            const at = animated.get(element.id);
            const own = at ? (
              <div key={element.id} data-anim={element.id} style={{ position: "absolute", left: at.x, top: at.y, width: at.w, height: at.h }}>
                <div data-loop="" style={{ position: "absolute", left: -at.x, top: -at.y, width, height, transformOrigin: "0 0" }}>{drawn}</div>
              </div>
            ) : (
              <Fragment key={element.id}>{drawn}</Fragment>
            );
            // One nearer or farther than its slide (issue #862), in a box a flight moves; there when still too, so a video on it goes on.
            const placed = element.depth ? (
              <div key={element.id} data-depth={element.id} style={{ position: "absolute", inset: 0 }}>
                {own}
              </div>
            ) : (
              own
            );
            // Under a working part (issue #897): out of sight once it works.
            const under = parts.over.has(element.id);
            // In a Morph, each element in a box of the slide's size that useDeckMorph moves.
            return plan || under ? (
              <div key={element.id} data-morph={plan ? element.id : undefined} data-under={under ? "" : undefined} style={{ position: "absolute", inset: 0, visibility: under && parts.over.get(element.id) ? "hidden" : undefined }}>
                {placed}
              </div>
            ) : (
              placed
            );
          })}
          </CanvasWorld>
          {around && spread && !slide.overview ? <Around layer="on" deck={deck} slides={around.on} seen={spread} from={slide.id} look={given} ground={slide.background} /> : null}
          {goTo && deck.slides && phase !== "out" ? [...deckGoTos({ slides: deck.slides }, slide)].map(([elementId, slideId]) => <GoTo key={elementId} element={slide.elements.find((element) => element.id === elementId)!} label={deckSlideName(deck.slides!.find((one) => one.id === slideId)!, "")} onPress={() => goTo(slideId)} />) : null}
          {pressing.onPress && build && phase !== "out" ? <Presses slide={slide} build={build} step={step ?? 0} pressed={pressed} onPress={pressing.onPress} /> : null}
          {children}
          {pointed && phase !== "out" && (animate || pointed.onPoint) ? <PointedAt slideId={slide.id} width={width} height={height} here={pointed} /> : null}
        </div>
      </div>
      </DeckPartsHere.Provider>
      </DeckStepHere.Provider>
      </DeckScale.Provider>
    </QuizHere.Provider>
  );
}

/**
 * A slide's working parts (issue #897): which run here, and what's under them
 * with whether it's hidden by now. A part takes over once it works, and once
 * what it's over has arrived; one that ran goes on as its slide goes.
 */
function useWorkingParts(slide: DeckSlide, { runs, arrives, wait, step }: { runs: boolean; /** Its first animations play as it comes. */ arrives: boolean; wait: number; step: number | undefined }) {
  const list = useMemo(() => slide.elements.flatMap((element) => (element.kind === "html" && element.part ? [{ id: element.id, over: element.part.over }] : [])), [slide.elements]);
  const [working, setWorking] = useState<readonly string[]>([]);
  const works = useCallback((id: string) => setWorking((all) => (all.includes(id) ? all : [...all, id])), []);
  const [arrived, setArrived] = useState<string | null>(null);
  useEffect(() => {
    if (!list.length) return;
    const under = new Set(list.flatMap((one) => one.over));
    let began = 0;
    let end = 0;
    if (arrives)
      for (const { start, delay, duration, kind, target } of slide.animations ?? []) {
        if (start === "click" || kind !== "entrance") break;
        began += delay ?? 0;
        if (under.has(target) || slide.elements.some((element) => element.group === target && under.has(element.id))) end = Math.max(end, began + (duration ?? 0));
      }
    const timer = setTimeout(() => setArrived(slide.id), arrives ? wait + end * 1000 : 0);
    return () => clearTimeout(timer);
  }, [slide.id, wait, arrives]);
  const shown = (id: string) => working.includes(id) && (arrived === slide.id || !!step);
  return { works, shown, runs: (id: string) => runs || working.includes(id), over: new Map(list.flatMap((one) => one.over.map((id) => [id, shown(one.id)] as const))) };
}

/** What an element throws behind it (issue #846), around it as drawn: so it falls the same way however the element is turned. */
function Shadow({ element, look, children }: { element: DeckElement; look: DeckLook; children: ReactNode }) {
  const filter = deckShadowCss(element.shadow, look.brandColors);
  if (!filter) return <>{children}</>;
  return (
    <div data-shadow="" style={{ position: "absolute", inset: 0, filter }}>
      {children}
    </div>
  );
}

/** A slide's elements: moved all together while the view flies over the deck's canvas (issue #831), cut to the slide as they are when it's still (`flying`; not when some are at a depth of their own, on their way back to it). */
function CanvasWorld({ flying, children }: { flying: boolean; children: ReactNode }) {
  // The same box still or flying, so a video on the slide isn't started again when the flight ends.
  return (
    <div data-canvas-world="" style={{ position: "absolute", inset: 0, overflow: flying ? "hidden" : undefined }}>
      {children}
    </div>
  );
}

type Deck = Parameters<typeof DeckSlideView>[0]["deck"];

/** A box of the slide's size at a place on the canvas, as seen from the slide drawn. */
function At({ size, view, place, children, ...rest }: { size: DeckDocument["size"]; view: DeckPlace; place: DeckPlace; children: ReactNode }) {
  return (
    <div {...rest} style={{ position: "absolute", inset: 0, transform: deckSeenFrom(view, place, size) }}>
      {children}
    </div>
  );
}

/** Other slides where they are on the canvas, seen from one of them (issue #858): still, at the step with the most on it, playing nothing. */
function Around({ layer, deck, slides, seen, from, look, ground }: { layer: "under" | "beside" | "on"; deck: Deck; slides: DeckSlide[]; seen: Map<string, DeckPlace>; from: string; look: DeckLook; ground: DeckBackground }) {
  if (slides.length === 0) return null;
  return (
    <div data-canvas-around={layer} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {slides.map((slide) => (
        <At key={slide.id} size={deck.size} view={seen.get(from)!} place={seen.get(slide.id)!}>
          <StillSlide deck={deck} slide={slide} look={look} ground={ground} />
        </At>
      ))}
    </div>
  );
}

function StillSlide({ deck, slide, look, ground }: { deck: Deck; slide: DeckSlide; look: DeckLook; /** What it's on: not drawn again behind it when it's the same (issue #859). */ ground: DeckBackground }) {
  return (
    <DeckPlaysOnline.Provider value={false}>
      <DeckGoToHere.Provider value={null}>
        <DeckPressHere.Provider value={UNPRESSED}>
        <DeckPointingHere.Provider value={null}>
        <DeckSlideView deck={{ size: deck.size, fonts: deck.fonts }} slide={slide} look={look} step={deckSlideFace(slide)} bare={JSON.stringify(slide.background) === JSON.stringify(ground)} />
        </DeckPointingHere.Provider>
        </DeckPressHere.Provider>
      </DeckGoToHere.Provider>
    </DeckPlaysOnline.Provider>
  );
}

/** The whole canvas on an overview (issue #858): each topic's slides under its name, or its cover; whoever presents presses one to go there. */
function Overview({ deck, slide, seen, look, ground, background, brandFont, goTo }: { deck: Deck & Pick<DeckDocument, "slides">; slide: DeckSlide; seen: Map<string, DeckPlace>; look: DeckLook; ground: string; background: (cover: DeckBackground) => { css: string; media: ReactNode }; brandFont?: string; goTo: ((slideId: string) => void) | null }) {
  const { size } = deck;
  const view = seen.get(slide.id)!;
  const topics = deckTopics(deck).filter((topic) => topic.slides.some((one) => !one.hidden));
  const lines = deckTopicLines(deck);
  // On the big slide of a dive, the details say what they are themselves.
  const [big] = deck.canvas?.layout === "dive" ? topics : [];
  const covered = new Set(topics.flatMap((topic) => (topic.section?.cover ? topic.slides.map((one) => one.id) : [])));
  const font = `${brandFont ? `${brandFont}, ` : ""}${FALLBACK_FONT}`;
  return (
    <>
      <div data-canvas-around="overview" style={{ position: "absolute", inset: 0 }}>
        {lines.length ? (
          <svg width={size.width} height={size.height} viewBox={`${-size.width / 2} ${-size.height / 2} ${size.width} ${size.height}`} style={{ position: "absolute", inset: 0 }} aria-hidden data-testid="topic-lines">
            {lines.map((line, index) => (
              <polyline key={index} points={line.map(([x, y]) => `${((x - view.x) / view.scale) * size.width},${((y - view.y) / view.scale) * size.height}`).join(" ")} fill="none" stroke={inkOn(ground)} strokeOpacity={0.35} strokeWidth={size.width * 0.0016} strokeLinejoin="round" />
            ))}
          </svg>
        ) : null}
        {deckSlidesOn(deck, slide, seen)
          .filter((one) => !covered.has(one.id))
          .map((one) => (
            <At key={one.id} size={size} view={view} place={seen.get(one.id)!}>
              <StillSlide deck={deck} slide={one} look={look} ground={slide.background} />
              {/* On its own colour, it's its outline that says it's a slide. */}
              {JSON.stringify(one.background) === JSON.stringify(slide.background) ? <div style={{ position: "absolute", inset: 0, border: `${size.width * 0.004}px solid ${inkOn(ground)}`, opacity: 0.3 }} /> : null}
            </At>
          ))}
        {topics.map(({ section, place }) => {
          if (!section) return null;
          const cover = section.cover ? background(section.cover) : null;
          return (
            <At key={section.id} size={size} view={view} place={place}>
              {cover ? (
                <div data-testid="topic-cover" style={{ position: "absolute", inset: 0, overflow: "hidden", borderRadius: size.height * 0.03, background: cover.css, display: "flex", alignItems: "center", justifyContent: "center", padding: size.width * 0.06 }}>
                  {cover.media}
                  {/* A picture is dimmed, so its name reads on any. */}
                  {cover.media ? <div style={{ position: "absolute", inset: 0, background: "rgba(0, 0, 0, 0.4)" }} /> : null}
                  <span style={{ position: "relative", color: cover.media ? "#ffffff" : inkOn(deckColor(section.cover!.color, look.brandColors) ?? "#000000"), font: `600 ${size.height * 0.15}px/1.15 ${font}`, textAlign: "center", overflowWrap: "anywhere" }}>{section.name}</span>
                </div>
              ) : big && section !== big.section ? null : (
                <span data-testid="topic-name" style={{ position: "absolute", left: 0, right: 0, bottom: "100%", padding: `0 ${size.width * 0.02}px`, color: inkOn(ground), font: `600 ${size.height * 0.1}px/1.3 ${font}`, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {section.name}
                </span>
              )}
            </At>
          );
        })}
      </div>
      {goTo ? (
        <div data-canvas-around="press" style={{ position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none" }}>
          {deckOverviewStops(deck).map(({ topic, slide: to }) => (
            <At key={`${topic ? "topic" : "slide"}-${to.id}`} size={size} view={view} place={topic?.place ?? seen.get(to.id)!}>
              <button
                type="button"
                aria-label={topic?.section?.name ?? deckSlideName(to, "")}
                onClick={(event) => {
                  event.stopPropagation();
                  goTo(to.id);
                }}
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", background: "transparent", border: 0, padding: 0, cursor: "pointer", pointerEvents: "auto" }}
                data-testid={topic ? "overview-topic" : "overview-stop"}
                data-slide-id={to.id}
              />
            </At>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** Black or white, whichever reads better on a colour. */
const inkOn = (color: string) => (contrastRatio("#ffffff", color) >= contrastRatio("#111111", color) ? "#ffffff" : "#111111");

/** Something on the slide that reacts was pressed (issue #890): shown where, or in its middle when a key did it. */
function pressedAt(event: MouseEvent<HTMLElement>, show: (place: PointPlace) => void) {
  const on = (event.target as Element).closest("[data-reacts]")?.getBoundingClientRect();
  if (!on) return;
  show(placeIn(event.currentTarget.getBoundingClientRect(), event.detail ? event.clientX : on.left + on.width / 2, event.detail ? event.clientY : on.top + on.height / 2));
}

/** Over an element that goes to another slide (issue #768), what whoever presents presses. */
function GoTo({ element, label, onPress }: { element: DeckElement; label: string; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onPress();
      }}
      style={{ position: "absolute", left: element.x, top: element.y, width: element.w, height: element.h, transform: transformOf(element), background: "transparent", border: 0, padding: 0, cursor: "pointer" }}
      data-testid="deck-go-to"
      data-reacts=""
    />
  );
}

/** What starts an animation when it's pressed (issue #832), where it is by now; nothing to press while it isn't there, or opens a slide. */
function Presses({ slide, build, step, pressed, onPress }: { slide: DeckSlide; build: DeckBuild; step: number; pressed: readonly DeckPress[]; onPress: (on: string, step: number) => void }) {
  const states = deckBuildStates(build, step, true, pressed);
  return deckPressables(build).map((on) => {
    const elements = deckAnimationElements(slide, on).filter((element) => states.get(element.id)?.shown !== false && !element.goTo);
    if (elements.length === 0) return null;
    const { dx, dy } = states.get(elements[0]!.id) ?? { dx: 0, dy: 0 };
    const [left, top] = [Math.min(...elements.map((one) => one.x)), Math.min(...elements.map((one) => one.y))];
    const [right, bottom] = [Math.max(...elements.map((one) => one.x + one.w)), Math.max(...elements.map((one) => one.y + one.h))];
    const words = elements.flatMap((element) => (element.kind === "text" ? element.paragraphs.flatMap((paragraph) => paragraph.runs.map((run) => run.text)) : [])).join(" ");
    const name = words.trim().slice(0, 80) || deckElementName(elements[0]!);
    return (
      <button
        key={on}
        type="button"
        aria-label={name}
        title={name}
        onClick={(event) => {
          event.stopPropagation();
          onPress(on, step);
        }}
        style={{ position: "absolute", left: left + dx, top: top + dy, width: right - left, height: bottom - top, transform: elements.length === 1 ? transformOf(elements[0]!) : undefined, background: "transparent", border: 0, padding: 0, cursor: "pointer" }}
        data-testid="deck-press"
        data-reacts=""
        data-press={on}
      />
    );
  });
}

/**
 * Who took a picture (a free picture's credit, issue #648): small in its
 * bottom right corner, turned with it, readable on any picture.
 */
function Credit({ element }: { element: Extract<DeckElement, { kind: "picture" }> }) {
  // About 1.6% of the slide's height on a 1080 one, smaller on a small picture.
  const size = Math.max(10, Math.min(18, element.h / 12));
  return (
    <div
      style={{ position: "absolute", left: element.x, top: element.y, width: element.w, height: element.h, transform: element.rotate ? `rotate(${element.rotate}deg)` : undefined, display: "flex", alignItems: "flex-end", justifyContent: "flex-end", pointerEvents: "none", opacity: element.opacity }}
      data-element="credit"
    >
      <span style={{ margin: size * 0.6, padding: `${size * 0.15}px ${size * 0.45}px`, borderRadius: size * 0.3, background: "rgba(0, 0, 0, 0.45)", color: "rgba(255, 255, 255, 0.9)", font: `500 ${size}px/1.2 ${FALLBACK_FONT}`, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "90%" }}>{element.credit}</span>
    </div>
  );
}

function Element({ element, look, file, slideId, plays, moves, grow }: { /** What moves by itself on it: on its way, on with what it was doing as its slide goes, or as it is (the editor, a thumbnail). */ moves: "on" | "going" | "still"; slideId: string; element: DeckElement; look: DeckLook; file: (id: string | undefined) => DeckLook["files"][number] | undefined; plays: boolean; /** A Quiz slide's part in another place (issue #700): its choices in the media's too, how to join while people join. */ grow?: { left?: number; top: number; width?: number; height: number } | null }) {
  const place: CSSProperties = {
    position: "absolute",
    left: element.x,
    top: element.y,
    width: element.w,
    height: element.h,
    opacity: element.opacity,
    transform: transformOf(element),
  };
  const color = (value: string | undefined) => deckColor(value, look.brandColors) ?? undefined;
  const clipId = `deck-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const gradientId = `${clipId}-fill`;
  const lift = useDeckTextLift(element.kind === "text" ? element : null, look);
  // Run by whoever presents (issue #995): where people watch, it says how it goes too.
  const run = useMediaHere(slideId, element.id);
  const here = useMemo(() => (run && !plays ? { ...run, report: undefined } : run), [run, plays]);
  // The languages of a video's file (issue #996): the original's sound unless another is picked, no subtitles until some are.
  const film = useRef<HTMLVideoElement>(null);
  const sound = element.kind === "video" && plays ? (file(playedAudio(element, here?.playback?.audio) ?? undefined)?.url ?? null) : null;
  const captions = element.kind === "video" && element.captions?.some((one) => one.file === here?.playback?.captions) ? (file(here!.playback!.captions)?.url ?? null) : null;
  if (element.kind === "text") {
    // An empty box (a page template's, issue #680) says what goes in it in the editor, and isn't drawn on screens.
    if (element.placeholder && deckTextIsEmpty(element)) {
      if (!look.placeholders) return null;
      return (
        <div style={{ ...place, ...deckTextBoxStyle(element, look, lift) }} data-element="text" data-empty="">
          <p style={{ ...deckParagraphStyle(element.paragraphs[0] ?? { runs: [] }, true, false, element.size), opacity: 0.45 }}>{element.placeholder}</p>
        </div>
      );
    }
    return (
      <div style={{ ...place, ...deckTextBoxStyle(element, look, lift) }} data-element="text">
        <Paragraphs paragraphs={element.paragraphs} size={element.size} look={look} />
      </div>
    );
  }
  if (element.kind === "shape" && element.holds) {
    // A place for a picture or a video (issue #680): shown in the editor, waiting for one; nothing on screens.
    if (!look.placeholders) return null;
    return <Holder element={element} place={place} color={color} />;
  }
  if (element.kind === "widget") return <DeckWidgetElement element={element} slideId={slideId} place={place} text={{ fontFamily: fontOf(element.font, look), ...faceOf(element.font) }} color={color} sample={!!look.placeholders} calendars={look.calendars} />;
  if (element.kind === "passage") return <Passage element={element} look={look} style={place} />;
  if (element.kind === "question" || element.kind === "choices" || element.kind === "join" || element.kind === "countdown" || element.kind === "media")
    return <DeckQuizElement element={element} place={grow ? { ...place, ...grow } : place} text={(font) => ({ fontFamily: fontOf(font, look), ...faceOf(font) })} color={color} placeholders={!!look.placeholders} plays={plays} />;
  if ((element.kind === "picture" && (element.crop || element.zoom || (element.path && element.pathBox))) || ((element.kind === "picture" || element.kind === "video") && element.filter)) {
    // Part of it shown (cropped), cut to a drawn shape, slowly zoomed, or changed by a filter: the picture placed in a box that cuts it, wider than
    // it when cropped at the sides (an app's base styles keep a picture within its box: not this one).
    const media = file(element.file);
    if (!media) return null;
    const picture = element.kind === "picture" ? element : null;
    const { l = 0, t = 0, r = 0, b = 0 } = picture?.crop ?? {};
    const across = 1 - l - r;
    const down = 1 - t - b;
    const [pw, ph] = picture?.pathBox ?? [1, 1];
    return (
      <div style={{ ...place, overflow: "hidden", borderRadius: picture?.round ? "50%" : picture?.radius, clipPath: picture?.path ? `url(#${clipId})` : undefined }}>
        {picture?.path ? (
          <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden>
            <clipPath id={clipId} clipPathUnits="objectBoundingBox">
              <path d={picture.path} transform={`scale(${1 / pw} ${1 / ph})`} />
            </clipPath>
          </svg>
        ) : null}
        <SlowZoom id={element.id} zoom={picture?.zoom} moves={moves}>
          <FilterableMedia url={media.url} video={!picture} fit={element.fit} loop={element.kind === "video" && element.loop} muted={element.kind !== "video" || (here?.playback?.muted ?? element.muted) || !plays} here={here} start={element.kind === "video" ? element.start : undefined} end={element.kind === "video" ? element.end : undefined} filter={element.filter} files={look.files} box={element} crop={picture?.crop} style={{ position: "absolute", left: `${(-l / across) * 100}%`, top: `${(-t / down) * 100}%`, width: `${100 / across}%`, height: `${100 / down}%`, maxWidth: "none", maxHeight: "none" }} film={film} sound={sound} />
        </SlowZoom>
        {captions ? <Captions film={film} url={captions} height={element.h} /> : null}
      </div>
    );
  }
  if (element.kind === "sound") {
    // A sound (issue #722): heard while its slide shows on a screen, never seen there; the editor shows where it is.
    const media = file(element.file);
    if (!media) return null;
    if (plays) return <Sound url={media.url} here={here} loop={element.loop} start={element.start} end={element.end} />;
    if (!look.placeholders) return null;
    const side = Math.min(element.w, element.h);
    return (
      <div style={{ ...place, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: side * 0.2, background: "rgba(128,128,128,0.35)", color: "#ffffff" }} data-element="sound">
        <Volume2 style={{ width: side * 0.6, height: side * 0.6 }} aria-hidden />
      </div>
    );
  }
  if (element.kind === "picture" || element.kind === "video") {
    const media = file(element.file);
    return media ? (
      <>
        <Media url={media.url} video={element.kind === "video"} fit={element.fit} loop={element.kind === "video" && element.loop} muted={element.kind !== "video" || (here?.playback?.muted ?? element.muted) || !plays} here={here} start={element.kind === "video" ? element.start : undefined} end={element.kind === "video" ? element.end : undefined} style={element.kind === "picture" && (element.round || element.radius) ? { ...place, borderRadius: element.round ? "50%" : element.radius } : place} film={film} sound={sound} />
        {captions ? (
          <div style={place}>
            <Captions film={film} url={captions} height={element.h} />
          </div>
        ) : null}
      </>
    ) : null;
  }
  if (element.kind === "youtube") return <YouTube element={element} place={place} plays={plays} here={here} />;
  if (element.kind === "html") return <DeckHtml element={element} url={file(element.file)?.url} place={place} slideId={slideId} plays={plays} />;
  if (element.shape === "line") {
    // A level or upright line has no height or width: its drawing gets one, the line staying where it is.
    const w = Math.max(element.w, 1);
    const h = Math.max(element.h, 1);
    const width = element.strokeWidth ?? 4;
    const stroke = color(element.stroke) ?? "#ffffff";
    return (
      <svg style={{ ...place, width: w, height: h, overflow: "visible" }} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
        <line {...lineBetween(element.w, element.h, width, element.start, element.end)} stroke={stroke} strokeWidth={width} strokeDasharray={dashOf(element.dash, width)} strokeLinecap={element.dash === "dot" ? "round" : undefined} vectorEffect="non-scaling-stroke" />
        {element.start ? <LineEndMark end={element.start} x={0} y={0} angle={Math.atan2(-element.h, -element.w)} width={width} color={stroke} /> : null}
        {element.end ? <LineEndMark end={element.end} x={element.w} y={element.h} angle={Math.atan2(element.h, element.w)} width={width} color={stroke} /> : null}
      </svg>
    );
  }
  if (element.shape === "path" && element.path && element.pathBox) {
    const [w, h] = element.pathBox;
    return (
      <svg style={{ ...place, overflow: "visible" }} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
        {element.gradient ? <SvgGradient id={gradientId} gradient={element.gradient} brandColors={look.brandColors ?? {}} /> : null}
        <path
          d={element.path}
          fill={element.gradient && gradientId ? `url(#${gradientId})` : (color(element.fill) ?? "none")}
          stroke={color(element.stroke) ?? "none"}
          strokeWidth={element.stroke ? (element.strokeWidth ?? 4) : undefined}
          strokeDasharray={element.stroke ? dashOf(element.dash, element.strokeWidth ?? 4) : undefined}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  return (
    <div
      style={{
        ...place,
        background: deckGradientCss(element.gradient, look.brandColors) ?? color(element.fill),
        border: element.stroke ? `${element.strokeWidth ?? 4}px ${element.dash === "dot" ? "dotted" : element.dash === "dash" ? "dashed" : "solid"} ${color(element.stroke)}` : undefined,
        borderRadius: element.shape === "ellipse" ? "50%" : element.radius,
        boxSizing: "border-box",
      }}
      aria-hidden
    />
  );
}

/**
 * A Bible passage's piece (issue #648): its verses as its Bible gives them,
 * cut as every client cuts them, a verse's number small and raised. Nothing
 * when they can't be shown here - or, in the editor, its reference, faded.
 */
function Passage({ element, look, style }: { element: Extract<DeckElement, { kind: "passage" }>; look: DeckLook; style: CSSProperties }) {
  const passage = look.passages?.[deckPassageKey(element)];
  const shown = deckPassageText(element, passage);
  // Its Bible's copyright (or name) with its verses, as a passage item's shows (issue #301).
  const credit = passage?.bible ? passage.bible.copyright || passage.bible.name : null;
  if (!shown && !look.placeholders) return null;
  const box: CSSProperties = {
    ...style,
    display: "flex",
    flexDirection: "column",
    justifyContent: element.valign === "middle" ? "center" : element.valign === "bottom" ? "flex-end" : "flex-start",
    textAlign: element.align,
    fontFamily: fontOf(element.font, look),
    ...faceOf(element.font),
    fontSize: element.size,
    color: deckColor(element.color, look.brandColors) ?? undefined,
    lineHeight: element.lineHeight ?? 1.25,
    background: deckColor(element.fill, look.brandColors) ?? undefined,
    overflowWrap: "break-word",
  };
  if (!shown)
    return (
      <div style={{ ...box, opacity: 0.45 }} data-element="passage" data-reference={element.reference} data-empty="">
        <p style={{ margin: 0 }}>{element.reference}</p>
      </div>
    );
  return (
    <div style={{ ...box, position: "absolute" }} data-element="passage" data-reference={element.reference}>
      {credit ? (
        <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, transform: "translateY(110%)", fontSize: Math.max(10, element.size * 0.28), lineHeight: 1.2, opacity: 0.6, textAlign: element.align, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} data-passage-credit="">
          {credit}
        </span>
      ) : null}
      {shown.lines.map((line, index) => {
        const marks = (shown.numbers ?? []).filter((mark) => mark.line === index).sort((a, b) => a.from - b.from);
        const pieces: ReactNode[] = [];
        let at = 0;
        for (const mark of marks) {
          if (mark.from > at) pieces.push(line.slice(at, mark.from));
          pieces.push(
            <sup key={mark.from} style={{ fontSize: "0.55em", opacity: 0.75, verticalAlign: "0.6em", lineHeight: 0 }} data-verse-number="">
              {line.slice(mark.from, mark.to)}
            </sup>,
          );
          at = mark.to;
        }
        pieces.push(line.slice(at));
        return (
          <p key={index} style={{ margin: 0 }}>
            {pieces}
          </p>
        );
      })}
    </div>
  );
}

/** How long or wide a line's end is, against the line's width (PowerPoint's sizes). */
const END_SIZE = { small: 2, medium: 3, large: 5 } as const;
/** Ends that cover the line's tip: the line stops short of them, so its square end doesn't show past them. */
const COVERING: DeckLineEnd["kind"][] = ["triangle", "stealth"];

/** A line from its top left to its bottom right, stopping short of a covering end. */
function lineBetween(w: number, h: number, width: number, start: DeckLineEnd | undefined, end: DeckLineEnd | undefined) {
  const length = Math.hypot(w, h) || 1;
  const back = (mark: DeckLineEnd | undefined) => (mark && COVERING.includes(mark.kind) ? Math.min(length / 2, (END_SIZE[mark.length] * Math.max(width, 1)) / 2) : 0);
  const from = back(start) / length;
  const to = back(end) / length;
  return { x1: w * from, y1: h * from, x2: w * (1 - to), y2: h * (1 - to) };
}

/** An arrowhead (or diamond, or dot) with its tip at a line's end, pointing away along `angle`. */
function LineEndMark({ end, x, y, angle, width, color }: { end: DeckLineEnd; x: number; y: number; angle: number; width: number; color: string }) {
  const line = Math.max(width, 1);
  const long = END_SIZE[end.length] * line;
  const wide = END_SIZE[end.width] * line;
  const shape =
    end.kind === "oval" ? (
      <ellipse cx={0} cy={0} rx={long / 2} ry={wide / 2} fill={color} />
    ) : end.kind === "diamond" ? (
      <polygon points={`${long / 2},0 0,${wide / 2} ${-long / 2},0 0,${-wide / 2}`} fill={color} />
    ) : end.kind === "arrow" ? (
      <polyline points={`${-long},${wide / 2} 0,0 ${-long},${-wide / 2}`} fill="none" stroke={color} strokeWidth={line} strokeLinejoin="miter" />
    ) : end.kind === "stealth" ? (
      <polygon points={`0,0 ${-long},${wide / 2} ${-long * 0.6},0 ${-long},${-wide / 2}`} fill={color} />
    ) : (
      <polygon points={`0,0 ${-long},${wide / 2} ${-long},${-wide / 2}`} fill={color} />
    );
  return <g transform={`translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`}>{shape}</g>;
}

/** An element turned, then mirrored, about its middle: PowerPoint's order. */
function transformOf(element: DeckElement): string | undefined {
  const parts = [element.rotate ? `rotate(${element.rotate}deg)` : "", element.flip ? `scale(${element.flip.includes("h") ? -1 : 1}, ${element.flip.includes("v") ? -1 : 1})` : ""].filter(Boolean);
  return parts.length ? parts.join(" ") : undefined;
}

const dashOf = (dash: "dash" | "dot" | undefined, width: number) => (dash === "dash" ? `${width * 4} ${width * 3}` : dash === "dot" ? `0 ${width * 2}` : undefined);

/** A text box's paragraphs, each list item after its bullet or number (`deckListMarkers`). */
function Paragraphs({ paragraphs, size, look }: { paragraphs: DeckParagraph[]; size: number; look: DeckLook }) {
  const markers = deckListMarkers(paragraphs);
  return (
    <>
      {paragraphs.map((paragraph, index) => {
        const marker = markers[index];
        return (
          <p key={index} style={deckParagraphStyle(paragraph, index === 0, !!marker, size)}>
            {marker ? (
              <span style={{ display: "inline-block", minWidth: "var(--deck-marker)", textIndent: 0, textAlign: "left" }}>
                <span style={deckMarkerStyle(paragraph, size, look)}>{deckMarkerPicture(paragraph, look) ? <img src={deckMarkerPicture(paragraph, look)} alt="" draggable={false} style={{ display: "inline-block", height: `${MARKER_PICTURE_SIZE}em`, width: "auto", maxWidth: "none", verticalAlign: "middle" }} /> : marker}</span>
              </span>
            ) : null}
            <Runs paragraph={paragraph} size={size} look={look} />
          </p>
        );
      })}
    </>
  );
}

/** A paragraph's words. Tabs that stop where the paragraph says are placed once its words are laid out. */
function Runs({ paragraph, size, look }: { paragraph: DeckParagraph; size: number; look: DeckLook }) {
  const end = useRef<HTMLSpanElement>(null);
  const loaded = useFontsLoaded();
  const placed = !!(paragraph.tabs?.length || paragraph.tabEvery) && paragraph.runs.some((run) => run.text.includes("\t"));
  useLayoutEffect(() => {
    if (placed && end.current) placeTabs(end.current, paragraph);
  }, [placed, paragraph, look, loaded]);
  return (
    <>
      {paragraph.runs.map((run, at) => (
        <span key={at} style={deckRunStyle(run, look, paragraph, size)}>
          {placed ? run.text.split("\t").flatMap((words, part) => (part ? [<span key={part} data-tab="" style={{ display: "inline-block" }} />, words] : [words])) : run.text}
          {/* A paragraph with no words, or a last line with none, takes its line's room, as in the editor. */}
          {at === paragraph.runs.length - 1 && /(^|\n)$/.test(run.text) ? <br /> : null}
        </span>
      ))}
      {placed ? <span ref={end} /> : null}
    </>
  );
}

/** How wide a tab starting `at` is, with `words` as wide as what comes after it. */
export function deckTabWidth(paragraph: DeckParagraph, at: number, words: number): number {
  const stop = deckTabStop(paragraph, at);
  return Math.max(0, stop.at - at - (stop.align === "right" ? words : stop.align === "center" ? words / 2 : 0));
}

/** Gives a paragraph's tabs their widths, first to last: up to the next place they stop, or what the words after them leave of it for a stop those end at or are centred on. */
function placeTabs(end: HTMLElement, paragraph: DeckParagraph) {
  const tabs = [...end.parentElement!.querySelectorAll<HTMLElement>("[data-tab]")];
  for (const tab of tabs) tab.style.width = "0px";
  tabs.forEach((tab, index) => {
    const at = tab.offsetLeft;
    const next = tabs[index + 1] ?? end;
    // An empty tab stands on its line's baseline, which what's on the same line reaches down to.
    const baseline = tab.offsetTop + tab.offsetHeight;
    const words = next.offsetTop <= baseline + 1 && next.offsetTop + next.offsetHeight >= baseline - 1 ? next.offsetLeft - at : 0;
    tab.style.width = `${deckTabWidth(paragraph, at, words)}px`;
  });
}

/** YouTube's own player, made here rather than drawn: its API takes it away itself. */
function YouTubeFrame({ element, place, here }: { element: Extract<DeckElement, { kind: "youtube" }>; place: CSSProperties; here: MediaHere | null }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // As it came up: what's asked of it later goes through its player.
  const came = useRef(here);
  const run = !!here;
  const src = useMemo(() => {
    const playback = came.current?.playback;
    const start = playback ? Math.floor(mediaPositionAt(playback, element, Date.now() + came.current!.offset)) : element.start;
    return deckYouTubeEmbed({ ...element, start, muted: playback?.muted ?? element.muted }, run ? { origin: window.location.origin, waits: playback?.playing === false } : {});
  }, [element.video, element.start, element.end, element.loop, element.muted, run]);
  useLayoutEffect(() => {
    const made = document.createElement("iframe");
    Object.assign(made, { src, allow: "autoplay; encrypted-media; picture-in-picture", referrerPolicy: "strict-origin-when-cross-origin", title: "YouTube", tabIndex: -1 });
    Object.assign(made.dataset, { element: "youtube", video: element.video });
    Object.assign(made.style, { width: "100%", height: "100%", border: "0", background: "#000", display: "block" });
    box.current!.append(made);
    frame.current = made;
    return () => made.remove();
  }, [src]);
  useYouTubePlayer(frame, src, here?.playback?.muted ?? element.muted, element, here);
  return <div ref={box} style={place} />;
}

/**
 * A YouTube video (issue #688), in YouTube's own player as its terms ask, while the slide plays and the device is
 * online; otherwise its picture with a play mark (offline, it says the video needs the internet).
 */
function YouTube({ element, place, plays, here }: { element: Extract<DeckElement, { kind: "youtube" }>; place: CSSProperties; plays: boolean; here: MediaHere | null }) {
  const online = useOnline();
  const [pictureFailed, setPictureFailed] = useState(false);
  if (plays && online) return <YouTubeFrame key={element.video} element={element} place={place} here={here} />;
  const mark = Math.max(24, Math.min(element.w, element.h) * 0.2);
  return (
    <div style={{ ...place, background: "#000", overflow: "hidden", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: mark * 0.25 }} data-element="youtube" data-video={element.video} data-still="">
      {pictureFailed ? null : <img src={deckYouTubePicture(element.video)} alt="" draggable={false} onError={() => setPictureFailed(true)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", maxWidth: "none" }} />}
      <svg width={mark * 1.4} height={mark} viewBox="0 0 28 20" style={{ position: "relative" }} aria-hidden>
        <rect width="28" height="20" rx="5" fill="#ff0033" />
        <path d="M11 5.5 L19 10 L11 14.5 Z" fill="#ffffff" />
      </svg>
      {plays && !online ? (
        // Offline: no words to translate on a screen, the network crossed out under the mark.
        <svg width={mark * 0.6} height={mark * 0.6} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" style={{ position: "relative" }} data-testid="youtube-offline" aria-hidden>
          <path d="M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 5.2-2.7M16.8 11.1a10 10 0 0 1 2.2 1.8M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M2 2l20 20" />
        </svg>
      ) : null}
    </div>
  );
}

/** Whether the device is online now, followed as it changes. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

interface MediaProps {
  url: string;
  video: boolean;
  fit: "cover" | "contain" | "fill";
  loop: boolean;
  /** Silent: as its slide says, and anywhere but where people watch (a preview, the editor), so it's heard once. */
  muted: boolean;
  /** Where a video starts and stops, in seconds (issue #906). */
  start?: number;
  end?: number;
  style: CSSProperties;
  /** Loaded so its frames can be read, for a filter. */
  readable?: boolean;
  /** Run by whoever presents (issue #995). */
  here?: MediaHere | null;
  /** The video itself, for what's written over it. */
  film?: RefObject<HTMLVideoElement | null>;
  /** The file it's heard from when that isn't its own sound (issue #996). */
  sound?: string | null;
}

/** A picture or a video, changed by its filter when it has one (issue #327); `box` is what it's seen through, `crop` the parts cut off. */
function FilterableMedia({ filter, files, box, crop, ...media }: MediaProps & { filter: DeckFilter | undefined; files: DeckLook["files"]; box: { w: number; h: number }; crop?: { l: number; t: number; r: number; b: number } }) {
  if (!filter) return <Media {...media} />;
  return (
    <FilteredMedia url={media.url} video={media.video} filter={filter} files={files} box={{ w: box.w, h: box.h }} fit={media.fit} crop={crop}>
      {(readable) => <Media {...media} readable={readable} />}
    </FilteredMedia>
  );
}

function Media({ url, video, fit, loop, muted, start, end, style, readable, here, film, sound }: MediaProps) {
  const css: CSSProperties = { ...style, objectFit: fit, display: "block", width: style.width ?? "100%", height: style.height ?? "100%" };
  // Read by a filter, a video is asked for as its server lets other sites read it; if it doesn't, it plays plain.
  return video ? <Film key={readable ? "readable" : "plain"} readable={readable} url={url} loop={loop} muted={muted} start={start} end={end} here={here} style={css} film={film} sound={sound} /> : <img src={url} style={css} alt="" draggable={false} />;
}

/** What plays only a part of a file, from `start` to `end`: the browser's own loop would go back to its very beginning. */
function playsPart({ start = 0, end, loop }: { start?: number; end?: number; loop: boolean }) {
  const part = !!start || !!end;
  const again = (media: HTMLMediaElement) => {
    media.currentTime = start;
    void media.play().catch(() => undefined);
  };
  return {
    loop: loop && !part,
    onLoadedMetadata: start ? ({ currentTarget }: SyntheticEvent<HTMLMediaElement>) => void (currentTarget.currentTime = start) : undefined,
    onTimeUpdate: end
      ? ({ currentTarget: media }: SyntheticEvent<HTMLMediaElement>) => {
          if (media.currentTime < end) return;
          if (loop) again(media);
          else media.pause();
        }
      : undefined,
    onEnded: part && loop ? ({ currentTarget }: SyntheticEvent<HTMLMediaElement>) => again(currentTarget) : undefined,
  };
}

/** A sound (issue #722), or a set's track (issue #909). */
function Sound({ url, loop, start, end, here }: { url: string; loop: boolean; start?: number; end?: number; here: MediaHere | null }) {
  const ref = useRef<HTMLAudioElement>(null);
  const muted = here?.playback?.muted ?? false;
  useMediaPlayer(ref, url, muted, { start, end, loop }, here);
  return <audio ref={ref} src={url} autoPlay={here?.playback?.playing !== false} muted={muted} {...playsPart({ start, end, loop })} data-element="sound" style={{ display: "none" }} />;
}

/** When each picture's slow zoom began on this page: drawn again as its slide goes, it goes on from where it was. */
const zoomsBegan = new Map<string, number>();

/** A picture's slow zoom (Ken Burns, issue #909), in the box that cuts it. Still with reduced motion. */
function SlowZoom({ id, zoom, moves, children }: { id: string; zoom: Extract<DeckElement, { kind: "picture" }>["zoom"]; moves: "on" | "going" | "still"; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [by, seconds, out] = [zoom?.by, zoom?.seconds, !!zoom?.out];
  useLayoutEffect(() => {
    if (!ref.current || !by || !seconds || moves === "still" || !deckMoves()) return;
    if (moves === "on") {
      if (zoomsBegan.size > 500) zoomsBegan.clear();
      zoomsBegan.set(id, performance.now());
    }
    const frames = [{ transform: "scale(1)" }, { transform: `scale(${by})` }];
    const running = ref.current.animate(out ? frames.reverse() : frames, { duration: seconds * 1000, fill: "both", easing: "linear" });
    running.currentTime = performance.now() - (zoomsBegan.get(id) ?? performance.now());
    return () => running.cancel();
  }, [id, by, seconds, out, moves]);
  if (!zoom) return <>{children}</>;
  return (
    <div ref={ref} data-zoom="" style={{ position: "absolute", inset: 0, transformOrigin: `${zoom.x * 100}% ${zoom.y * 100}%`, willChange: "transform" }}>
      {children}
    </div>
  );
}

/** A video file, or the part of it from `start` to `end` (issue #906), playing as soon as it's there. */
function Film({ url, loop, muted, start, end, style, readable, here = null, film, sound = null }: Pick<MediaProps, "url" | "loop" | "muted" | "start" | "end" | "style" | "readable" | "here" | "film" | "sound">) {
  const own = useRef<HTMLVideoElement>(null);
  const ref = film ?? own;
  const other = useRef<HTMLAudioElement>(null);
  /** The other language's file when it couldn't be played: its own sound is better than none. */
  const [unplayable, setUnplayable] = useState<string | null>(null);
  const heard = sound && sound !== unplayable ? sound : null;
  const refused = useVideoSound(ref, other, heard);
  useMediaPlayer(ref, url, muted || !!heard, { start, end, loop }, here, () => !muted && refused.current);
  const video = <video ref={ref} crossOrigin={readable ? "anonymous" : undefined} src={url} style={style} autoPlay={here?.playback?.playing !== false} muted={muted || !!heard} playsInline {...playsPart({ start, end, loop })} />;
  if (!heard) return video;
  return (
    <>
      {video}
      <audio key={heard} ref={other} src={heard} muted={muted} preload="auto" onError={() => setUnplayable(heard)} data-element="video-sound" style={{ display: "none" }} />
    </>
  );
}

/** A video's subtitles (issue #996), at the bottom of its box, `height` high on the slide. */
function Captions({ film, url, height }: { film: RefObject<HTMLVideoElement | null>; url: string; height: number }) {
  const said = useCaptions(film, url);
  if (!said) return null;
  return (
    <div style={{ position: "absolute", left: "6%", right: "6%", bottom: "5%", textAlign: "center", pointerEvents: "none" }} data-element="captions">
      <span dir="auto" style={{ display: "inline-block", whiteSpace: "pre-line", padding: "0.15em 0.5em", borderRadius: "0.15em", background: "rgba(0,0,0,0.7)", color: "#ffffff", fontFamily: FALLBACK_FONT, fontSize: height * 0.052, fontWeight: 500, lineHeight: 1.3 }}>
        {said}
      </span>
    </div>
  );
}

/** A text box's own look, as screens draw it (and the slide editor while its words are typed). */
export function deckTextBoxStyle(element: Extract<DeckElement, { kind: "text" }>, look: DeckLook, lift = 0): CSSProperties {
  return {
    // How far its paragraphs move so the first line sits where PowerPoint puts it (`useDeckTextLift`).
    ...({ "--deck-lift": `${lift}px` } as CSSProperties),
    display: "flex",
    flexDirection: "column",
    justifyContent: element.valign === "middle" ? "center" : element.valign === "bottom" ? "flex-end" : "flex-start",
    fontFamily: fontOf(element.font, look),
    ...faceOf(element.font),
    ...(element.bold ? { fontWeight: 700 } : {}),
    letterSpacing: element.letterSpacing,
    fontSize: element.size,
    color: deckColor(element.color, look.brandColors) ?? undefined,
    lineHeight: element.lineHeight ?? 1.2,
    background: deckGradientCss(element.gradient, look.brandColors) ?? deckColor(element.fill, look.brandColors) ?? undefined,
    overflowWrap: element.nowrap ? undefined : "break-word",
    whiteSpace: element.nowrap ? "pre" : "pre-wrap",
  };
}

/**
 * How far a text box's lines move so its first line sits where PowerPoint puts it (issue #723, `deckFirstLineLift`),
 * from its first words' font and the box's own as this browser measures them; none while the page hydrates, or
 * when a font can't be measured.
 */
export function useDeckTextLift(element: Extract<DeckElement, { kind: "text" }> | null, look: DeckLook): number {
  const loaded = useFontsLoaded();
  return element && loaded ? deckTextLift(element, look) : 0;
}

/** The same, once its fonts are loaded: how far above a page's own place for them its words are drawn. */
export function deckTextLift(element: Extract<DeckElement, { kind: "text" }>, look: DeckLook): number {
  const first = element.paragraphs[0];
  const run = first && firstLineRun(first, element.size);
  const boxFace = faceOf(element.font);
  const boxWeight = element.bold ? 700 : (boxFace.fontWeight ?? 400);
  const boxFamily = fontOf(element.font, look);
  const box = fontMetrics(boxFamily, boxWeight, boxFace.fontStyle, boxFace.fontStretch);
  const runFace = run?.font ? faceOf(run.font) : boxFace;
  const metrics = fontMetrics(run?.font ? fontOf(run.font, look) : boxFamily, run?.bold ? 700 : run?.font ? (runFace.fontWeight ?? 400) : boxWeight, run?.italic ? "italic" : runFace.fontStyle, runFace.fontStretch);
  if (!box || !metrics) return 0;
  return deckFirstLineLift({ size: first ? paragraphSize(first, element.size) : element.size, runSize: run?.size ?? element.size, lineHeight: first?.lineHeight ?? element.lineHeight ?? 1.2, lineExact: first?.lineExact, box, run: metrics });
}

/** A text box with no words in it. */
export function deckTextIsEmpty(element: Pick<Extract<DeckElement, { kind: "text" }>, "paragraphs">): boolean {
  return element.paragraphs.every((paragraph) => paragraph.runs.every((run) => !run.text));
}

/**
 * A place for a picture or a video (a page template's, issue #680), in the
 * editor: its outline, tinted, a picture's or a film's mark in the middle.
 */
function Holder({ element, place, color }: { element: Extract<DeckElement, { kind: "shape" }>; place: CSSProperties; color: (value: string | undefined) => string | undefined }) {
  const mark = Math.max(24, Math.min(element.w, element.h) * 0.22);
  const fill = color(element.fill) ?? "#c9cfdc";
  const outline = element.shape === "path" && element.path && element.pathBox ? element.path : null;
  return (
    <div style={{ ...place, display: "flex", alignItems: "center", justifyContent: "center" }} data-element="holder" data-holds={element.holds}>
      {outline ? (
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} viewBox={`0 0 ${element.pathBox![0]} ${element.pathBox![1]}`} preserveAspectRatio="none" aria-hidden>
          <path d={outline} fill={fill} />
        </svg>
      ) : (
        <div style={{ position: "absolute", inset: 0, background: fill, borderRadius: element.shape === "ellipse" ? "50%" : element.radius }} />
      )}
      <svg width={mark} height={mark} viewBox="0 0 24 24" fill="none" stroke="rgba(29, 43, 79, 0.55)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" style={{ position: "relative" }} aria-hidden>
        {element.holds === "video" ? (
          <>
            <rect x="2" y="5" width="15" height="14" rx="2" />
            <path d="m17 10 5-3v10l-5-3" />
          </>
        ) : (
          <>
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
          </>
        )}
      </svg>
    </div>
  );
}

/** The size a paragraph is set in: its smallest words', which the larger ones say over. So each of its lines is as high as its own largest words, as in PowerPoint, and not as the paragraph's (issue #863) or its box's (issue #841). */
const paragraphSize = (paragraph: Pick<DeckParagraph, "runs">, box: number) => {
  const sized = paragraph.runs.filter((run) => run.text);
  const sizes = (sized.length ? sized : paragraph.runs).map((run) => run.size ?? box);
  return sizes.length ? Math.min(...sizes) : box;
};

/** The largest words of a paragraph's first line, as far as its first line break: what it stands on. */
function firstLineRun(paragraph: Pick<DeckParagraph, "runs">, box: number): DeckTextRun | undefined {
  const words = paragraph.runs.filter((run) => run.text);
  const broken = words.findIndex((run) => run.text.includes("\n"));
  const line = broken < 0 ? words : words.slice(0, words[broken]!.text.startsWith("\n") && broken ? broken : broken + 1);
  return line.reduce<DeckTextRun | undefined>((largest, run) => (!largest || (run.size ?? box) > (largest.size ?? box) ? run : largest), undefined) ?? paragraph.runs[0];
}

/** A paragraph's look, in a box whose words are `size`: its spacing, alignment and room for a list's marker. */
export function deckParagraphStyle(paragraph: DeckParagraph, first: boolean, marked: boolean, size: number): CSSProperties {
  const own = paragraphSize(paragraph, size);
  const indent = paragraph.indent ?? (paragraph.firstLine !== undefined ? 0 : undefined);
  // The room for a marker is the box's, whatever the paragraph's own size, so the points of a list line up.
  const room = (ems: number) => `${Math.round(((ems * size) / own) * 1000) / 1000}em`;
  return {
    ...(own !== size ? { fontSize: own } : {}),
    ...({ "--deck-marker": `${indent === undefined ? 1.2 * size : Math.max(0, -(paragraph.firstLine ?? 0))}px` } as CSSProperties),
    margin: 0,
    marginTop: first ? undefined : paragraph.spaceBefore,
    marginBottom: paragraph.spaceAfter,
    lineHeight: paragraph.lineExact ? `${paragraph.lineExact}px` : paragraph.lineHeight,
    textAlign: paragraph.align ?? "left",
    paddingLeft: indent ?? (paragraph.list ? room(1.2 + (paragraph.level ?? 0) * 1.2) : undefined),
    textIndent: indent !== undefined ? paragraph.firstLine : marked ? room(-1.2) : undefined,
    tabSize: paragraph.tabEvery ? `${paragraph.tabEvery}px` : undefined,
    minHeight: "1em",
    // Moved as a whole to where PowerPoint puts the first line, without changing the room they take.
    position: "relative",
    top: "var(--deck-lift, 0px)",
    // Words that overflow their box run past it, never over one another.
    flexShrink: 0,
    // Kept on its line when its box says so (a box PowerPoint doesn't wrap), else wrapped with its spaces kept.
    whiteSpace: "inherit",
  };
}

/** How high a bullet that's a picture is drawn (issue #865), against its size: about a capital letter's height. */
export const MARKER_PICTURE_SIZE = 0.75;

/** The address of the picture a list's bullet is, when it's one the deck has. */
export const deckMarkerPicture = (paragraph: DeckParagraph, look: DeckLook): string | undefined => (paragraph.list === "bullet" && paragraph.marker?.file ? look.files.find((file) => file.id === paragraph.marker!.file)?.url : undefined);

/** A list's bullet or number: its first words' colour, size and weight, unless it has its own. */
export function deckMarkerStyle(paragraph: DeckParagraph, size: number, look: DeckLook): CSSProperties {
  const first = paragraph.runs.find((run) => run.text.trim());
  const own = (first?.size ?? size) * (paragraph.marker?.size ?? 1);
  return {
    color: deckColor(paragraph.marker?.color ?? first?.color, look.brandColors) ?? undefined,
    fontSize: own === paragraphSize(paragraph, size) ? undefined : own,
    fontWeight: first?.bold ? 700 : undefined,
    fontStyle: first?.italic ? "italic" : undefined,
    // A bullet bigger than its words doesn't push its line down.
    lineHeight: paragraph.lineExact || own > (first?.size ?? size) ? 0 : undefined,
  };
}

/** How big raised and lowered words are, against the others: PowerPoint's two thirds. */
const SCRIPT_SIZE = 2 / 3;

/** A run's look: what it says over its box's; in its `paragraph`, in a box whose words are `box`, what that needs too. */
export function deckRunStyle(run: Omit<DeckTextRun, "text">, look: DeckLook, paragraph?: DeckParagraph, box?: number): CSSProperties {
  // Words as big as their box say so in a paragraph set smaller.
  const size = run.size ?? (paragraph && box !== undefined && paragraphSize(paragraph, box) !== box ? box : undefined);
  return {
    // Lines of an exact height: the paragraph's own, that its words don't add to.
    ...(paragraph?.lineExact ? { lineHeight: 0 } : {}),
    ...(run.font ? faceOf(run.font) : {}),
    fontWeight: run.bold ? 700 : run.font ? faceOf(run.font).fontWeight : undefined,
    fontStyle: run.italic ? "italic" : run.font ? faceOf(run.font).fontStyle : undefined,
    textDecoration: run.underline || run.link ? "underline" : undefined,
    color: run.outline ? "transparent" : (deckColor(run.color, look.brandColors) ?? undefined),
    // PowerPoint's outline is 0.75 pt wide by default: 1.5 canvas units on a 1920-wide slide.
    WebkitTextStroke: run.outline ? `1.5px ${deckColor(run.outline, look.brandColors) ?? "#000000"}` : undefined,
    fontSize: run.script ? (size ? size * SCRIPT_SIZE : `${SCRIPT_SIZE}em`) : size,
    ...(run.script ? { verticalAlign: run.script, lineHeight: 0 } : {}),
    fontFamily: run.font ? fontOf(run.font, look) : undefined,
    letterSpacing: run.letterSpacing,
  };
}

/** A font as CSS: a brand's by its role, else the family named and the bundled font that stands in for it, Inter behind either. */
function fontOf(font: string | undefined, look: DeckLook): string {
  if (!font) return FALLBACK_FONT;
  if (font.startsWith("brand:")) return look.brandFonts?.[font.slice(6)] ? `${look.brandFonts[font.slice(6)]}, ${FALLBACK_FONT}` : FALLBACK_FONT;
  return deckFont(font).css;
}

/** The weight, slant and width a font's name says ("Lato Light", "Avenir Next Demi"). */
function faceOf(font: string | undefined): CSSProperties {
  if (!font || font.startsWith("brand:")) return {};
  const face = deckFont(font);
  return { fontWeight: face.weight, fontStyle: face.italic ? "italic" : undefined, fontStretch: face.stretch };
}

/** A gradient for a drawn shape (issue #652): the same as CSS's, along the shape's box. */
function SvgGradient({ id, gradient, brandColors }: { id: string; gradient: NonNullable<Extract<DeckElement, { kind: "shape" }>["gradient"]>; brandColors: Record<string, string> }) {
  const stops = gradient.stops.map((stop, index) => <stop key={index} offset={stop.at} stopColor={deckColor(stop.color, brandColors) ?? "#000000"} stopOpacity={stop.alpha ?? 1} />);
  if (gradient.kind === "radial") return <defs><radialGradient id={id}>{stops}</radialGradient></defs>;
  // CSS's angle: 0 upward, 90 to the right.
  const radians = (gradient.angle * Math.PI) / 180;
  const dx = Math.sin(radians) / 2;
  const dy = -Math.cos(radians) / 2;
  return (
    <defs>
      <linearGradient id={id} x1={0.5 - dx} y1={0.5 - dy} x2={0.5 + dx} y2={0.5 + dy}>
        {stops}
      </linearGradient>
    </defs>
  );
}
