import { SHEET_INSTRUMENTS, chartNotation, fitVoices, formatChord, formatKey, parseKey, readSheetMusic, sheetMusicText, sheetClock, sheetInstrumentOf, shownVoices, stepsToKey, writeSheetMusic, type Attachment, type ChordNotationValue, type DiagramPlayer, type SheetInstrumentKey, type SheetMusic, type SheetRows, type SheetVoice } from "@oneverse/core";
import { Expand, Play, Printer, Repeat, SlidersHorizontal, Square, SunMoon, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Slider } from "@oneverse/ui/components/slider";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { Spinner } from "@oneverse/ui/components/spinner";
import { groupText } from "@oneverse/ui/lib/texts";
import { cn } from "@oneverse/ui/lib/utils";
import { useBarsClock } from "#/lib/bars-clock";
import { useFollowMusic } from "#/lib/follow-music";
import { setPdfFullScreen, usePdfFullScreen } from "#/lib/pdf-full-screen";
import { sheetBeat, updateMetronome, useMetronome } from "#/lib/metronome-engine";
import { SheetPrint } from "#/components/sheet-print";
import { openSheetDrawing, type ChordName, type DrawnBar, type SheetDrawing } from "#/lib/sheet-drawing";
import { useSheetRecording, type SheetChart, type SheetRecording } from "#/lib/sheet-recording";
import { leadPages, pageFollower, useSheetRows } from "#/lib/sheet-pages";
import { useSheetPlayer, type SheetRange, type SheetTempo } from "#/lib/sheet-player";
import { changeSheetChoices, changeSongSheet, switchSheetPaper, useRegisterSheetView, useSheetChoices } from "#/lib/sheet-view";

/** A button over the music, full screen: see-through, so it shows under it. */
export const FULL_SCREEN_BUTTON = "flex size-11 items-center justify-center rounded-full border bg-card/60 text-foreground shadow-md backdrop-blur-sm hover:bg-card [&_svg]:size-5";

/** Kept out of the component: an empty list new on each render would restart the clock. */
const NO_BARS: never[] = [];

/** The sheet's chord symbols as the player reads chords; a number counts from the key its bar is in, a minor one's own note when the song is minor. */
function chordNames(value: ChordNotationValue | undefined, written: string, minor: boolean): ChordName | undefined {
  const notation = chartNotation(value);
  if (notation === "english") return undefined;
  const bars = notation === "solfege" ? [] : (readSheetMusic(written)?.score.bars ?? []);
  return (chord, bar) => formatChord(chord, notation, formatKey({ semitone: (((7 * (bars[bar]?.fifths ?? 0) + (minor ? 9 : 0)) % 12) + 12) % 12, minor }));
}

export interface SheetMusicProps {
  songVersionId: string;
  /** What the metronome is started as, in a set the item. */
  songId: string;
  files: Attachment[];
  open: (file: Attachment) => Promise<Uint8Array>;
  /** The key it's played in here, as it sounds. */
  playedKey: string | null;
  /** A song without a key: the semitones it's moved by here. */
  steps: number;
  /** How much bigger than usual, the player's text size. */
  size: number;
  /** Its notes can be played, at this tempo (Practice); left out, they're only shown (Live). */
  tempo?: SheetTempo;
  /** The song's chart, whose sections say where a recording is. */
  chart: SheetChart | null;
  /** Its files: the ones playing say where each section starts. */
  recordings: Attachment[];
  /** How the player reads chords; letters when left out. */
  notation?: ChordNotationValue;
  /** Who reads it: their instrument's sheet until they choose one. */
  player?: DiagramPlayer;
  /** The song's title, over the music when it has the whole screen. */
  title: string;
  /** What a printed sheet says above the music; left out, it isn't printed from here (Live). */
  print?: { credits: string | null };
}

/**
 * A song's MusicXML file as sheet music (issue #1043): in the key it's played
 * in, broken into lines for the screen, for the voices and the instrument
 * someone chose. With the metronome, the bar being played is lit and kept in
 * view, as with the song's recording; in Practice, its notes are played.
 */
export function SheetMusicView({
  songVersionId,
  songId,
  files,
  open,
  playedKey,
  steps,
  size,
  tempo,
  chart,
  recordings,
  notation,
  player,
  title,
  print,
}: SheetMusicProps) {
  const { t } = useTranslation();
  useRegisterSheetView();
  const choices = useSheetChoices();
  const mine = choices.songs[songVersionId];
  const file = files.find((one) => one.id === mine?.fileId) ?? files[0]!;
  const [read, setRead] = useState<{ id: string; music: SheetMusic | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    open(file)
      .then((bytes) => {
        const text = sheetMusicText(bytes);
        if (!cancelled) setRead({ id: file.id, music: text ? readSheetMusic(text) : null });
      })
      .catch(() => {
        if (!cancelled) setRead({ id: file.id, music: null });
      });
    return () => {
      cancelled = true;
    };
    // `open` is the page's, new on each render.
  }, [file.id]);
  const music = read?.id === file.id ? read.music : undefined;

  return (
    <div className="flex flex-col gap-3" data-testid="sheet-music">
      {files.length > 1 ? (
        <NativeSelect compact className="self-start" value={file.id} onChange={(event) => changeSongSheet(songVersionId, { fileId: event.target.value, voices: undefined })} aria-label={t("sheetMusic.which")} data-testid="sheet-file">
          {files.map((one) => (
            <option key={one.id} value={one.id}>
              {one.filename}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      {music === undefined ? <Opening name={file.filename} /> : music && music.score.voices.length ? <Score key={file.id} songVersionId={songVersionId} songId={songId} music={music} name={file.filename} playedKey={playedKey} moved={steps} size={size} tempo={tempo} chart={chart} recordings={recordings} notation={notation} reader={player} title={title} print={print} /> : <p className="text-sm text-destructive">{t("sheetMusic.unreadable", { name: file.filename })}</p>}
    </div>
  );
}

function Opening({ name }: { name: string }) {
  const { t } = useTranslation();
  return (
    <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
      <Spinner />
      {t("chartView.loading", { name })}
    </p>
  );
}

function Score({ songVersionId, songId, music, name, playedKey, moved, size, tempo, chart, recordings, notation: onCharts, reader, title, print }: { music: SheetMusic; name: string; moved: number; reader?: DiagramPlayer } & Pick<SheetMusicProps, "songVersionId" | "songId" | "playedKey" | "size" | "tempo" | "chart" | "recordings" | "notation" | "title" | "print">) {
  const { t } = useTranslation();
  const { instrument: picked, staves, chordNames: chordsAs, paper, songs } = useSheetChoices();
  const notation = chordsAs ?? onCharts;
  const fullScreen = usePdfFullScreen();
  // Theirs until they choose; "Voices or piano" is a choice too.
  const instrument = picked === undefined ? sheetInstrumentOf(reader ?? {}) : picked;
  const { voices: chosen, verse, volumes } = songs[songVersionId] ?? {};
  const { score } = music;
  const steps = stepsToKey(score, playedKey) ?? moved;
  const shown = shownVoices(score.voices, chosen);
  const voiceName = (voice: SheetVoice) => voice.name ?? t("sheetMusic.voice", { number: score.voices.indexOf(voice) + 1 });

  const host = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<SheetDrawing | null>(null);
  const [bars, setBars] = useState<DrawnBar[]>([]);
  const [failed, setFailed] = useState(false);
  const player = useSheetPlayer({ songId, music, tempo: tempo ?? {}, steps, instrument, shown, volumes });
  const recording = useSheetRecording({ songId, music, chart, recordings });
  const sheet = useRef<HTMLDivElement>(null);
  const rows = useSheetRows(() => sheet.current, bars);
  const loopedNow = useRef<SheetRange | null>(null);
  const { light, pass, place } = useFollowedBar(songId, music, bars, recording, { sheet, rows, loop: loopedNow });
  // The bars looped, or the first one tapped, waiting for the last. Kept when the piano stops, so Play goes over them again.
  const [loop, setLoop] = useState<(SheetRange & { by: "piano" | "recording" }) | null>(null);
  const [choosing, setChoosing] = useState<{ first: number | null; missing?: boolean } | null>(null);
  const looped = loop && (loop.by === "piano" ? !recording.playing : recording.looping) ? loop : null;
  loopedNow.current = looped;
  const pianoLoop = looped?.by === "piano" ? looped : null;
  // As printed; the notes before a first bar ("X1") as the bar they lead to.
  const barNumber = (at: number) => score.bars.slice(score.order[at]!.bar).find(({ number }) => /^\d+$/.test(number))?.number ?? String(score.order[at]!.bar + 1);
  const loopOver = (range: SheetRange) => {
    if (recording.playing) {
      if (!recording.loopOver(range)) return setChoosing({ first: null, missing: true });
    } else player.playFrom(range.first, range);
    setLoop({ ...range, by: recording.playing ? "recording" : "piano" });
    setChoosing(null);
  };
  const endLoop = () => {
    if (looped?.by === "recording") recording.endLoop();
    else player.endLoop();
    setLoop(null);
  };
  const verseShown = verse === "sung" ? (score.verses[pass - 1] ?? score.verses[0]) : verse && score.verses.includes(verse) ? verse : null;
  const written = useMemo(() => writeSheetMusic(music, { voices: shown.map((voice) => voice.id), staves, steps, instrument, verse: verseShown }), [music, shown.map((voice) => voice.id).join(), staves, steps, instrument, verseShown]);
  const minor = !!(playedKey && parseKey(playedKey)?.minor);
  const chordName = useMemo(() => chordNames(notation, written, minor), [notation, written, minor]);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Drawn beside the one shown, which stays until this one is ready.
    const page = document.createElement("div");
    openSheetDrawing(page, written, { chordName })
      .then((opened) => {
        if (cancelled || !host.current) return;
        host.current.replaceChildren(page);
        setFailed(false);
        setDrawing(opened);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [written, chordName]);

  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!drawing || width === 0) return;
    try {
      // A little smaller on a phone, for a few bars a line.
      setBars(drawing.draw(size * (width < 600 ? 0.68 : 0.8)));
    } catch {
      setFailed(true);
    }
  }, [drawing, width, size]);

  const fits = fitVoices(shown, { steps, instrument });
  const named = (id: string) => voiceName(score.voices.find((voice) => voice.id === id)!);
  const notices = instrument
    ? [
        ...(SHEET_INSTRUMENTS[instrument].above ? [t("sheetMusic.transposed")] : []),
        ...fits.flatMap(({ voice, octaves }) => (octaves === null ? [t("sheetMusic.outOfRange", { voice: named(voice) })] : octaves ? [t(octaves > 0 ? "sheetMusic.octaveUp" : "sheetMusic.octaveDown", { voice: named(voice), count: Math.abs(octaves) })] : [])),
      ]
    : [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {tempo ? (
          <>
            <Button type="button" size="sm" variant={player.playing ? "default" : "outline"} className="pointer-coarse:h-10" onClick={() => (player.playing ? player.stop() : player.playFrom(pianoLoop?.first ?? null, pianoLoop))} disabled={player.disabled} data-testid="sheet-play">
              {player.playing ? <Square /> : <Play />}
              {player.playing ? t("sheetMusic.stop") : t("sheetMusic.play")}
            </Button>
            <Volumes songVersionId={songVersionId} songId={songId} voices={score.voices} name={voiceName} volumes={volumes} />
            <Button type="button" variant={looped || choosing ? "secondary" : "outline"} size="icon" className="size-8 pointer-coarse:size-10" aria-pressed={!!(looped || choosing)} aria-label={t("chordGrid.loop")} title={t("chordGrid.loop")} disabled={player.disabled} onClick={() => (looped ? endLoop() : setChoosing(choosing ? null : { first: null }))} data-testid="sheet-loop">
              <Repeat />
            </Button>
          </>
        ) : null}
        {score.voices.length > 1 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("sheetMusic.voices")}>
            {score.voices.map((voice) => {
              const on = shown.includes(voice);
              return (
                <button
                  key={voice.id}
                  type="button"
                  aria-pressed={on}
                  // One is always shown.
                  disabled={on && shown.length === 1}
                  onClick={() => {
                    const next = score.voices.filter((one) => (one === voice ? !on : shown.includes(one)));
                    changeSongSheet(songVersionId, { voices: next.length === score.voices.length ? undefined : next.map((one) => one.id) });
                  }}
                  className={cn("h-8 rounded-full border px-3 text-sm pointer-coarse:h-10", on ? "border-primary/40 bg-primary/10 font-medium" : "text-muted-foreground hover:text-foreground")}
                  data-testid="sheet-voice"
                >
                  {voiceName(voice)}
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="ml-auto flex items-center gap-1.5">
          <Button type="button" variant="outline" size="icon" className="size-8 pointer-coarse:size-10" aria-label={t("sheetMusic.paper")} title={t("sheetMusic.paper")} onClick={switchSheetPaper} data-testid="sheet-paper-switch">
            <SunMoon />
          </Button>
          {print ? (
            <Button type="button" variant="outline" size="icon" className="size-8 pointer-coarse:size-10" aria-label={t("sheetMusic.print")} title={t("sheetMusic.print")} disabled={printing || failed} onClick={() => setPrinting(true)} data-testid="sheet-print">
              <Printer />
            </Button>
          ) : null}
          {/* Live's is in its header. */}
          {tempo ? (
            <Button type="button" variant="outline" size="icon" className="size-8 pointer-coarse:size-10" aria-label={t("live.fullScreen")} title={t("live.fullScreen")} onClick={() => setPdfFullScreen(true)} data-testid="pdf-full-screen">
              <Expand />
            </Button>
          ) : null}
          <Popover>
            <PopoverTrigger render={<Button type="button" variant="outline" size="sm" className="pointer-coarse:h-10" data-testid="sheet-options" />}>
              <SlidersHorizontal />
              {instrument ? groupText(t, "sheetMusic.instruments", instrument) : t("sheetMusic.options")}
            </PopoverTrigger>
            <PopoverContent align="end" className="flex w-72 flex-col gap-4">
              <Choice label={t("sheetMusic.instrument")} hint={t("sheetMusic.instrumentHint")}>
                {(id) => (
                  <NativeSelect id={id} value={instrument ?? ""} onChange={(event) => changeSheetChoices({ instrument: (event.target.value || null) as SheetInstrumentKey | null })} data-testid="sheet-instrument">
                    <option value="">{t("sheetMusic.asWritten")}</option>
                    {Object.keys(SHEET_INSTRUMENTS).map((key) => (
                      <option key={key} value={key}>
                        {groupText(t, "sheetMusic.instruments", key)}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Choice>
              <Choice label={t("sheetMusic.chordNames")}>
                {(id) => (
                  <NativeSelect id={id} value={chordsAs ?? ""} onChange={(event) => changeSheetChoices({ chordNames: (event.target.value || undefined) as ChordNotationValue | undefined })} data-testid="sheet-chord-names">
                    <option value="">{t("sheetMusic.chordNamesOwn")}</option>
                    <option value="LETTERS">{t("dashboard.notationLetters")}</option>
                    <option value="SOLFEGE">{t("dashboard.notationSolfege")}</option>
                    <option value="NASHVILLE">{t("dashboard.notationNashville")}</option>
                    <option value="ROMAN">{t("dashboard.notationRoman")}</option>
                  </NativeSelect>
                )}
              </Choice>
              {score.voices.length > 1 && !instrument ? (
                <Choice label={t("sheetMusic.staves")}>
                  {(id) => (
                    <NativeSelect id={id} value={staves ?? "together"} onChange={(event) => changeSheetChoices({ staves: event.target.value === "apart" ? "apart" : "together" })} data-testid="sheet-staves">
                      <option value="together">{t("sheetMusic.stavesTogether")}</option>
                      <option value="apart">{t("sheetMusic.stavesApart")}</option>
                    </NativeSelect>
                  )}
                </Choice>
              ) : null}
              {score.verses.length > 1 ? (
                <Choice label={t("sheetMusic.verses")}>
                  {(id) => (
                    <NativeSelect id={id} value={verse === "sung" ? verse : (verseShown ?? "")} onChange={(event) => changeSongSheet(songVersionId, { verse: event.target.value || undefined })} data-testid="sheet-verse">
                      <option value="">{t("sheetMusic.versesAll")}</option>
                      <option value="sung">{t("sheetMusic.versesSung")}</option>
                      {score.verses.map((one) => (
                        <option key={one} value={one}>
                          {t("sheetMusic.verse", { verse: one })}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Choice>
              ) : null}
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {notices.length ? (
        <p className="text-sm text-muted-foreground" role="status" data-testid="sheet-notice">
          {notices.join(" ")}
        </p>
      ) : null}
      {recording.playing && !recording.follower ? (
        <p className="text-sm text-muted-foreground" role="status" data-testid="sheet-unfollowed">
          {t("sheetMusic.unfollowed")}
        </p>
      ) : null}
      {looped || choosing ? (
        <div className="sticky top-(--grid-sticky-top,0px) z-20 flex items-center gap-2 rounded-md border border-amber-500/60 bg-card px-2 py-1.5 text-sm" data-full-screen-keep data-testid="sheet-loop-bar">
          <Repeat className="size-4 shrink-0 text-amber-500" aria-hidden />
          <span className="mr-auto" role="status">
            {choosing ? `${choosing.missing ? `${t("sheetMusic.loopMissing")} ` : ""}${choosing.first === null ? t("chordGrid.loopFirst") : t("chordGrid.loopLast", { n: barNumber(choosing.first) })}` : t("chordGrid.looping", { first: barNumber(looped!.first), last: barNumber(looped!.last) })}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => (choosing ? setChoosing(null) : endLoop())} data-testid="sheet-loop-stop">
            <X />
            {choosing ? t("chordGrid.cancel") : t("chordGrid.stopLoop")}
          </Button>
        </div>
      ) : null}
      {failed ? <p className="text-sm text-destructive">{t("sheetMusic.undrawn", { name })}</p> : bars.length === 0 ? <Opening name={name} /> : null}
      {/* Full screen, Play is all that stays of what's above: in the corner across from the way back. */}
      {fullScreen && tempo
        ? createPortal(
            <button type="button" onClick={() => (player.playing ? player.stop() : player.playFrom(pianoLoop?.first ?? null, pianoLoop))} disabled={player.disabled} aria-label={t(player.playing ? "sheetMusic.stop" : "sheetMusic.play")} title={t(player.playing ? "sheetMusic.stop" : "sheetMusic.play")} className={cn("fixed top-[calc(0.5rem+env(safe-area-inset-top))] left-[calc(0.5rem+env(safe-area-inset-left))] z-50 disabled:opacity-50", FULL_SCREEN_BUTTON)} data-testid="sheet-full-screen-play">
              {player.playing ? <Square /> : <Play />}
            </button>,
            document.body,
          )
        : null}
      {/* To the screen's edges on a phone. */}
      <div className={cn("max-sm:-mx-(--gutter)", paper && "py-2 sm:rounded-md sm:px-2")} data-sheet-paper={paper ?? "app"} data-full-screen-keep>
      <p className="hidden h-14 items-center justify-center px-28 font-semibold in-data-pdf-full-screen:flex" data-testid="sheet-full-screen-title">
        <span className="truncate">{title}</span>
      </p>
      <div
        ref={sheet}
        className={cn("relative", failed && "hidden", tempo && !player.disabled && "cursor-pointer")}
        // A bar tapped plays from there: the next time it comes, when it's played several times.
        onClick={(event) => {
          if (!tempo) return;
          const page = event.currentTarget.getBoundingClientRect();
          const [x, y] = [event.clientX - page.left, event.clientY - page.top];
          const near = bars.flatMap((bar, index) => (x >= bar.left && x < bar.left + bar.width && y >= bar.top - 40 && y < bar.top + bar.height + 40 ? [{ index, off: Math.abs(y - bar.top - bar.height / 2) }] : [])).sort((a, b) => a.off - b.off)[0];
          if (!near) return;
          const places = score.order.flatMap(({ bar }, index) => (bar === near.index ? [index] : []));
          const next = places.find((one) => one >= place.current) ?? places[0];
          if (next === undefined) return;
          if (choosing) {
            if (choosing.first === null) return setChoosing({ first: next });
            // Tapped in either order; the last one as it next comes after the first.
            const one = choosing.first;
            const after = places.find((at) => at >= one);
            const before = places.filter((at) => at < one).at(-1);
            // Further back on the page: that bar is the first.
            const backwards = near.index < score.order[one]!.bar && before !== undefined;
            return loopOver(backwards || after === undefined ? { first: before!, last: one } : { first: one, last: after });
          }
          // The recording playing goes there; a bar it hasn't got leaves it where it is.
          if (recording.playing) recording.goTo(next);
          else {
            // Outside the loop: no longer looping, as with the recording.
            const kept = pianoLoop ? places.find((at) => at >= pianoLoop.first && at <= pianoLoop.last) : undefined;
            if (pianoLoop && kept === undefined) setLoop(null);
            player.playFrom(kept ?? next, kept === undefined ? null : pianoLoop);
          }
        }}
        data-testid="sheet-page" data-state={bars.length ? "drawn" : "drawing"} data-bars={bars.length}>
        {(looped || (choosing && choosing.first !== null)) &&
          [...new Set(score.order.slice(looped?.first ?? choosing!.first!, (looped?.last ?? choosing!.first!) + 1).map(({ bar }) => bar))].map((bar) => bars[bar] && <div key={bar} className="absolute border-b-3 border-amber-500 bg-amber-500/10" style={{ left: bars[bar].left, top: bars[bar].top - 12, width: bars[bar].width, height: bars[bar].height + 24 }} data-testid="sheet-looped" data-bar={bar + 1} />)}
        {light}
        {/* Drawn in black: turned over in the dark. */}
        <div ref={host} className={cn("relative", paper ? paper === "dark" && "invert" : "dark:invert")} role="img" aria-label={t("sheetMusic.label", { name })} />
      </div>
      </div>
      {printing && print ? (
        <SheetPrint
          written={written}
          chordName={chordName}
          size={size}
          title={title}
          credits={print.credits}
          // Whose part it is, on the paper: the instrument, and the voices when some are hidden.
          part={[instrument && groupText(t, "sheetMusic.instruments", instrument), shown.length < score.voices.length && shown.map(voiceName).join(", ")].filter(Boolean).join(" · ")}
          onDone={(drawn) => {
            setPrinting(false);
            if (!drawn) setFailed(true);
          }}
        />
      ) : null}
    </>
  );
}

/** How loud each voice plays, and the click with them: one's own a little louder, or silent to play it oneself. */
function Volumes({ songVersionId, songId, voices, name, volumes = {} }: { songVersionId: string; songId: string; voices: SheetVoice[]; name: (voice: SheetVoice) => string; volumes?: Record<string, number> }) {
  const { t } = useTranslation();
  const { settings } = useMetronome();
  const change = (voice: SheetVoice, volume: number) => changeSongSheet(songVersionId, { volumes: { ...volumes, [voice.id]: volume } });
  return (
    <Popover>
      <PopoverTrigger render={<Button type="button" variant="outline" size="icon" className="size-8 pointer-coarse:size-10" aria-label={t("sheetMusic.volumes")} title={t("sheetMusic.volumes")} data-testid="sheet-volumes" />}>
        <Volume2 />
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3">
        {voices.map((voice) => {
          const volume = volumes[voice.id] ?? 1;
          return <Volume key={voice.id} label={name(voice)} volume={volume} onChange={(next) => change(voice, next)} onMute={() => change(voice, volume ? 0 : 1)} />;
        })}
        <div className="border-t pt-3">
          <Volume label={t("sheetMusic.click")} volume={settings.volume} onChange={(volume) => updateMetronome({ volume }, songId)} onMute={() => updateMetronome({ volume: settings.volume ? 0 : 0.8 }, songId)} />
        </div>
        <p className="text-xs text-muted-foreground">{t("sheetMusic.volumesHint")}</p>
      </PopoverContent>
    </Popover>
  );
}

function Volume({ label, volume, onChange, onMute }: { label: string; volume: number; onChange: (volume: number) => void; onMute: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2" data-testid="sheet-volume">
      <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" aria-pressed={volume === 0} aria-label={t("sheetMusic.mute", { voice: label })} title={t("sheetMusic.mute", { voice: label })} onClick={onMute}>
        {volume === 0 ? <VolumeX /> : <Volume2 />}
      </Button>
      <span className="w-20 shrink-0 truncate text-sm">{label}</span>
      <div className="min-w-0 flex-1">
        <Slider label={label} value={Math.round(volume * 100)} min={0} max={100} step={5} unit="%" onChange={(next) => onChange(next / 100)} />
      </div>
    </div>
  );
}

function Choice({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/**
 * The bar the metronome has reached, lit, with a line at its note, and the
 * time through its repeat (a hymn's verse). With the song's recording (issue
 * #1046), the bar it plays; nothing while it plays what the sheet hasn't got.
 */
function useFollowedBar(songId: string, music: SheetMusic, bars: DrawnBar[], { playing: recorded, positionNow }: SheetRecording, { sheet: page, rows, loop }: { sheet: RefObject<HTMLDivElement | null>; rows: SheetRows; loop: RefObject<SheetRange | null> }) {
  const { score } = music;
  const { source, position } = useBarsClock(songId, NO_BARS);
  const follow = useFollowMusic();
  const { settings, sheet } = useMetronome();
  const { denominator } = settings;
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [pass, setPass] = useState(1);
  /** The bar it has reached, by its place in the order played. */
  const place = useRef(0);
  const from = sheet && sheet.songId === songId ? sheet.zero : sheetClock(score, { denominator }).zero;
  // Quarter notes from the start of what's played, or null where there's nothing to light.
  const following = useMemo(() => {
    if (!follow) return null;
    if (recorded || source === "stems") return positionNow;
    return position ? () => from + (sheetBeat(sheet, position()) * 4) / denominator : null;
  }, [follow, recorded, source, positionNow, position, from, denominator, sheet]);
  useEffect(() => {
    const [lit, needle] = [box.current!, line.current!];
    if (!following) {
      lit.hidden = needle.hidden = true;
      place.current = 0;
      setPass(1);
      return;
    }
    const turnPages = pageFollower(page.current!, rows, music, () => loop.current);
    let letGo: (() => void) | null = null;
    let last = -1;
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick);
      const at = following() ?? -Infinity;
      let index = score.order.findIndex(({ start }) => start > at + 1e-6);
      index = (index < 0 ? score.order.length : index) - 1;
      const played = score.order[index];
      const bar = played ? bars[played.bar] : undefined;
      // Before its first note, or past its last.
      const off = !played || !bar || at >= played.start + score.bars[played.bar]!.beats;
      lit.hidden = needle.hidden = off;
      if (off) {
        letGo?.();
        letGo = null;
        return;
      }
      letGo ??= leadPages();
      if (index !== last) {
        last = place.current = index;
        Object.assign(lit.style, { left: `${bar.left}px`, top: `${bar.top - 12}px`, width: `${bar.width}px`, height: `${bar.height + 24}px` });
        Object.assign(needle.style, { top: lit.style.top, height: lit.style.height });
        lit.dataset.bar = String(played.bar + 1);
        lit.dataset.pass = String(played.pass);
        setPass(played.pass);
      }
      turnPages(at, index);
      needle.style.left = `${(bar.notes.filter((note) => note.at <= at - played.start + 0.01).at(-1) ?? bar.notes[0])?.left ?? bar.left}px`;
    });
    return () => {
      cancelAnimationFrame(frame);
      letGo?.();
    };
  }, [following, music, bars, rows]);
  const light = (
    <>
      <div ref={box} hidden className="absolute rounded bg-primary/15" data-testid="sheet-now" />
      <div ref={line} hidden className="absolute w-0.5 rounded bg-primary/70" />
    </>
  );
  return { light, pass, place };
}
