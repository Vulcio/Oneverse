import { clampTempo, MAX_TEMPO, metronomeForSong, MIN_TEMPO, tapTempo } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { useRouter } from "@tanstack/react-router";
import { Minus, Play, Plus, Square } from "lucide-react";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";
import { startMetronome, stopMetronome, updateMetronome, useMetronome } from "#/lib/metronome-engine";
import { setSongBeat, type SongBeat } from "#/lib/song-beats";
import { useCanEditSong } from "#/lib/song-rights";

/** The time signatures a tap away; the Editor has the others. */
const SIGNATURES = ["4/4", "3/4", "2/4", "6/8", "9/8", "12/8", "5/4", "7/8"] as const;
const signatureText = (beat: Pick<SongBeat, "numerator" | "denominator">) => `${beat.numerator}/${beat.denominator}`;

export interface SongBeatPickerProps {
  songVersionId: string;
  /** What the metronome is started as: the song, or the set's item. */
  metronomeId: string;
  /** The beat given to the song here so far. */
  beat: SongBeat | null;
  /** The song's own time signature, when it says one. */
  timeSignature?: { numerator: number; denominator: number } | null;
}

/**
 * A song without a tempo (issue #967): pressing its metronome opens this, to
 * pick a speed - typed, slid or tapped - and a time signature, and start.
 * Changed while it clicks, the click follows.
 */
export function SongBeatPopover({ trigger, children, open: shown, onOpenChange, ...picker }: SongBeatPickerProps & { trigger: ReactElement; children: ReactNode; /** Opened from elsewhere too. */ open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [own, setOwn] = useState(false);
  const open = shown ?? own;
  const setOpen = onOpenChange ?? setOwn;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger}>{children}</PopoverTrigger>
      <PopoverContent sideOffset={8} className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3" data-testid="song-beat">
        <SongBeatPanel {...picker} onStarted={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

function SongBeatPanel({ songVersionId, metronomeId, beat, timeSignature, onStarted }: SongBeatPickerProps & { onStarted: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const metronome = useMetronome();
  const mine = metronome.playing && metronome.songId === metronomeId;
  const canSave = useCanEditSong(songVersionId);
  const [saving, setSaving] = useState<"" | "saving" | "failed">("");
  const [typed, setTyped] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  const current: SongBeat = beat ?? { tempo: 100, numerator: timeSignature?.numerator ?? 4, denominator: timeSignature?.denominator ?? 4 };

  function change(part: Partial<SongBeat>) {
    const next = { ...current, ...part };
    next.tempo = clampTempo(next.tempo);
    setTyped(null);
    setSaving("");
    setSongBeat(songVersionId, next);
    if (mine) updateMetronome({ ...next, tempoUnit: metronomeForSong(metronome.settings, { tempo: next.tempo, timeSignature: next }).tempoUnit }, metronomeId);
  }
  function start() {
    if (mine) return stopMetronome();
    setSongBeat(songVersionId, current);
    startMetronome(metronomeForSong(metronome.settings, { tempo: current.tempo, timeSignature: current }), metronomeId);
    onStarted();
  }
  async function save() {
    setSaving("saving");
    try {
      await apiClient.updateSongVersion(songVersionId, { tempo: current.tempo, timeSignature: signatureText(current) });
      // The song's own from now on; forgotten here once the page has it.
      await router.invalidate();
      setSongBeat(songVersionId, null);
    } catch {
      setSaving("failed");
    }
  }

  const signatures: string[] = SIGNATURES.some((one) => one === signatureText(current)) ? [...SIGNATURES] : [signatureText(current), ...SIGNATURES];
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">{t("songBeat.title")}</p>
        <p className="text-xs text-muted-foreground">{t("songBeat.hint")}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" onClick={() => change({ tempo: current.tempo - 1 })} disabled={current.tempo <= MIN_TEMPO} aria-label={t("tempo.slower")}>
          <Minus />
        </Button>
        <label className="relative min-w-0 flex-1">
          <Input
            inputMode="numeric"
            value={typed ?? String(current.tempo)}
            onChange={(event) => setTyped(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={() => {
              const tempo = Number(typed);
              if (typed?.trim() && Number.isFinite(tempo) && tempo > 0) change({ tempo });
              else setTyped(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            autoComplete="off"
            aria-label={t("tempo.title")}
            className="h-11 pr-10 text-center text-xl font-semibold tabular-nums md:text-xl"
            data-testid="song-beat-tempo"
          />
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">BPM</span>
        </label>
        <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" onClick={() => change({ tempo: current.tempo + 1 })} disabled={current.tempo >= MAX_TEMPO} aria-label={t("tempo.faster")}>
          <Plus />
        </Button>
      </div>
      <input
        type="range"
        min={40}
        max={220}
        value={current.tempo}
        onChange={(event) => change({ tempo: Number(event.target.value) })}
        aria-label={t("tempo.title")}
        className="h-8 w-full accent-primary"
        data-testid="song-beat-slider"
      />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("metronome.timeSignature")}>
        {signatures.map((one) => {
          const on = one === signatureText(current);
          return (
            <button
              key={one}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const [numerator, denominator] = one.split("/").map(Number) as [number, number];
                change({ numerator, denominator });
              }}
              className={cn("h-10 min-w-12 rounded-md border px-2 text-sm font-medium tabular-nums", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
              data-testid={`song-beat-${one.replace("/", "-")}`}
            >
              {one}
            </button>
          );
        })}
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-11 flex-1"
          title={t("metronome.tapHint")}
          onClick={() => {
            taps.current = [...taps.current, performance.now()].slice(-12);
            const tempo = tapTempo(taps.current);
            if (tempo) change({ tempo });
          }}
          data-testid="song-beat-tap"
        >
          {t("metronome.tap")}
        </Button>
        <Button type="button" className="h-11 flex-1" onClick={start} data-testid="song-beat-start">
          {mine ? <Square /> : <Play />}
          {mine ? t("metronome.stop") : t("metronome.start")}
        </Button>
      </div>
      {/* Its room kept, so nothing above moves as the first change brings it. */}
      <div className={cn("flex min-h-9 items-center justify-between gap-2", !beat && "invisible")}>
        <p className="text-xs text-muted-foreground">{t("live.songTime.here")}</p>
        {canSave ? (
          <Button type="button" size="sm" variant="secondary" disabled={!beat || saving === "saving"} onClick={() => void save()} data-testid="song-beat-save">
            {t("live.songTime.save")}
          </Button>
        ) : null}
      </div>
      {saving === "failed" ? (
        <p className="text-xs text-destructive" role="alert">
          {t("live.songTime.failed")}
        </p>
      ) : null}
    </>
  );
}
