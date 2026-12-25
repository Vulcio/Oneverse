import { addDays, chartBars, deckSlides, DeckDocumentSchema, localDate, lyricSlides, passageSlides, renderChart, screenCalendarRefs, screenLayers, songDocumentFromText, zonedInstant, type DeckCalendarEvent, type DeckCalendars, type EntityColor, type PassageLayout, type ScreenContentKind, type ScreenMode, type ScreenTheme, type ScreenThemeAsset } from "@oneverse/core";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScreenStage, type StageSong } from "@oneverse/screen/components/screen-stage";
import type { StageLive } from "@oneverse/screen/components/screen-widgets";
import { cn } from "@oneverse/ui/lib/utils";

// Public domain: John Newton's words (1779), and the stanza John P. Rees added (1859), sung here as a chorus.
const SAMPLE = `{key: G}
{start_of_verse: Verse 1}
[G]Amazing grace, how [C]sweet the [G]sound
That saved a wretch like [D]me
I [G]once was lost, but [C]now am [G]found
Was blind, but [D]now I [G]see
{end_of_verse}
{start_of_chorus: Chorus}
When [G]we've been there ten [C]thousand [G]years
Bright shining as the [D]sun
We've [G]no less days to [C]sing God's [G]praise
Than when we'd [D]first be[G]gun
{end_of_chorus}`;

/** How long a slide stays in a preview that plays by itself. */
const SLIDE_MS = 3200;

/**
 * A theme on a sample song (issue #194): the screen's own stage, small, at a
 * screen's shape (16:9 or 4:3), stepping through the slides by itself so its
 * transitions, reveals and background can be seen - while it's on screen.
 */
export function ScreenThemePreview({
  theme,
  mode,
  aspect = "16/9",
  playing = true,
  slide: fixed,
  assets,
  hiddenLayers,
  sample: kind = "songs",
  versesPerSlide = 1,
  passages,
  calendars,
  className,
  children,
}: {
  theme: ScreenTheme;
  mode?: ScreenMode;
  aspect?: "16/9" | "4/3";
  playing?: boolean;
  /** A slide shown instead of stepping through them. */
  slide?: number;
  /** The theme's own pictures, videos and fonts. */
  assets?: ScreenThemeAsset[];
  /** Layers a screen never shows (issue #287), left out of the preview too. */
  hiddenLayers?: readonly string[];
  /** What it plays (issue #402): the sample song, a sample Bible passage, or a sample deck (issue #682). */
  sample?: ScreenContentKind;
  /** The passage's verses on a slide. */
  versesPerSlide?: number;
  /** How the passage is cut into slides beyond that (issue #485). */
  passages?: PassageLayout;
  /** Its calendars' events (issue #291), when they're read; left out, sample ones. */
  calendars?: DeckCalendars;
  className?: string;
  /** Drawn over it: the template editor's grid (issue #268). */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const songs = useSampleSong(t("screens.sampleTitle"), t("screens.sampleWriters"));
  const passage = useSamplePassage(versesPerSlide, passages);
  const deck = useSampleDeck();
  const song = kind === "scripture" ? passage : kind === "slides" ? deck : songs;
  const [slide, setSlide] = useState(0);
  const sample = useSampleLive(song);
  const events = useSampleCalendars(theme, calendars);
  const live = useMemo(() => ({ ...sample, calendars: events, ...(hiddenLayers?.length && { layers: screenLayers(null, null, { id: "preview", hidden: hiddenLayers }) }) }), [sample, events, hiddenLayers]);
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  // Only what's on screen moves: a page of previews stays light.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible || fixed !== undefined) return;
    const timer = setInterval(() => setSlide((at) => (at + 1) % song.slides.length), SLIDE_MS);
    return () => clearInterval(timer);
  }, [playing, visible, fixed, song.slides.length]);

  return (
    <div ref={box} className={cn("relative overflow-hidden rounded-lg bg-black shadow-sm ring-1 ring-border", className)} style={{ aspectRatio: aspect }} data-testid="theme-preview">
      <ScreenStage className={cn("absolute inset-0", !visible && "[&_*]:[animation-play-state:paused]")} theme={theme} mode={mode} song={song} slide={(fixed ?? slide) % song.slides.length} assets={assets} live={live} />
      {children}
    </div>
  );
}

/** The sample song, as a set's song would be on a screen. */
export function useSampleSong(title: string, writers: string): StageSong {
  return useMemo(() => {
    const document = songDocumentFromText(null, { content: SAMPLE, format: "CHORDPRO" });
    const chart = renderChart(document);
    return { key: "sample", title, slides: lyricSlides(chart), credits: { writers: [writers], copyright: null, ccli: "22025" }, chart, bars: chartBars(chart, document) };
  }, [title, writers]);
}

/** A sample Bible passage (issue #402), John 3:16-18 in a public-domain translation, as a set's passage would be on a screen. */
export function useSamplePassage(versesPerSlide = 1, passages?: PassageLayout): StageSong {
  const { t } = useTranslation();
  const layout = JSON.stringify(passages ?? null);
  return useMemo(() => {
    const book = t("screens.samplePassage.book");
    const verses = ([16, 17, 18] as const).map((number) => ({ number, text: t(`screens.samplePassage.v${number}`) }));
    const cut = (JSON.parse(layout) as PassageLayout | null) ?? undefined;
    const slides = passageSlides({ bookName: book, chapters: [{ book: 43, chapter: 3, verses }], projection: true, template: { id: null, builtIn: null, name: null, versesPerSlide, passages: cut } });
    return { key: `sample-passage-${versesPerSlide}-${layout}`, title: `${book} 3:16-18`, slides, attribution: t("screens.samplePassage.credit") };
  }, [t, versesPerSlide, layout]);
}

/** A sample deck of slides (issue #682): a welcome, the notices and a thank-you, each with its notes, as a set's deck would be on a screen. */
export function useSampleDeck(): StageSong {
  const { t } = useTranslation();
  return useMemo(() => {
    const words = (id: string, text: string, y: number, size: number, bold = false) => ({ id, kind: "text", x: 160, y, w: 1600, h: Math.round(size * 1.6), size, paragraphs: [{ align: "center", runs: [{ text, ...(bold && { bold: true }) }] }] });
    const document = DeckDocumentSchema.parse({
      $schema: "deck-document/v1",
      revision: 0,
      slides: [
        { id: "sld_sample1", background: { color: "#1e3a5f" }, elements: [words("el_sample1", t("screens.sampleDeck.welcome"), 380, 120, true), words("el_sample2", t("screens.sampleDeck.welcomeLine"), 640, 56)], notes: t("screens.sampleDeck.welcomeNotes") },
        { id: "sld_sample2", background: { color: "#3b1e5f" }, elements: [words("el_sample3", t("screens.sampleDeck.notices"), 200, 96, true), words("el_sample4", t("screens.sampleDeck.noticesLine"), 460, 56)], notes: t("screens.sampleDeck.noticesNotes") },
        { id: "sld_sample3", background: { color: "#5f3b1e" }, elements: [words("el_sample5", t("screens.sampleDeck.thanks"), 440, 120, true)], notes: t("screens.sampleDeck.thanksNotes") },
      ],
    });
    return { key: "sample-deck", title: t("screens.sampleDeck.title"), slides: deckSlides(document), deck: { document, look: { files: [] } } };
  }, [t]);
}

/** What a template's widgets show in a preview (issue #268): a next song, a running countdown, a message. */
export function useSampleLive(song: StageSong): StageLive {
  const { t } = useTranslation();
  const [started] = useState(() => Date.now());
  return useMemo(
    () => ({
      preview: true,
      nextSong: { title: t("screens.widgetSample.nextTitle"), slides: [{ passIndex: 0, passId: "next", label: null, lines: [t("screens.widgetSample.nextLine1"), t("screens.widgetSample.nextLine2")], part: 0 }] },
      details: { title: song.title, key: "G", tempo: 72 },
      item: { title: song.title, position: 2, count: 6 },
      setSlides: { counts: [4, song.slides.length, 5, 6, 3, 4], item: 1 },
      nextItem: { title: t("screens.widgetSample.nextTitle") },
      itemStartedAt: started,
      operator: { kind: "countdown", duration: 300, startedAt: started, elapsed: 0 },
      offset: 0,
    }),
    [t, song.title, started],
  );
}

/** The events a template's calendars show in a preview (issue #291): those read, else a few made up, in the days to come. */
function useSampleCalendars(theme: ScreenTheme, calendars: DeckCalendars | undefined): DeckCalendars {
  const { t } = useTranslation();
  return useMemo(() => {
    if (calendars) return calendars;
    const refs = screenCalendarRefs([theme]);
    if (refs.length === 0) return {};
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const today = localDate(new Date(), timeZone);
    const event = (title: "prayer" | "youth" | "service" | "choir", days: number, time: string, color: EntityColor): DeckCalendarEvent => {
      const date = addDays(today, days);
      const startsAt = zonedInstant(date, time, timeZone);
      const name = t(`screens.widgetSample.events.${title}`);
      return { id: title, date, startsAt, endsAt: new Date(Date.parse(startsAt) + 90 * 60_000).toISOString(), timeZone, title: name, place: t("screens.widgetSample.events.hall"), team: null, type: { id: title, name, color } };
    };
    const events = [event("prayer", 1, "19:00", "violet"), event("youth", 2, "18:30", "orange"), event("service", 4, "10:00", "sky"), event("choir", 6, "20:00", "green")];
    return Object.fromEntries(refs.map(({ key }) => [key, events]));
  }, [theme, calendars, t]);
}
