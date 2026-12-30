import { SHEET_INSTRUMENTS, fitVoices, nearestKey, parseKey, readSheetMusic, sheetMusicText, shownVoices, writeSheetMusic, type Attachment, type SheetInstrumentKey, type SheetMusic, type SheetVoice } from "@oneverse/core";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { Spinner } from "@oneverse/ui/components/spinner";
import { groupText } from "@oneverse/ui/lib/texts";
import { cn } from "@oneverse/ui/lib/utils";
import { useBarsClock } from "#/lib/bars-clock";
import { useFollowMusic } from "#/lib/follow-music";
import { keepInView } from "#/lib/follow-view";
import { useMetronome } from "#/lib/metronome-engine";
import { openSheetDrawing, type DrawnBar, type SheetDrawing } from "#/lib/sheet-drawing";
import { changeSheetChoices, changeSongSheet, useRegisterSheetView, useSheetChoices } from "#/lib/sheet-view";

/** Kept out of the component: an empty list new on each render would restart the clock. */
const NO_BARS: never[] = [];

/** Semitones from the sheet's key to the one the song is played in, the short way round. By key signature: a sheet rarely says if it's minor. */
function stepsTo(playedKey: string | null, fifths: number): number | null {
  const key = playedKey ? parseKey(playedKey) : null;
  if (!key) return null;
  const major = key.semitone + (key.minor ? 3 : 0);
  return nearestKey(major - 7 * fifths);
}

/**
 * A song's MusicXML file as sheet music (issue #1043): in the key it's played
 * in, broken into lines for the screen, for the voices and the instrument
 * someone chose. With the metronome, the bar being played is lit and kept in
 * view.
 */
export function SheetMusicView({
  songVersionId,
  songId,
  files,
  open,
  playedKey,
  steps,
  size,
}: {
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
}) {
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
      {music === undefined ? <Opening name={file.filename} /> : music && music.score.voices.length ? <Score key={file.id} songVersionId={songVersionId} songId={songId} music={music} name={file.filename} playedKey={playedKey} moved={steps} size={size} /> : <p className="text-sm text-destructive">{t("sheetMusic.unreadable", { name: file.filename })}</p>}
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

function Score({ songVersionId, songId, music, name, playedKey, moved, size }: { songVersionId: string; songId: string; music: SheetMusic; name: string; playedKey: string | null; moved: number; size: number }) {
  const { t } = useTranslation();
  const { instrument, staves, songs } = useSheetChoices();
  const { voices: chosen, verse } = songs[songVersionId] ?? {};
  const { score } = music;
  const steps = stepsTo(playedKey, score.bars[0]!.fifths) ?? moved;
  const shown = shownVoices(score.voices, chosen);
  const voiceName = (voice: SheetVoice) => voice.name ?? t("sheetMusic.voice", { number: score.voices.indexOf(voice) + 1 });

  const host = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<SheetDrawing | null>(null);
  const [bars, setBars] = useState<DrawnBar[]>([]);
  const [failed, setFailed] = useState(false);
  const { light, pass } = useFollowedBar(songId, music, bars);
  const verseShown = verse === "sung" ? (score.verses[pass - 1] ?? score.verses[0]) : verse && score.verses.includes(verse) ? verse : null;
  const written = useMemo(() => writeSheetMusic(music, { voices: shown.map((voice) => voice.id), staves, steps, instrument, verse: verseShown }), [music, shown.map((voice) => voice.id).join(), staves, steps, instrument, verseShown]);

  useEffect(() => {
    let cancelled = false;
    // Drawn beside the one shown, which stays until this one is ready.
    const page = document.createElement("div");
    openSheetDrawing(page, written)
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
  }, [written]);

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
        <Popover>
          <PopoverTrigger render={<Button type="button" variant="outline" size="sm" className="ml-auto pointer-coarse:h-10" data-testid="sheet-options" />}>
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
      {notices.length ? (
        <p className="text-sm text-muted-foreground" role="status" data-testid="sheet-notice">
          {notices.join(" ")}
        </p>
      ) : null}
      {failed ? <p className="text-sm text-destructive">{t("sheetMusic.undrawn", { name })}</p> : bars.length === 0 ? <Opening name={name} /> : null}
      {/* To the screen's edges on a phone. Drawn in black: turned over in the dark. */}
      <div className={cn("relative max-sm:-mx-(--gutter)", failed && "hidden")} data-testid="sheet-page" data-state={bars.length ? "drawn" : "drawing"} data-bars={bars.length}>
        {light}
        <div ref={host} className="relative dark:invert" role="img" aria-label={t("sheetMusic.label", { name })} />
      </div>
    </>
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
 * time through its repeat (a hymn's verse). The metronome's first beat is the
 * sheet's first full bar: a pickup falls in its count-in. Not with a
 * recording, whose bars aren't matched to the sheet's yet (issue #1046).
 */
function useFollowedBar(songId: string, { score }: SheetMusic, bars: DrawnBar[]) {
  const { source, position } = useBarsClock(songId, NO_BARS);
  const follow = useFollowMusic();
  const { denominator } = useMetronome().settings;
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [pass, setPass] = useState(1);
  const from = score.order.find(({ bar }) => !score.bars[bar]!.pickup)?.start ?? 0;
  const following = follow && position && source !== "stems" ? position : null;
  useEffect(() => {
    const [lit, needle] = [box.current!, line.current!];
    if (!following) {
      lit.hidden = needle.hidden = true;
      setPass(1);
      return;
    }
    let last = -1;
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick);
      const at = from + (following() * 4) / denominator;
      let index = score.order.findIndex(({ start }) => start > at + 1e-6);
      index = (index < 0 ? score.order.length : index) - 1;
      const played = score.order[index];
      const bar = played ? bars[played.bar] : undefined;
      // Before its first note, or past its last.
      const off = !played || !bar || at >= played.start + score.bars[played.bar]!.beats;
      lit.hidden = needle.hidden = off;
      if (off) return;
      if (index !== last) {
        last = index;
        Object.assign(lit.style, { left: `${bar.left}px`, top: `${bar.top - 12}px`, width: `${bar.width}px`, height: `${bar.height + 24}px` });
        Object.assign(needle.style, { top: lit.style.top, height: lit.style.height });
        lit.dataset.bar = String(played.bar + 1);
        lit.dataset.pass = String(played.pass);
        setPass(played.pass);
        keepInView(lit);
      }
      needle.style.left = `${(bar.notes.filter((note) => note.at <= at - played.start + 0.01).at(-1) ?? bar.notes[0])?.left ?? bar.left}px`;
    });
    return () => cancelAnimationFrame(frame);
  }, [following, score, bars, from, denominator]);
  const light = (
    <>
      <div ref={box} hidden className="absolute rounded bg-primary/15" data-testid="sheet-now" />
      <div ref={line} hidden className="absolute w-0.5 rounded bg-primary/70" />
    </>
  );
  return { light, pass };
}
