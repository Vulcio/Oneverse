import { metronomeForSong, type BeatLevel, type TempoUnit } from "@oneverse/core";
import { RotateCcw, Save } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRouter } from "@tanstack/react-router";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger, useStillPopover } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { TempoFields, TempoTapStart, TempoText } from "#/components/tempo-fields";
import { apiClient } from "#/lib/api-client";
import { startMetronome, stopMetronome, updateMetronome, useMetronome } from "#/lib/metronome-engine";
import { setSongBeat, useSongBeats } from "#/lib/song-beats";
import { useCanEditSong } from "#/lib/song-rights";
import { tempoText } from "#/lib/tempo-unit";

export interface TempoControlProps {
  songVersionId: string;
  /** What the metronome is started as: the song, or the set's item. */
  metronomeId: string;
  /** What plays: the song's, or the one chosen here. */
  tempo: number | null;
  /** The song's own, saved on it. */
  songTempo: number | null;
  /** Its version's in a set, when that has one of its own: what plays instead of the song's. */
  versionTempo?: number | null;
  tempoUnit: TempoUnit | null | undefined;
  timeSignature: { numerator: number; denominator: number } | null | undefined;
  metronomeBeats?: BeatLevel[] | null;
  /** Whose it is: "Yours, for practising", "This set's". */
  hint: string;
  /** Null when it can't be changed here: the tempo shows, as text. */
  onChange: ((tempo: number | null) => void) | null;
  /** Plays the song's tempo rather than its version's. */
  onUseSongTempo?: () => void;
  className?: string;
  testId?: string;
}

/**
 * A song's tempo where it's played (issue #382): its BPM, a tap away from
 * another - for oneself in Practice, for everyone in a set - and always back
 * to what it was without it (issue #978). `onChange(null)` is that way back.
 * The song itself only changes by "Save to the song".
 */
export function TempoControl({ onChange, className, testId = "tempo-control", ...song }: TempoControlProps) {
  const { t } = useTranslation();
  const metronome = useMetronome();
  const mine = metronome.playing && metronome.songId === song.metronomeId;
  const [open, setOpen] = useState(false);
  const still = useStillPopover(open);
  const without = song.versionTempo ?? song.songTempo;
  const [shown, setShown] = useState<number | null>(null);
  const current = shown ?? song.tempo;
  const changed = song.tempo !== null && song.tempo !== without;
  // Saved a moment after the last tap, or as the song is left: a few taps on + are one change.
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null);
  const forget = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
    setShown(null);
  }, []);
  const saveNow = useRef(() => {
    const waiting = pending.current;
    if (!waiting) return;
    clearTimeout(waiting.timer);
    pending.current = null;
    waiting.save();
  });
  useEffect(() => saveNow.current, []);
  // The one chosen shows until what's saved comes back.
  useEffect(() => {
    if (!pending.current) setShown(null);
  }, [song.tempo]);
  const change = (next: number) => {
    if (!onChange) return;
    forget();
    setShown(next);
    if (mine) updateMetronome({ tempo: next }, song.metronomeId);
    pending.current = { save: () => onChange(next === without ? null : next), timer: setTimeout(saveNow.current, 400) };
  };
  const label = current ? tempoText(current, song.tempoUnit, song.timeSignature) : t("tempo.none");

  if (!onChange) return current ? <span className={className} data-testid={testId}>{label}</span> : null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={still.trigger}
        render={
          <button
            type="button"
            className={cn("inline-flex items-center gap-1 rounded-sm underline decoration-dotted underline-offset-4 hover:text-foreground", changed && "text-primary", className)}
            aria-label={t("tempo.change", { tempo: label })}
            data-testid={testId}
            data-tempo={current ?? undefined}
            data-changed={changed || undefined}
          />
        }
      >
        {current ? <TempoText>{label}</TempoText> : label}
        {changed ? <span className="size-1.5 rounded-full bg-primary" aria-hidden /> : null}
      </PopoverTrigger>
      <PopoverContent anchor={still.anchor} align="start" sideOffset={8} className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3" data-testid={`${testId}-panel`}>
        <TempoPanel
          {...song}
          current={current}
          changed={changed || shown !== null}
          playing={mine}
          onPick={change}
          onReset={() => {
            forget();
            if (mine && without) updateMetronome({ tempo: without }, song.metronomeId);
            onChange(null);
          }}
          onLeave={forget}
          testId={testId}
        />
      </PopoverContent>
    </Popover>
  );
}

function TempoPanel({
  songVersionId,
  metronomeId,
  songTempo,
  versionTempo,
  tempoUnit,
  timeSignature,
  metronomeBeats,
  hint,
  onUseSongTempo,
  current,
  changed,
  playing,
  onPick,
  onReset,
  onLeave,
  testId,
}: Omit<TempoControlProps, "tempo" | "onChange" | "className" | "testId"> & {
  current: number | null;
  changed: boolean;
  playing: boolean;
  onPick: (tempo: number) => void;
  onReset: () => void;
  /** Drops a pick not saved yet. */
  onLeave: () => void;
  testId: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const metronome = useMetronome();
  const canSave = useCanEditSong(songVersionId);
  // Picked for a song without a tempo, and only kept here (issue #967).
  const beatHere = useSongBeats()(songVersionId);
  const here = songTempo ? null : beatHere;
  const [saving, setSaving] = useState<"" | "saving" | "failed">("");
  const without = versionTempo ?? songTempo;
  const tempo = current ?? here?.tempo ?? 100;

  /** On the song for everyone; what was chosen here goes, the song's being the same. */
  async function save(next: number, signature?: string) {
    setSaving("saving");
    try {
      await apiClient.updateSongVersion(songVersionId, { tempo: next, ...(signature && { timeSignature: signature }) });
      setSongBeat(songVersionId, null);
      if (!versionTempo) onReset();
      else onLeave();
      await router.invalidate();
      if (playing && !versionTempo) updateMetronome({ tempo: next }, metronomeId);
      setSaving("");
    } catch {
      setSaving("failed");
    }
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">{t("tempo.title")}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <TempoFields tempo={tempo} onChange={onPick} testId={testId} />
      <TempoTapStart
        playing={playing}
        onTempo={onPick}
        onStart={() => (playing ? stopMetronome() : startMetronome(metronomeForSong(metronome.settings, { tempo, tempoUnit, timeSignature, beats: metronomeBeats }), metronomeId))}
        testId={testId}
      />
      <div className="flex flex-col items-start gap-1 empty:hidden">
        {here && canSave && !versionTempo ? (
          <div className="mb-1 flex w-full flex-col items-start gap-2 rounded-md bg-muted p-2.5" data-testid={`${testId}-here`}>
            <p className="text-xs">{t("tempo.pickedHere", { tempo: here.tempo })}</p>
            <Button type="button" size="sm" disabled={saving === "saving"} onClick={() => void save(here.tempo, `${here.numerator}/${here.denominator}`)} data-testid={`${testId}-use-here`}>
              <Save />
              {t("tempo.useHere", { tempo: here.tempo })}
            </Button>
          </div>
        ) : null}
        {/* These rows keep their room, so nothing moves as the first change brings them (issue #979). */}
        <Button type="button" variant="ghost" size="sm" className={cn(!changed && "invisible")} onClick={onReset} data-testid={`${testId}-reset`}>
          <RotateCcw />
          {versionTempo ? t("tempo.resetVersion", { tempo: versionTempo }) : without ? t("tempo.reset", { tempo: without }) : t("tempo.remove")}
        </Button>
        {versionTempo && songTempo && onUseSongTempo ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(current === songTempo && "invisible")}
            onClick={() => {
              onLeave();
              if (playing) updateMetronome({ tempo: songTempo }, metronomeId);
              onUseSongTempo();
            }}
            data-testid={`${testId}-song`}
          >
            <RotateCcw />
            {t("tempo.reset", { tempo: songTempo })}
          </Button>
        ) : null}
        {canSave ? (
          <Button type="button" variant="ghost" size="sm" className={cn((!current || current === songTempo) && "invisible")} disabled={saving === "saving"} title={t("tempo.saveHint")} onClick={() => void save(tempo, here ? `${here.numerator}/${here.denominator}` : undefined)} data-testid={`${testId}-save`}>
            <Save />
            {t("tempo.save", { tempo })}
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
