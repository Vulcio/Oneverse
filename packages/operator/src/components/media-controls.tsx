import { deckVideoTime, MEDIA_SPEEDS, mediaPositionAt, playbackOn, type MediaPlayback, type ScreenSlide, type SyncPresenting } from "@oneverse/core";
import { Music, Pause, Play, RotateCcw, Square, Video, Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import { useLive } from "../host";
import { useServerNow } from "../lib/server-now";

/**
 * The video or the sound of the slide on the screens (issue #995), YouTube's
 * or a file: paused, played again, stopped at its start, started again, moved
 * in, slower or faster, without its sound, with YouTube's subtitles. It plays
 * on the screens only, which say where it is. Nothing when the slide has none.
 */
export function MediaControls({ slides, presenting, disabled = false, onPresent, className }: { slides: readonly ScreenSlide[]; presenting: SyncPresenting | null; disabled?: boolean; onPresent: (presenting: SyncPresenting) => void; className?: string }) {
  const { t } = useTranslation();
  const { played: said, canPresent, offset } = useLive();
  const now = useServerNow();
  /** Where the bar is being dragged to. */
  const [dragged, setDragged] = useState<number | null>(null);
  const slide = presenting ? slides[presenting.slide] : undefined;
  const plays = slide?.deck?.plays;
  const slideId = slide?.deck?.slideId;
  useEffect(() => setDragged(null), [slideId, plays?.id]);
  if (!presenting || !plays || !slideId) return null;

  const { start = 0, end, loop } = plays;
  const asked = playbackOn(presenting, slide);
  // What a screen said of it, once it has done what was asked last: until then, what was asked.
  const told = said && said.slide === slideId && said.element === plays.id ? said : null;
  const heard = told && told.follows === asked?.at ? told : null;
  const duration = told?.duration ?? null;
  const part = { start, end, loop, duration };
  const line = heard ?? asked;
  const playing = line?.playing ?? true;
  const position = line ? mediaPositionAt(line, part, now) : null;
  const stops = Math.min(end ?? Infinity, duration ?? Infinity);
  const over = !loop && !playing && position !== null && position >= stops - 0.3;
  const speed = asked?.speed ?? 1;
  const muted = asked?.muted ?? !!plays.muted;
  const captions = asked?.captions ?? "";
  // One language once: YouTube may have both people's subtitles and its own in it.
  const languages = [...new Map((told?.captions ?? []).map((one) => [one.language, one])).values()];
  const off = disabled || !canPresent;

  const from = slides.findIndex((one) => one.deck?.slideId === slideId);
  const to = from + slides.filter((one) => one.deck?.slideId === slideId).length - 1;
  const ask = (change: Partial<Pick<MediaPlayback, "playing" | "position" | "speed" | "muted" | "captions">>) => {
    // The time as it's pressed, not the one shown, a moment old.
    const at = Math.round(Date.now() + (offset ?? 0));
    onPresent({
      ...presenting,
      playback: {
        ...(asked?.muted !== undefined && { muted: asked.muted }),
        ...(captions && { captions }),
        speed,
        playing,
        position: Math.round((line ? mediaPositionAt(line, part, at) : start) * 100) / 100,
        ...change,
        slide: slideId,
        from,
        to,
        element: plays.id,
        at,
      },
    });
  };
  const shown = dragged ?? position;
  const drop = () => {
    if (dragged === null) return;
    setDragged(null);
    ask({ position: dragged, playing: over ? true : playing });
  };
  const Kind = plays.kind === "sound" ? Music : Video;
  const time = (seconds: number) => deckVideoTime(Math.floor(Math.max(0, seconds)));
  return (
    <section className={cn("flex flex-col gap-1.5 rounded-md border bg-card px-2.5 py-2", className)} aria-label={t(plays.kind === "sound" ? "screens.media.sound" : "screens.media.video")} data-testid="media-controls" data-playing={String(playing)} data-heard={heard ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Kind className="size-4 shrink-0 text-primary" aria-hidden />
        <Button type="button" size="icon" className="size-10" disabled={off} onClick={() => ask(over ? { playing: true, position: start } : { playing: !playing })} aria-label={t(playing ? "screens.media.pause" : "screens.media.play")} title={t(playing ? "screens.media.pause" : "screens.media.play")} data-testid="media-play">
          {playing ? <Pause /> : <Play />}
        </Button>
        <Button type="button" size="icon" variant="outline" className="size-10" disabled={off} onClick={() => ask({ playing: false, position: start })} aria-label={t("screens.media.stop")} title={t("screens.media.stop")} data-testid="media-stop">
          <Square />
        </Button>
        <Button type="button" size="icon" variant="outline" className="size-10" disabled={off} onClick={() => ask({ playing: true, position: start })} aria-label={t("screens.media.again")} title={t("screens.media.again")} data-testid="media-again">
          <RotateCcw />
        </Button>
        {Number.isFinite(stops) && shown !== null ? (
          <div className="flex min-w-48 flex-1 items-center gap-2 text-sm tabular-nums">
            <span data-testid="media-time">{time(shown - start)}</span>
            <input
              type="range"
              className="h-10 min-w-0 flex-1 accent-primary"
              min={start}
              max={stops}
              step={0.1}
              value={Math.min(stops, Math.max(start, shown))}
              disabled={off}
              aria-label={t("screens.media.position")}
              aria-valuetext={time(shown - start)}
              onChange={(event) => setDragged(Number(event.target.value))}
              onPointerUp={drop}
              onKeyUp={drop}
              onBlur={drop}
              data-testid="media-position"
            />
            <span className="text-muted-foreground" title={t("screens.media.left")} data-testid="media-left">
              −{time(Math.ceil((stops - shown) / speed))}
            </span>
          </div>
        ) : (
          <p className="min-w-48 flex-1 text-sm text-muted-foreground" data-testid="media-unknown">
            {t("screens.media.unknown")}
          </p>
        )}
        <NativeSelect value={String(speed)} disabled={off} onChange={(event) => ask({ speed: Number(event.target.value) })} aria-label={t("screens.media.speed")} title={t("screens.media.speed")} data-testid="media-speed">
          {MEDIA_SPEEDS.map((one) => (
            <option key={one} value={String(one)}>
              {one}×
            </option>
          ))}
        </NativeSelect>
        <Button type="button" size="icon" variant={muted ? "secondary" : "outline"} className="size-10" disabled={off} aria-pressed={muted} onClick={() => ask({ muted: !muted })} aria-label={t("screens.media.mute")} title={t("screens.media.mute")} data-testid="media-mute">
          {muted ? <VolumeX /> : <Volume2 />}
        </Button>
        {plays.kind === "youtube" ? (
          <NativeSelect value={captions} disabled={off || languages.length === 0} onChange={(event) => ask({ captions: event.target.value || undefined })} aria-label={t("screens.media.captions")} title={t("screens.media.captions")} data-testid="media-captions">
            <option value="">{t(told && languages.length === 0 ? "screens.media.noCaptions" : "screens.media.captionsOff")}</option>
            {languages.map(({ language, name }) => (
              <option key={language} value={language}>
                {t("screens.media.captionsIn", { language: name })}
              </option>
            ))}
          </NativeSelect>
        ) : null}
      </div>
      {heard?.silent && !muted ? (
        <p className="text-sm text-amber-700 dark:text-amber-400" data-testid="media-silent">
          {t("screens.media.silent")}
        </p>
      ) : null}
    </section>
  );
}
