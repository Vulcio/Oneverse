import "@fontsource-variable/inter";
import "../screen-stage.css";
import { SCREEN_PACE_EASING, deckArrivalWait, evenScreenLine, screenSectionKind, screenShowsChart, screenSectionText, slidesInOrder, type ScreenSectionKind, type ScreenTransition, type DeckTransition, type DeckSlide, type ScreenSlide, SCREEN_FONT_FAMILIES, SCREEN_SHADERS, SCREEN_TEXT_BACKGROUNDS, screenShader, screenBaseColor, screenLayers, screenWidgetLayer, sectionEnergy, type ScreenMask, type ScreenMode, type ScreenTheme, type ScreenThemeAsset } from "@oneverse/core";
import { Video } from "lucide-react";
import { Fragment, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ScreenGrid, type StageLive } from "./screen-widgets";
import { useScreenEffects, type ScreenSignals } from "../lib/screen-effects";
import { TextBackground, type StageText } from "./screen-text-background";
import { ShaderBackground } from "./screen-shader-background";
import { moveWords } from "../lib/screen-move";
import { BeatRow, chordName, chordsAbove, fillWords, effectFilter, kindOf, lineBars, lineLook, OutlineFilter, songLines, songSize, StageSide, useStageSide, withVerseNumbers, type StageLine, type StageSong } from "./screen-text";
import { Flow } from "./screen-flow";
import { useFollowMusic } from "../lib/screen-follow";
import { useScreenFonts } from "../lib/screen-fonts";
import { cn } from "@oneverse/ui/lib/utils";
import { DeckSlideView } from "./deck-slide";
import { DeckLiveHere } from "./deck-widget";

export type { StageSong } from "./screen-text";

const ENERGY = { low: 0.35, mid: 0.65, high: 1 } as const;
/** The longest a slide's words take to come in, piece by piece. */
const REVEAL_MAX_MS = 1600;

/**
 * A screen's stage (issue #194): the theme's background, the slide's words in
 * its font and place, the lines around them, the song's title and credits,
 * and each slide coming in as the theme says - the one before going out at
 * the same time. Fills its box: the whole screen, or a preview card.
 *
 * Drawn as layers (issue #280), from the bottom: the base colour, the video
 * input, the media (the background), the content (the words and the widgets
 * that show the song), the overlays (the other widgets, the title card) and
 * the masks; the operator and the screen's settings say which show.
 */
export function ScreenStage({
  theme,
  // What the template shows (issue #281): its words, or the chord chart.
  mode = screenShowsChart(theme) ? "CHART" : "LYRICS",
  song,
  slide,
  line,
  black = false,
  idle,
  assets = [],
  live = {},
  videoInput = false,
  position = null,
  className,
}: {
  theme: ScreenTheme;
  mode?: ScreenMode;
  song: StageSong | null;
  slide: number;
  /** The line sung on the slide (issue #561), from 0; left out, none is marked but the slide's. */
  line?: number;
  black?: boolean;
  /** Shown when there's no song (no set, nothing presented). */
  idle?: ReactNode;
  /** The theme's own pictures, videos and fonts (issue #194), which it refers to by id. */
  assets?: ScreenThemeAsset[];
  /** What widgets read besides the song (issue #268): the next song, timers, the operator's message. */
  live?: StageLive;
  /** Where the music is, in beats from the song's start (issue #395), for a template following it; null or left out when nothing plays. */
  position?: (() => number) | null;
  /** A real screen: the video input layer opens the device's camera or capture card; elsewhere (a preview) it's a placeholder. */
  videoInput?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const index = song ? Math.max(0, Math.min(slide, song.slides.length - 1)) : 0;
  const current = song?.slides[index];
  const energy = theme.background.reactive ? ENERGY[sectionEnergy(current?.label)] : 0.5;
  // Effects (issue #281): the background answering the slide, its lines and words, the section, a chorus.
  const stageRef = useRef<HTMLDivElement>(null);
  const animation = theme.effects?.text.animation ?? "none";
  const signals = useScreenEffects(stageRef, theme, {
    viewKey: song ? `${song.key}:${index}` : "idle",
    sectionKey: song && current ? `${song.key}:${current.passIndex}` : "idle",
    chorus: !!current && sectionEnergy(current.label) === "high",
    lines: current?.lines ?? [],
  });
  const viewKey = song ? `${song.key}:${index}` : "idle";
  const colors = theme.background.colors;
  // Where the words are (issue #296), for a background that follows them.
  const text = useStageText(stageRef, viewKey, theme, current?.lines ?? []);

  // The slide going out while the next comes in; a new song takes twice as long.
  const [outgoing, setOutgoing] = useState<{ key: string; song: StageSong | null; index: number; songChange: boolean; transition: ScreenTransition; deck?: DeckTransition } | null>(null);
  const shown = useRef<{ key: string; song: StageSong | null; index: number }>({ key: viewKey, song, index });
  const songChange = outgoing?.songChange ?? false;
  // The change's own transition (issue #395): a chorus may come in, and change within, its own way.
  const transition = outgoing?.transition ?? theme.motion.transition;
  const duration = transition === "cut" ? 0 : theme.motion.duration * (songChange ? 2 : 1);
  // Before the new slide is painted (issue #324): never a frame of it alone, without the old one going.
  useBeforePaint(() => {
    const before = shown.current;
    shown.current = { key: viewKey, song, index };
    const changed = before.song?.key !== song?.key;
    const into = changed ? theme.motion.transition : slideTransition(theme, kindOf(before.song, before.index), kindOf(song, index));
    // A deck's slide stepping through its animations (issue #652) stays: only what moves on it changes.
    const was = deckSlideAt(before.song, before.index);
    if (before.key === viewKey || (!changed && was && was === deckSlideAt(song, index))) return setOutgoing(null);
    // A deck's slide with a transition of its own comes in with it, over a slide of the same deck.
    const own = !changed && was ? deckTransitionAt(song, index) : undefined;
    if (own) {
      if (own.effect === "none" || own.duration === 0) return setOutgoing(null);
      setOutgoing({ ...before, songChange: false, transition: into, deck: own });
      const timer = setTimeout(() => setOutgoing(null), own.duration * 1000 + 50);
      return () => clearTimeout(timer);
    }
    if (into === "cut") return setOutgoing(null);
    setOutgoing({ ...before, songChange: changed, transition: into });
    const timer = setTimeout(() => setOutgoing(null), theme.motion.duration * (changed ? 2 : 1) + 50);
    return () => clearTimeout(timer);
  }, [viewKey]);
  // Move (issue #324): the words on both slides glide from the old one to the new.
  useBeforePaint(() => {
    const stage = stageRef.current;
    if (!stage || !outgoing || outgoing.transition !== "move" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const stops = [...stage.querySelectorAll<HTMLElement>('[data-testid="screen-out"]')].flatMap((out) => {
      const into = out.parentElement?.querySelector<HTMLElement>(':scope > [data-testid="screen-lyrics"]');
      return into ? [moveWords(out, into, duration)] : [];
    });
    return () => stops.forEach((stop) => stop());
  }, [outgoing?.key, viewKey]);

  // Black: faded out, then the words gone (nothing to read under it); back at once, coming in as a slide does.
  const [dark, setDark] = useState(black);
  useEffect(() => {
    if (!black) return setDark(false);
    const timer = setTimeout(() => setDark(true), duration);
    return () => clearTimeout(timer);
  }, [black]);

  // Its built-in fonts, loaded when it's shown (issue #395).
  useScreenFonts(theme);
  const customFont = useThemeFont(assets.find((asset) => asset.id === theme.text.customFont && asset.kind === "font"));
  const media = assets.find((asset) => asset.id === theme.background.media && asset.kind === "media");
  const shader = useShaderSource(theme, assets);

  const grid = theme.grid && theme.grid.widgets.length > 0 ? theme.grid : null;
  // What the operator and the screen's settings show (issues #275, #280, #287).
  const { shown: visible, title } = live.layers ?? screenLayers(null, null);
  /** The words, as a screen has always shown them: the whole stage, or a grid's Lyrics or chart cell. */
  const words = (look: ScreenTheme) =>
    dark ? null : !song || !current ? (
      <div className="sv-words items-center justify-center text-center">{idle}</div>
    ) : song.deck && current.deck ? (
      // A deck's slide (issue #646): drawn as it was made, the one before fading out over it.
      <>
        {outgoing?.song?.deck && outgoing.song.slides[outgoing.index]?.deck ? <DeckSlides key={`${outgoing.key}-out`} song={outgoing.song} index={outgoing.index} phase="out" transition={outgoing.deck} wait={0} morphWith={deckSlideOf(song, index)} /> : null}
        {/* Keyed by the deck's slide, not its step: its build plays on it (issue #652). */}
        <DeckSlides key={`${song.key}:${current.deck.slideId}`} song={song} index={index} phase={outgoing ? "in" : "still"} transition={outgoing?.deck} wait={outgoing ? (outgoing.deck ? deckArrivalWait(outgoing.deck) * 1000 : duration) : 0} morphWith={outgoing?.song ? deckSlideOf(outgoing.song, outgoing.index) : null} />
      </>
    ) : mode === "CHART" && song.chart ? (
      // Charts (issue #398): a section at a time; a new one comes in as the template's slides do.
      <>
        {outgoing?.song?.chart && (outgoing.songChange || outgoing.song.slides[outgoing.index]?.passIndex !== current.passIndex) ? (
          <ChartStage key={`${outgoing.key}-out`} theme={look} song={outgoing.song} passIndex={outgoing.song.slides[outgoing.index]?.passIndex ?? 0} phase="out" transition={transition} />
        ) : null}
        <ChartStage
          key={`${song.key}:${current.passIndex}`}
          theme={look}
          song={song}
          passIndex={current.passIndex}
          now={slideLines(song.slides, index, line)}
          phase={outgoing && (outgoing.songChange || outgoing.song?.slides[outgoing.index]?.passIndex !== current.passIndex) ? "in" : "still"}
          transition={transition}
        />
      </>
    ) : look.display.mode === "scroll" || (look.display.mode === "grid" && song.chart) ? (
      // Scroll and Grid (issue #395): the whole song in one column, gliding to the lines being sung; a new song fades in.
      <>
        {outgoing?.song && outgoing.songChange ? <Flow key={outgoing.key} theme={look} song={outgoing.song} index={outgoing.index} phase="out" size={songSize(look, outgoing.song)} /> : null}
        <Flow key={song.key} theme={look} song={song} index={index} phase={outgoing?.songChange ? "in" : "still"} size={songSize(look, song)} />
      </>
    ) : (
      <>
        {outgoing?.song ? <Words key={outgoing.key} theme={look} song={outgoing.song} index={outgoing.index} phase="out" transition={transition} size={songSize(look, outgoing.song)} /> : null}
        <Words key={viewKey} theme={look} song={song} index={index} phase={outgoing ? "in" : "still"} transition={transition} size={songSize(look, song)} />
      </>
    );
  // A grid's widgets, on the layer each is on.
  const widgets = (layer: "content" | "overlays") => {
    const on = grid ? grid.widgets.filter((widget) => screenWidgetLayer(widget) === layer) : [];
    return grid && on.length > 0 ? (
      <ScreenGrid
        theme={theme}
        grid={{ ...grid, widgets: on }}
        slides={song && current ? song.slides : null}
        index={index}
        black={dark && grid.black === "words"}
        live={song && current ? { ...live, songCredits: { title: song.title, credits: song.attribution ?? (song.credits ? [song.credits.writers.join(", "), song.credits.copyright, song.credits.ccli ? t("screens.ccliSong", { number: song.credits.ccli }) : null].filter(Boolean).join(" · ") : ""), attribution: !!song.attribution } } : live}
        words={words({ ...theme, layout: { ...theme.layout, margin: 2 } })}
        deck={song?.deck ?? null}
      />
    ) : null;
  };
  const side = useStageSide(stageRef);
  useFollowMusic(stageRef, dark ? null : song, theme, position);
  const windows = theme.masks.filter((mask) => mask.kind === "window");
  const covers = theme.masks.filter((mask) => mask.kind === "cover");
  const video = theme.video.source !== "none" && visible.video;

  const style = {
    "--t": `${duration}ms`,
    "--stagger": `${theme.motion.stagger}ms`,
    "--ease": theme.motion.pace ? SCREEN_PACE_EASING[theme.motion.pace] : "cubic-bezier(0.22, 1, 0.36, 1)",
    "--energy": energy,
    "--motion": theme.background.motion,
    "--text": theme.text.color,
    "--c0": colors[0],
    "--c1": colors[1] ?? colors[0],
    "--c2": colors[2] ?? colors[1] ?? colors[0],
    "--c3": colors[3] ?? colors[2] ?? colors[1] ?? colors[0],
    "--chord": theme.chords.color,
    "--anim-amount": theme.effects?.text.amount ?? 0,
    "--anim-speed": theme.effects?.text.speed ?? 1,
    fontFamily: customFont ? `"${customFont}", ${SCREEN_FONT_FAMILIES[theme.text.font]}` : SCREEN_FONT_FAMILIES[theme.text.font],
  } as CSSProperties;
  // The chords' own font (issue #395), else the words'.
  (style as Record<string, unknown>)["--chord-font"] = theme.chords.font ? SCREEN_FONT_FAMILIES[theme.chords.font] : style.fontFamily;

  return (
    <StageSide.Provider value={side}>
    <DeckLiveHere.Provider value={live}>
    <div
      ref={stageRef}
      className={cn("sv-stage", className)}
      style={style}
      data-text-animation={animation}
      data-effects={theme.effects && theme.effects.reactions.length > 0 ? "" : undefined}
      data-testid="screen-stage"
      data-background={theme.background.kind}
      data-layers={(["video", "media", "content", "overlays", "masks"] as const).filter((layer) => visible[layer]).join(" ") + (title ? " title" : "")}
      data-transition={transition}
      data-reveal={theme.motion.reveal}
      data-energy={energy}
    >
      <div className="sv-layer" style={{ background: screenBaseColor(theme) }} data-layer="base" />
      {video ? (
        <div className="sv-layer" style={{ opacity: theme.video.opacity }} data-layer="video">
          <VideoInput fit={theme.video.fit} live={videoInput} />
        </div>
      ) : null}
      {visible.media ? (
        // A window mask cuts through it, down to the video input and the base.
        <div className="sv-layer" style={windowMask(windows)} data-layer="media">
          <Background theme={theme} media={media} shader={shader} text={text} signals={signals} />
          {theme.effects && theme.effects.reactions.length > 0 ? <div className="sv-react-pulse" aria-hidden /> : null}
          {theme.background.dim > 0 ? <div className="sv-bg-dim" style={{ opacity: theme.background.dim }} aria-hidden /> : null}
        </div>
      ) : null}
      {visible.content ? (
        <div className="sv-layer" data-layer="content">
          {/* A deck's slide fills the stage, the template only framing it (issue #646), unless its grid lays out slides for whoever presents (issue #682). */}
          {grid && !(song?.deck && current?.deck && !grid.widgets.some((widget) => DECK_GRID_WIDGETS.has(widget.kind))) ? widgets("content") : words(theme)}
        </div>
      ) : null}
      {visible.overlays ? (
        <div className="sv-layer" data-layer="overlays">
          {widgets("overlays")}
          {/* The operator's title card (issue #275), over the rest. */}
          {title && live.title ? (
            <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-[2cqmin] bg-black/85 p-[6cqmin] text-center" data-testid="screen-overlay">
              <p className="text-[7cqmin] leading-tight font-semibold">{live.title.title}</p>
              {live.title.subtitle ? <p className="text-[3.5cqmin] opacity-70">{live.title.subtitle}</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {visible.masks && covers.length > 0 ? (
        <svg className="sv-layer" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden data-layer="masks">
          {covers.map((mask) => (
            <g key={mask.id}>
              {mask.feather > 0 ? (
                <filter id={`sv-feather-${mask.id}`} x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation={mask.feather / 2} />
                </filter>
              ) : null}
              <path d={maskPath(mask)} fillRule="evenodd" fill="#000" filter={mask.feather > 0 ? `url(#sv-feather-${mask.id})` : undefined} data-testid="screen-mask" />
            </g>
          ))}
        </svg>
      ) : null}
      <div className="sv-black" data-on={black && (!grid || grid.black === "all") ? "" : undefined} data-testid="screen-black" />
    </div>
    </DeckLiveHere.Provider>
    </StageSide.Provider>
  );
}

/** The widgets that lay a deck's slides out in a template's grid (issue #682): without one, a deck's slide fills the stage. */
const DECK_GRID_WIDGETS = new Set(["current-slide", "next-slide", "notes"]);

/** A deck's slide on the stage (issue #646), coming in or going out as the template's transition says (a fade, or a cut). */
function DeckSlides({ song, index, phase, transition, wait, morphWith }: { song: StageSong; index: number; phase: "in" | "out" | "still"; transition?: DeckTransition; wait: number; morphWith?: DeckSlide | null }) {
  const deck = song.deck!;
  const at = song.slides[index]?.deck;
  const slide = deck.document.slides.find((one) => one.id === at?.slideId);
  // Its step (issue #652): played as it comes, still as it goes.
  return slide ? <DeckSlideView deck={deck.document} slide={slide} look={deck.look} className="sv-deck" phase={phase} step={at?.step ?? 0} animate={phase !== "out"} wait={wait} transition={transition} morphWith={morphWith} /> : null;
}

/** A deck's slide at a place in a song's slides (a Morph pairs it with the one before or after). */
function deckSlideOf(song: StageSong | null | undefined, index: number): DeckSlide | null {
  const id = song?.slides[index]?.deck?.slideId;
  return (id && song?.deck?.document.slides.find((one) => one.id === id)) || null;
}

/** The deck's slide a stage slide draws, by its id; undefined for a song's. */
const deckSlideAt = (song: StageSong | null | undefined, index: number) => (song?.deck ? song.slides[index]?.deck?.slideId : undefined);

/** The transition of its own a deck's slide comes in with (issue #652), if it has one. */
function deckTransitionAt(song: StageSong | null | undefined, index: number): DeckTransition | undefined {
  const id = deckSlideAt(song, index);
  return id ? song!.deck!.document.slides.find((one) => one.id === id)?.transition : undefined;
}

/** A mask's shape as an SVG path, on a 100 by 100 screen; inverted, everything but the shape (even-odd). */
function maskPath(mask: ScreenMask): string {
  const { x, y, w, h } = mask;
  const shape =
    mask.shape === "ellipse"
      ? `M${x} ${y + h / 2}a${w / 2} ${h / 2} 0 1 0 ${w} 0a${w / 2} ${h / 2} 0 1 0 ${-w} 0Z`
      : `M${x} ${y}h${w}v${h}h${-w}Z`;
  return mask.invert ? `M-1 -1H101V101H-1Z${shape}` : shape;
}

/** The media layer's CSS mask for window masks: transparent where they cut it. */
function windowMask(windows: ScreenMask[]): CSSProperties | undefined {
  if (windows.length === 0) return undefined;
  const filters = windows
    .filter((mask) => mask.feather > 0)
    .map((mask) => `<filter id="f${mask.id}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${mask.feather / 2}"/></filter>`)
    .join("");
  const holes = windows.map((mask) => `<path d="${maskPath(mask)}" fill-rule="evenodd" fill="#000"${mask.feather > 0 ? ` filter="url(#f${mask.id})"` : ""}/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs>${filters}<mask id="m"><rect x="-1" y="-1" width="102" height="102" fill="#fff"/>${holes}</mask></defs><rect width="100" height="100" fill="#fff" mask="url(#m)"/></svg>`;
  const image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return { maskImage: image, WebkitMaskImage: image, maskSize: "100% 100%", WebkitMaskSize: "100% 100%", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat" };
}

/** The key the screen's chosen camera or capture card is kept under, on this device (issue #280). */
export const VIDEO_INPUT_KEY = "songverse.screen.videoInput";

/**
 * The video input layer (issue #280): on a screen, its camera or capture card
 * (the one picked in its menu, else the first); in a preview, a placeholder.
 * Nothing when it can't be opened: the base shows.
 */
function VideoInput({ fit, live }: { fit: "cover" | "contain"; live: boolean }) {
  const { t } = useTranslation();
  const element = useRef<HTMLVideoElement>(null);
  const [device, setDevice] = useState<string | null>(() => readVideoInput());
  // Picked in the screen's menu, in this tab or another.
  useEffect(() => {
    const changed = () => setDevice(readVideoInput());
    window.addEventListener("storage", changed);
    window.addEventListener("sv-video-input", changed);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("sv-video-input", changed);
    };
  }, []);
  useEffect(() => {
    if (!live || !navigator.mediaDevices?.getUserMedia) return;
    let stream: MediaStream | null = null;
    let current = true;
    navigator.mediaDevices
      .getUserMedia({ video: device ? { deviceId: { exact: device } } : true, audio: false })
      // The one picked gone: the first there is.
      .catch(() => (device ? navigator.mediaDevices.getUserMedia({ video: true, audio: false }) : Promise.reject(new Error("no camera"))))
      .then((opened) => {
        if (!current) return opened.getTracks().forEach((track) => track.stop());
        stream = opened;
        if (element.current) element.current.srcObject = opened;
      })
      .catch(() => undefined);
    return () => {
      current = false;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [live, device]);
  if (!live) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-[1cqmin] bg-[repeating-linear-gradient(45deg,#1f2937_0_2cqmin,#111827_2cqmin_4cqmin)] text-[3cqmin] text-neutral-400" data-testid="screen-video-placeholder">
        <Video className="size-[8cqmin]" aria-hidden />
        {t("screens.layers.video")}
      </div>
    );
  }
  return <video ref={element} className="sv-media" style={{ objectFit: fit }} autoPlay muted playsInline data-testid="screen-video" />;
}

function readVideoInput(): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(VIDEO_INPUT_KEY);
  } catch {
    return null;
  }
}

/**
 * Where the words are on the stage (issue #296), measured when a slide comes
 * and again once it has moved in: each current line's box, and each word's
 * share of its line with when it appears - at once, or line by line, word
 * by word or letter by letter as the theme reveals them. Fractions of the
 * stage, read each frame by a background that follows the words.
 */
function useStageText(stage: RefObject<HTMLElement | null>, viewKey: string, theme: ScreenTheme, lines: string[]): RefObject<StageText> {
  const text = useRef<StageText>({ lines: [], words: [], key: 0 });
  useEffect(() => {
    const started = performance.now();
    const { reveal, stagger } = theme.motion;
    const all = lines.join(" ");
    const pieces = reveal === "lines" ? lines.length : reveal === "words" || reveal === "glow" ? all.split(/\s+/).length : all.replace(/\s/g, "").length;
    const pace = reveal === "none" ? 0 : Math.min(stagger, REVEAL_MAX_MS / Math.max(1, pieces));
    const measure = () => {
      const box = stage.current?.getBoundingClientRect();
      if (!box?.width) return;
      const found = [...(stage.current?.querySelectorAll<HTMLElement>('.sv-words:not(.sv-out) [data-testid="screen-lines"] .sv-line') ?? [])];
      const boxes = found.map((one) => {
        const rect = one.getBoundingClientRect();
        // The text's own width, not the line's: a centred line's words sit in its middle.
        const range = document.createRange();
        range.selectNodeContents(one);
        const inner = range.getBoundingClientRect();
        const r = inner.width ? inner : rect;
        return { x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height };
      });
      let word = 0;
      let letter = 0;
      const words = boxes.flatMap((line, l) => {
        const parts = (lines[l] ?? "").split(/\s+/).filter(Boolean);
        const total = parts.reduce((sum, one) => sum + one.length + 1, 0) || 1;
        let x = line.x;
        return parts.map((part) => {
          const w = (line.w * (part.length + 1)) / total;
          const delay = reveal === "lines" ? l * pace : reveal === "words" || reveal === "glow" ? word * pace : letter * pace;
          word += 1;
          letter += part.length;
          const one = { x, y: line.y, w, h: line.h, at: started + (reveal === "none" ? 0 : delay) };
          x += w;
          return one;
        });
      });
      text.current = { lines: boxes, words, key: text.current.key + (boxes.length ? 1 : 0) };
    };
    const first = requestAnimationFrame(measure);
    // Again once it has moved in (a rise or a zoom moves it).
    const settled = setTimeout(measure, theme.motion.duration + 80);
    return () => {
      cancelAnimationFrame(first);
      clearTimeout(settled);
    };
  }, [viewKey]);
  return text;
}

/**
 * A shader background's source (issue #297): a built-in one, or the one
 * uploaded with the theme, fetched once; null while it loads, or when the
 * theme names none (then the built-in default).
 */
function useShaderSource(theme: ScreenTheme, assets: ScreenThemeAsset[]): string | null {
  const { builtIn, asset } = theme.background.shader;
  const file = theme.background.kind === "shader" && asset ? assets.find((one) => one.id === asset && one.kind === "shader") : undefined;
  const [fetched, setFetched] = useState<{ url: string; source: string } | null>(null);
  useEffect(() => {
    if (!file || fetched?.url === file.url) return;
    let cancelled = false;
    fetch(file.url)
      .then((response) => (response.ok ? response.text() : ""))
      .catch(() => "")
      .then((source) => !cancelled && setFetched({ url: file.url, source }));
    return () => {
      cancelled = true;
    };
  }, [file?.url]);
  if (theme.background.kind !== "shader") return null;
  if (file) return fetched?.url === file.url ? fetched.source : null;
  return screenShader(builtIn) ?? SCREEN_SHADERS[0]!.source;
}

/** The background: a colour, a gradient, or lights that move (and answer the song when reactive). */
function Background({ theme, media, shader, text, signals }: { theme: ScreenTheme; media?: ScreenThemeAsset; shader: string | null; text: RefObject<StageText>; signals: RefObject<ScreenSignals> }) {
  const particles = useMemo(() => {
    // The same field every time: a seeded spread, not Math.random on each render.
    let seed = 7;
    const next = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    return Array.from({ length: 40 }, () => ({
      left: `${next() * 100}%`,
      "--size": `${0.3 + next() * 0.9}cqmin`,
      "--dur": `${10 + next() * 14}s`,
      "--delay": `${-next() * 24}s`,
      "--sway": `${(next() - 0.5) * 16}cqmin`,
    }));
  }, []);
  // A picture or video without its file (not uploaded, or removed): the colours instead.
  const kind = (theme.background.kind === "image" || theme.background.kind === "video") && !media ? "gradient" : theme.background.kind;
  // Still: no motion asked for.
  const still = theme.background.motion === 0;
  if (kind === "shader") return <ShaderBackground theme={theme} source={shader} text={text} signals={signals} still={still} />;
  if ((SCREEN_TEXT_BACKGROUNDS as readonly string[]).includes(kind)) {
    return (
      <div className="sv-bg" aria-hidden>
        <TextBackground kind={kind as (typeof SCREEN_TEXT_BACKGROUNDS)[number]} theme={theme} text={text} signals={signals} still={still} />
      </div>
    );
  }
  return (
    <div className={cn("sv-bg", kind === "gradient" && "sv-bg-gradient", still && "[&_*]:[animation-play-state:paused]")} aria-hidden>
      {kind === "image" && media ? <img className="sv-media sv-media-image" src={media.url} alt="" draggable={false} data-testid="screen-media" /> : null}
      {kind === "video" && media ? (
        // Muted, looping, inline: it plays on its own on any TV's browser.
        <video className="sv-media" src={media.url} autoPlay muted loop playsInline preload="auto" data-testid="screen-media" />
      ) : null}
      {kind === "aurora" ? (
        <>
          <div className="sv-blob" />
          <div className="sv-blob" />
          <div className="sv-blob" />
        </>
      ) : null}
      {kind === "waves" ? (
        <>
          <div className="sv-wave" />
          <div className="sv-wave" />
          <div className="sv-wave" />
        </>
      ) : null}
      {kind === "particles" ? (
        <>
          <div className="sv-blob" style={{ opacity: 0.35 }} />
          {particles.map((particle, i) => (
            <span key={i} className="sv-particle" style={particle as CSSProperties} />
          ))}
        </>
      ) : null}
      {kind === "spotlight" ? (
        <>
          <div className="sv-beam" />
          <div className="sv-beam" />
        </>
      ) : null}
    </div>
  );
}

/** The words of one slide: the current lines, the ones around them, the title and credits, placed as the theme says. */
/** A layout effect where there's a page to lay out, an effect on the server. */
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The transition from a slide of one kind to the next (issue #395): the section's own, into it or within it, else the template's. */
function slideTransition(theme: ScreenTheme, from: ScreenSectionKind | null, to: ScreenSectionKind | null): ScreenTransition {
  const style = to ? theme.sections[to] : null;
  const own = from === to ? style?.transitionWithin : style?.transitionInto;
  return own ?? theme.motion.transition;
}

/** Transitions that move each line on its own (issue #395): the slide's lines get their index, and Unveil a frame to rise in. */
const BY_LINE: ScreenTransition[] = ["unveil", "relay", "tighten", "flip", "drift"];

/** A line's words, each its own element with its place (issue #395), for a Move or a Cascade. */
function wordSpans(line: string, first: number): ReactNode {
  let at = first;
  return line.split(/(\s+)/).map((word, i) =>
    /^\s+$/.test(word) || !word ? (
      word
    ) : (
      <span key={i} className="inline-block" style={{ "--wi": at++ } as CSSProperties} data-word>
        {word}
      </span>
    ),
  );
}

/** How many words a line has, to number the next line's. */
const wordCount = (line: string) => line.split(/\s+/).filter(Boolean).length;

function Words({ theme, song, index, phase, transition, size }: { theme: ScreenTheme; song: StageSong; index: number; phase: "in" | "out" | "still"; transition: ScreenTransition; size: number }) {
  const { t } = useTranslation();
  const id = useId().replace(/:/g, "");
  const side = useContext(StageSide);
  const slides = song.slides;
  const current = slides[index]!;
  const { lines, text, layout, motion } = theme;
  // The lines around the current ones: the slides' before and after it, or the rest of its section.
  // Focus (issue #395): the slide's lines, and the next one to sing under them.
  const focus = theme.display.mode === "focus";
  const all = songLines(song);
  const inSection = (i: number) => slides[i]!.passIndex === current.passIndex;
  const before: StageLine[] = focus
    ? []
    : lines.group === "section"
      ? all.slice(0, index).filter((_, i) => inSection(i)).flat()
      : lines.before > 0
        ? all.slice(0, index).flat().slice(-lines.before)
        : [];
  const after: StageLine[] = focus
    ? all.slice(index + 1).flat().slice(0, 1)
    : lines.group === "section"
      ? all.slice(index + 1).filter((_, i) => inSection(index + 1 + i)).flat()
      : all.slice(index + 1).flat().slice(0, lines.after);
  const chords = theme.chords;
  // A chorus or a bridge set apart (issue #395): its own text over the template's, a mark, a tag.
  const kind = kindOf(song, index);
  const section = kind ? theme.sections[kind] : null;
  const nowText = screenSectionText(text, section);
  const first = index === 0;
  const last = index === slidesInOrder(slides) - 1;
  const showTitle = theme.title.show && (theme.title.when === "every" || first);
  const credits = song.credits;
  const creditsWhen = theme.credits.when;
  // A passage's copyright goes with its words on every slide (issue #301), whatever the theme says of credits.
  // A Credits widget shows it there instead (issue #398).
  const attribution = theme.grid?.widgets.some((one) => one.kind === "credits") ? null : (song.attribution ?? null);
  const showCredits =
    !!attribution ||
    (theme.credits.show &&
    !!credits &&
      (creditsWhen === "every" || (creditsWhen === "first" && first) || (creditsWhen === "last" && last) || (creditsWhen === "first-and-last" && (first || last))));
  const creditLine = attribution ? attribution : credits ? [credits.writers.join(", "), credits.copyright, credits.ccli ? t("screens.ccliSong", { number: credits.ccli }) : null].filter(Boolean).join(" · ") : "";
  // However many pieces a slide has, its words are all in within REVEAL_MAX_MS: a long line typed letter by letter doesn't crawl.
  const pieces = motion.reveal === "lines" ? current.lines.length : motion.reveal === "words" || motion.reveal === "glow" ? current.lines.join(" ").split(/\s+/).length : current.lines.join("").replace(/\s/g, "").length;
  const stagger = Math.min(motion.stagger, REVEAL_MAX_MS / Math.max(1, pieces));
  const justify = { top: "justify-start", center: "justify-center", bottom: "justify-end", "lower-third": "justify-end" }[layout.position];
  const alignOf = (one: ScreenTheme["text"]["align"]) => ({ left: "items-start text-left", center: "items-center text-center", right: "items-end text-right" })[one];
  const align = alignOf(text.align);
  // A Cascade's words, numbered through the slide; with few words each waits longer, all in within the change.
  const words = current.lines.reduce((sum, line) => sum + wordCount(line), 0);
  let piece = 0;
  return (
    <div
      className={cn(
        "sv-words sv-slide",
        justify,
        align,
        phase === "in" && `sv-in sv-in-${transition}`,
        phase === "out" && `sv-out sv-out-${transition}`,
        phase !== "out" && motion.reveal !== "none" && `sv-reveal-${motion.reveal}`,
      )}
      style={{ padding: `${layout.margin}cqh ${layout.margin}cqw`, "--stagger": `${stagger}ms`, "--words": Math.max(1, words), "--cs": chords.size } as CSSProperties}
      data-testid={phase === "out" ? "screen-out" : "screen-lyrics"}
      data-section={kind ?? undefined}
      aria-hidden={phase === "out" || undefined}
    >
      <svg width="0" height="0" className="absolute" aria-hidden>
        <OutlineFilter id={`${id}-o`} look={text} size={size} side={side} />
        {nowText !== text ? <OutlineFilter id={`${id}-n`} look={nowText} size={size} side={side} /> : null}
      </svg>
      <div
        className={cn("flex w-full flex-col", align, layout.position === "lower-third" && "rounded-[1.2cqmin] bg-black/55 px-[3cqw] py-[2.2cqh]")}
        style={{ gap: `${size * 0.18}cqmin` }}
      >
        {showTitle ? (
          <p
            className="sv-line mb-[1cqmin] text-[2.8cqmin] font-semibold tracking-[0.12em] uppercase opacity-70"
            style={theme.title.font ? { fontFamily: SCREEN_FONT_FAMILIES[theme.title.font] } : undefined}
            data-testid={phase === "out" ? undefined : "screen-title"}
          >
            {song.title}
          </p>
        ) : null}
        {[
          { group: before, now: false, id: "screen-before" },
          { group: all[index] ?? [], now: true, id: "screen-lines" },
          { group: after, now: false, id: "screen-after" },
        ].map(({ group, now, id: groupId }) => {
          const look = now ? nowText : text;
          const filter = effectFilter(look, now && nowText !== text ? `${id}-n` : `${id}-o`);
          let wordAt = 0;
          return group.length > 0 || now ? (
            <div
              key={groupId}
              className={cn("flex flex-col", now && section && section.mark !== "none" ? "w-fit max-w-full" : "w-full", now ? alignOf(look.align) : align, !now && (focus ? "sv-focus-next" : `sv-context sv-context-${lines.contextStyle}`), now && section && section.mark !== "none" && `sv-mark sv-mark-${section.mark}`)}
              style={{ gap: `${size * 0.18}cqmin`, "--mark": look.color } as CSSProperties}
              data-testid={phase === "out" ? undefined : groupId}
              data-group={groupId}
            >
              {group.map((line, i) => {
                const first = wordAt;
                wordAt += wordCount(line.text);
                // Chords over the words (issue #395): pinned above their letters, or the line's bars as beats.
                const above = chords.show === "above" && !!line.chords && line.chords.chords.length > 0;
                const beats = chords.show === "beats" ? lineBars(song, line) : [];
                // A passage's verse numbers in their own look (issue #485), the words around them drawn as any line's.
                const words = (text: string, key: number) =>
                  now && phase !== "out" && motion.reveal !== "none" ? <Fragment key={key}>{reveal(text, motion.reveal, () => piece++)}</Fragment> : transition === "move" || (now && transition === "cascade") ? <Fragment key={key}>{wordSpans(text, first)}</Fragment> : text;
                const body =
                  above && line.chords
                    ? chordsAbove(line.chords, chords)
                    : theme.display.follow === "fill" && line.chords
                      ? fillWords(line.text)
                      : withVerseNumbers(line.text, line.numbers, theme.verses, words);
                const content = (
                  <>
                    {beats.length > 0 ? <BeatRow bars={beats} chart={song.chart} options={chords} /> : null}
                    {body}
                  </>
                );
                return (
                  <p
                    key={i}
                    className={cn("sv-line", above && "sv-has-chords")}
                    data-line-id={line.chords?.lineId}
                    data-pass={line.passIndex}
                    style={{ fontSize: `calc(${size}cqmin * var(--k, 1))`, filter, "--li": i, ...lineLook(look, text), ...(above ? { lineHeight: Math.max(look.lineHeight, 1.35 + chords.size) } : null) } as CSSProperties}
                  >
                    {now && BY_LINE.includes(transition) ? (
                      <span className="sv-reel">
                        <span className="sv-reel-in">{content}</span>
                      </span>
                    ) : (
                      content
                    )}
                  </p>
                );
              })}
            </div>
          ) : null;
        })}
      </div>
      {section?.label && kind ? (
        <span className="sv-section-tag" style={{ "--mark": nowText.color } as CSSProperties} data-testid={phase === "out" ? undefined : "screen-section-tag"}>
          {t(`screens.sectionKinds.${kind}`)}
        </span>
      ) : null}
      {showCredits && creditLine ? (
        <p
          className={cn(
            "absolute text-[2cqmin] opacity-60",
            theme.credits.where === "top" ? "top-[3cqh]" : theme.credits.where === "lower-third" ? "bottom-[30cqh]" : "bottom-[3cqh]",
          )}
          style={{ left: `${layout.margin}cqw`, right: `${layout.margin}cqw`, textAlign: text.align }}
          data-testid={phase === "out" ? undefined : "screen-credits"}
        >
          {creditLine}
        </p>
      ) : null}
    </div>
  );
}

/** A line cut into the pieces that come in one after the other: the line, its words, or its letters. */
function reveal(line: string, kind: ScreenTheme["motion"]["reveal"], next: () => number): ReactNode {
  const piece = (content: string, key: number | string, word = false) => (
    <span key={key} className="sv-piece" style={{ "--i": next() } as CSSProperties} data-word={word || undefined}>
      {content}
    </span>
  );
  if (kind === "lines") return piece(line, 0);
  const words = line.split(/(\s+)/);
  if (kind === "words" || kind === "glow") return words.map((word, i) => (/^\s+$/.test(word) ? word : piece(word, i, true)));
  // Letters (and typed): a word's letters kept together, so it wraps as a word.
  return words.map((word, i) =>
    /^\s+$/.test(word) ? (
      word
    ) : (
      <span key={i} className="inline-block whitespace-nowrap">
        {[...word].map((letter, j) => piece(letter, j))}
      </span>
    ),
  );
}

/**
 * Charts (issue #398): the chord chart for the band, the section being sung
 * whole and the first lines of the next one under it, faded (as many as the
 * template says, or none); fitted to the stage, never bigger than the
 * template's chart size.
 */
/**
 * Which of its pass's sung lines a slide shows (issue #431): from the first,
 * how many - the slides cut the pass's lines in order. With the line sung
 * (issue #561), that one alone.
 */
function slideLines(slides: readonly ScreenSlide[], index: number, line?: number): { from: number; count: number } | null {
  const slide = slides[index];
  if (!slide || slide.lines.length === 0) return null;
  const from = slides.filter((one) => one.passIndex === slide.passIndex && one.part < slide.part).reduce((sum, one) => sum + one.lines.length, 0);
  if (line !== undefined) return { from: from + Math.min(Math.max(0, line), slide.lines.length - 1), count: 1 };
  return { from, count: slide.lines.length };
}

function ChartStage({
  theme,
  song,
  passIndex,
  now = null,
  phase,
  transition,
}: {
  theme: ScreenTheme;
  song: StageSong;
  passIndex: number;
  /** The slide's lines among the pass's sung ones, lit when the template says so. */
  now?: { from: number; count: number } | null;
  phase: "in" | "out" | "still";
  transition: ScreenTransition;
}) {
  const chart = song.chart!;
  const box = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, "");
  const side = useContext(StageSide);
  const { text, layout } = theme;
  // A chart has its chords: over the words when the template has them off (a screen switched to the chart).
  const chords = theme.chords.show === "off" ? { ...theme.chords, show: "above" as const } : theme.chords;
  const next = theme.display.chart.next;
  const passes = [chart.passes[passIndex], next > 0 ? chart.passes[passIndex + 1] : undefined].flatMap((pass, i) => (pass ? [{ pass, peek: i === 1 }] : []));
  const looks = { default: text, chorus: screenSectionText(text, theme.sections.chorus), bridge: screenSectionText(text, theme.sections.bridge) };
  // The words' size (cqmin): the template's, or as big as lets the section fit, up to a slide's; less when a fixed one doesn't fit.
  const most = text.size === "auto" ? 7 : text.size;
  const [size, setSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    const outer = box.current;
    if (!outer) return;
    const fit = () => {
      const content = outer.firstElementChild as HTMLElement | null;
      if (!content) return;
      const room = outer.clientHeight - parseFloat(getComputedStyle(outer).paddingTop) - parseFloat(getComputedStyle(outer).paddingBottom);
      let at = most;
      for (let i = 0; i < 4; i++) {
        outer.style.setProperty("--k", String(at));
        // The next section's first lines only.
        const peek = content.querySelector<HTMLElement>("[data-peek]");
        if (peek) {
          peek.style.maxHeight = "";
          const lines = [...peek.querySelectorAll<HTMLElement>("[data-line]")];
          const last = lines[Math.min(next, lines.length) - 1];
          if (last) peek.style.maxHeight = `${last.getBoundingClientRect().bottom - peek.getBoundingClientRect().top}px`;
        }
        const high = content.scrollHeight;
        if (high <= room + 1) break;
        at = Math.max(1.2, at * (room / high) * 0.98);
      }
      setSize(at);
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [chart, passIndex, next, most, text, chords, theme.sections]);
  const shown = size ?? most;
  const alignOf = (one: ScreenTheme["text"]["align"]) => ({ left: "items-start text-left", center: "items-center text-center", right: "items-end text-right" })[one];
  let li = 0;
  const lit = theme.display.chart.highlight && now ? now : null;
  return (
    <div
      ref={box}
      data-highlight={lit ? "" : undefined}
      className={cn("sv-words sv-chart justify-start", phase === "in" && `sv-in sv-in-${transition}`, phase === "out" && `sv-out sv-out-${transition}`)}
      style={{ padding: `${layout.margin}cqh ${layout.margin}cqw`, "--cs": chords.size, "--k": shown, visibility: size === null ? "hidden" : undefined } as CSSProperties}
      data-testid={phase === "out" ? "screen-out" : "screen-chart"}
      aria-hidden={phase === "out" || undefined}
    >
      <div className={cn("flex w-full flex-col", alignOf(text.align))} style={{ gap: "calc(var(--k) * 0.6cqmin)" }}>
        <svg width="0" height="0" className="absolute" aria-hidden>
          {(["default", "chorus", "bridge"] as const).map((kind) => (
            <OutlineFilter key={kind} id={`${id}-${kind}`} look={looks[kind]} size={shown} side={side} />
          ))}
        </svg>
        {passIndex === 0 && theme.title.show ? (
          <p className="sv-line text-[2.8cqmin] font-semibold tracking-[0.12em] uppercase opacity-70" style={theme.title.font ? { fontFamily: SCREEN_FONT_FAMILIES[theme.title.font] } : undefined}>
            {song.title}
          </p>
        ) : null}
        {passes.map(({ pass, peek }) => {
          let sung = 0;
          const kind = screenSectionKind(pass.section.type, pass.label ?? pass.section.label);
          const section = kind ? theme.sections[kind] : null;
          const look = looks[kind ?? "default"];
          const filter = effectFilter(look, `${id}-${kind ?? "default"}`);
          const label = pass.label ?? pass.section.label;
          const marked = !!section && section.mark !== "none";
          return (
            <div
              key={pass.id}
              className={cn("flex flex-col", marked ? "w-fit max-w-full" : "w-full", alignOf(look.align), marked && `sv-mark sv-mark-${section.mark}`, peek && "overflow-hidden")}
              style={{ gap: "calc(var(--k) * 0.18cqmin)", "--mark": look.color, color: look.color } as CSSProperties}
              data-pass={pass.id}
              data-current={peek ? undefined : ""}
              data-peek={peek ? "" : undefined}
              data-section={kind ?? undefined}
            >
              {label ? <p className="sv-flow-label" style={{ fontSize: "calc(var(--k) * 0.42cqmin)" }}>{label}</p> : null}
              {pass.lines.map((raw) => {
                const line = evenScreenLine(raw.id, raw.text, raw.chords);
                const note = raw.kind === "note";
                const stage = { text: line.text, chords: line, slide: 0, passIndex: chart.passes.indexOf(pass) };
                const beats = chords.show === "beats" && !note ? lineBars(song, stage) : [];
                const above = chords.show === "above" && !note && line.chords.length > 0;
                const onlyChords = line.text === "" && line.chords.length > 0;
                if (line.text === "" && !onlyChords) return null;
                const i = li++;
                // Counted as lyricSlides counts a pass's sung lines, to light the slide's.
                const at = raw.kind === "lyric" && line.text !== "" ? sung++ : -1;
                const lineNow = !peek && !!lit && at >= lit.from && at < lit.from + lit.count;
                const content = onlyChords ? (
                  <span className="sv-chord-row">{line.chords.map(({ chord }) => chordName(chord, chords)).join("   ")}</span>
                ) : (
                  <>
                    {beats.length > 0 ? <BeatRow bars={beats} chart={chart} options={chords} /> : null}
                    {above ? chordsAbove(line, chords) : line.text}
                  </>
                );
                return (
                  <p
                    key={raw.id}
                    className={cn("sv-line", above && "sv-has-chords", note && "sv-chart-note")}
                    data-line=""
                    data-now={lineNow ? "" : undefined}
                    data-line-id={line.lineId}
                    style={{ fontSize: "calc(var(--k) * 1cqmin)", filter, "--li": i, ...lineLook(look, text), ...(above ? { lineHeight: Math.max(look.lineHeight, 1.35 + chords.size) } : null) } as CSSProperties}
                  >
                    {!peek && phase !== "out" && BY_LINE.includes(transition) ? (
                      <span className="sv-reel">
                        <span className="sv-reel-in">{content}</span>
                      </span>
                    ) : (
                      content
                    )}
                  </p>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A font uploaded with the theme, loaded for the stage: its bytes fetched
 * and handed to the browser as a FontFace (the page's CSP only lets fonts
 * come from the app itself as files). Its family's name once it's ready;
 * null until then, or when it can't be read - the theme's font meanwhile.
 */
function useThemeFont(asset: ScreenThemeAsset | undefined): string | null {
  const [family, setFamily] = useState<string | null>(null);
  useEffect(() => {
    setFamily(null);
    if (!asset || typeof FontFace === "undefined") return;
    let current = true;
    const name = `sv-theme-${asset.id}`;
    fetch(asset.url)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
      .then((bytes) => new FontFace(name, bytes).load())
      .then((face) => {
        document.fonts.add(face);
        if (current) setFamily(name);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [asset?.id, asset?.url]);
  return family;
}
