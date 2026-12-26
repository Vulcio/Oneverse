import { formatDuration, multitracksOf, type CueSection } from "@oneverse/core";
import type { TFunction } from "i18next";
import { Layers, Metronome, Minus, Pause, Play, Plus, Repeat, SkipBack, SkipForward, Square, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { NEW_TARGET, RecordScreen } from "#/components/record-screen";
import { Button } from "@oneverse/ui/components/button";
import { FieldError } from "@oneverse/ui/components/field";
import { Spinner } from "@oneverse/ui/components/spinner";
import { useMultitrackName } from "#/lib/multitrack-name";
import { setRecordingClick } from "#/lib/recording-click";
import { pauseStems, playStems, seekStems, stopStems } from "#/lib/stem-engine";
import { RECORDING_CHOICE, songBeatTempo, type StemSong, type StemState } from "#/lib/stem-files";
import { unlockSyncAudio } from "#/lib/sync-client";
import { cn } from "@oneverse/ui/lib/utils";

/**
 * The stem player's controls (issues #64, #123, #129, #162): play, the
 * transport, the time, the transposition, what plays, the tools and the
 * recorder - each its own part, which StemDock lays out minimised or
 * expanded.
 */

/** The song's key moved by semitones (issue #129): − and +, and the key heard. */
export function TransposeControl({ steps, heardSteps, label, disabled, onChange }: { steps: number; heardSteps: number; label: string; disabled: boolean; onChange: (steps: number) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center" role="group" aria-label={t("stems.transpose")} data-testid="stem-transpose" data-steps={heardSteps}>
      <Button type="button" variant="ghost" size="icon" className="size-8" disabled={disabled || steps <= -6} onClick={() => onChange(steps - 1)} aria-label={t("stems.transposeDown")}>
        <Minus />
      </Button>
      <span className={cn("min-w-12 text-center text-xs tabular-nums", heardSteps !== 0 && "font-semibold text-primary")} title={t("stems.transposeTitle")} data-testid="stem-transpose-label">
        {label}
      </span>
      <Button type="button" variant="ghost" size="icon" className="size-8" disabled={disabled || steps >= 6} onClick={() => onChange(steps + 1)} aria-label={t("stems.transposeUp")}>
        <Plus />
      </Button>
    </div>
  );
}

/** The song's multitracks (issue #123), and its whole recording (#182), to switch to. */
export function MultitrackPicker({ song, offersRecording, onSwitch }: { song: StemSong; offersRecording: boolean; onSwitch: (multitrackId: string | null) => void }) {
  const { t } = useTranslation();
  const multitrackName = useMultitrackName();
  return (
    <select
      className="h-8 max-w-40 min-w-0 shrink rounded-md border bg-background px-2 text-sm"
      value={song.multitrackId ?? ""}
      onChange={(event) => onSwitch(event.target.value || null)}
      aria-label={t("stems.multitrack")}
      data-testid="stem-multitrack"
    >
      {offersRecording ? <option value={RECORDING_CHOICE}>{t("stems.recordingChoice")}</option> : null}
      {(song.multitracks ?? []).map((multitrack, index) => (
        <option key={multitrack.id ?? ""} value={multitrack.id ?? ""}>
          {multitrackName(multitrack, index)}
        </option>
      ))}
    </select>
  );
}

/** Playing the whole recording (issue #182): the multitrack, a press away - only loaded then. */
export function UpgradeButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs" onClick={onClick} data-testid="stem-switch-multitrack">
      <Layers className="size-3.5" />
      {t("stems.switchToMultitrack")}
    </Button>
  );
}

/** Play or pause; following Sync play's leader (issue #100), a tap to hear them when the browser waits for one. */
export function PlayButton({ engine, song, playing, loading, recordingNow }: { engine: StemState; song: StemSong; playing: boolean; loading: boolean; recordingNow: boolean }) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      size="icon"
      className={cn("size-10 shrink-0 rounded-full", engine.following && engine.audioBlocked && "animate-pulse ring-2 ring-amber-500")}
      onClick={() => (engine.following ? unlockSyncAudio() : void (playing ? pauseStems() : playStems(song)))}
      // While a take records, only Stop ends it (issue #501).
      disabled={loading || recordingNow || (!!engine.following && !engine.audioBlocked)}
      aria-label={engine.following ? (engine.audioBlocked ? t("sync.tapToHear") : t("sync.followingShort", { name: engine.following })) : playing ? t("stems.pause") : t("stems.play")}
      title={engine.following ? t("sync.followingShort", { name: engine.following }) : undefined}
      data-testid="stem-play"
    >
      {loading ? <Spinner /> : playing ? <Pause /> : <Play />}
    </Button>
  );
}

/** One of the dock's tools, on or off: the parts combined, the mixer, placing sections, recording. */
export function ToolToggle({ on, icon: Icon, label, title = label, disabled, onClick, testId }: { on: boolean; icon: LucideIcon; label: string; title?: string; disabled?: boolean; onClick: () => void; testId: string }) {
  return (
    <Button type="button" variant={on ? "secondary" : "ghost"} size="icon" className="shrink-0" aria-pressed={on} disabled={disabled} onClick={onClick} aria-label={label} title={title} data-testid={testId}>
      <Icon />
    </Button>
  );
}

/** The metronome with the recording (issue #100): its tempo, its first beat. */
export function ClickButton({ click, beat }: { click: boolean; beat: StemState["beat"] }) {
  const { t } = useTranslation();
  return (
    <ToolToggle on={click} icon={Metronome} label={t("stems.clickWith")} title={beat ? t("stems.clickWithAt", { tempo: beat.tempo }) : t("stems.clickWithNoTempo")} disabled={!beat && !click} onClick={() => setRecordingClick(!click)} testId="stem-click" />
  );
}

/** Back to the start (issue #162). */
export function StopButton({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  return (
    <Button type="button" variant="ghost" size="icon" className="shrink-0" disabled={disabled} onClick={stopStems} aria-label={t("stems.stop")} title={`${t("stems.stop")} (0)`} data-testid="stem-stop">
      <Square />
    </Button>
  );
}

/** With the sections placed (issue #162): from one to the next, and round one. */
export function SectionControls({ ready, looping, hasNext, onPrevious, onLoop, onNext }: { ready: boolean; looping: boolean; hasNext: boolean; onPrevious: () => void; onLoop: () => void; onNext: () => void }) {
  const { t } = useTranslation();
  return (
    <span className="flex shrink-0 items-center" data-testid="stem-sections">
      <Button type="button" variant="ghost" size="icon" disabled={!ready} onClick={onPrevious} aria-label={t("stems.previousSection")} title={`${t("stems.previousSection")} ([)`} data-testid="stem-previous-section">
        <SkipBack />
      </Button>
      <Button type="button" variant={looping ? "secondary" : "ghost"} size="icon" disabled={!ready} aria-pressed={looping} onClick={onLoop} aria-label={t("stems.loopSection")} title={`${t("stems.loopSection")} (L)`} data-testid="stem-loop">
        <Repeat />
      </Button>
      <Button type="button" variant="ghost" size="icon" disabled={!ready || !hasNext} onClick={onNext} aria-label={t("stems.nextSection")} title={`${t("stems.nextSection")} (])`} data-testid="stem-next-section">
        <SkipForward />
      </Button>
    </span>
  );
}

/** Where it is, of how long, and the section playing, from the cue points (issue #110). */
export function StemTime({ position, duration, section }: { position: number; duration: number; section: string | null }) {
  return (
    <span className="min-w-0 shrink truncate text-xs tabular-nums text-muted-foreground" data-testid="stem-time">
      {formatDuration(position)}
      <span className="hidden sm:inline"> / {formatDuration(duration)}</span>
      {section ? (
        <span className="font-medium text-foreground" data-testid="stem-time-section">
          {" · "}
          {section}
        </span>
      ) : null}
    </span>
  );
}

/** What the files are doing, when it's worth a word: downloading, the muted parts joining, a failure. Null otherwise. */
export function stemStatus(engine: StemState, active: boolean, loading: boolean, speedChosen: boolean, t: TFunction) {
  if (loading) {
    return (
      <p className="text-xs text-muted-foreground" role="status">
        {t("stems.loading", { percent: Math.round(engine.downloaded * 100) })}
      </p>
    );
  }
  if (!active) return null;
  if (engine.status === "ready" && !engine.complete) {
    // Every part that's heard is in (issue #366); the muted ones join as they arrive.
    return (
      <p className="text-xs text-muted-foreground" role="status" data-testid="stem-joining">
        {t("stems.joining", { percent: Math.round(engine.downloaded * 100) })}
      </p>
    );
  }
  if (engine.transposeFailed) return <FieldError size="sm">{speedChosen ? t("stems.speedFailed") : t("stems.transposeFailed")}</FieldError>;
  if (engine.status === "error") return <FieldError size="sm">{t("stems.loadFailed")}</FieldError>;
  return null;
}

/** Along the dock's top edge: how far the download is, then the playhead - click or drag it to go there (arrow keys too), in the sections' colours (issue #110). */
export function DockPlayhead({ engine, loading, position, duration, disabled, sectionsLine }: { engine: StemState; loading: boolean; position: number; duration: number; disabled: boolean; sectionsLine: string | null }) {
  const { t } = useTranslation();
  if (loading) {
    return (
      <div
        className="absolute inset-x-0 top-0 h-0.5 bg-muted"
        role="progressbar"
        aria-label={t("stems.loading", { percent: Math.round(engine.downloaded * 100) })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(engine.downloaded * 100)}
        data-testid="stem-download"
      >
        <div className="h-full bg-muted-foreground/60 transition-[width]" style={{ width: `${engine.downloaded * 100}%` }} />
      </div>
    );
  }
  return (
    <input
      type="range"
      min={0}
      max={duration || 0}
      step={0.1}
      value={Math.min(position, duration)}
      disabled={disabled}
      onChange={(event) => seekStems(Number(event.target.value))}
      aria-label={t("stems.position")}
      aria-valuetext={`${formatDuration(position)} / ${formatDuration(duration)}`}
      className="stem-playhead"
      style={{ "--progress": duration ? `${(position / duration) * 100}%` : "0%", ...(sectionsLine ? { "--sections": sectionsLine } : {}) } as CSSProperties}
      data-testid="stem-playhead"
    />
  );
}

/** On a phone, recording in the player (issue #365): its tracks or the take, one tab at a time. */
export function RecordTabs({ tab, count, recordingNow, onTab }: { tab: "mix" | "record"; count: number; recordingNow: boolean; onTab: (tab: "mix" | "record") => void }) {
  const { t } = useTranslation();
  return (
    <div className={cn("grid grid-cols-2 rounded-md bg-muted p-[3px] text-sm md:hidden", recordingNow && "hidden")} role="tablist" aria-label={t("stems.title")}>
      <button type="button" role="tab" aria-selected={tab === "mix"} className={cn("h-8 rounded-sm", tab === "mix" ? "bg-background font-medium shadow-sm" : "text-muted-foreground")} onClick={() => onTab("mix")} data-testid="stem-tab-mix">
        {t("stems.mixTab", { count })}
      </button>
      <button type="button" role="tab" aria-selected={tab === "record"} className={cn("flex h-8 items-center justify-center gap-1.5 rounded-sm", tab === "record" ? "bg-background font-medium shadow-sm" : "text-muted-foreground", recordingNow && "text-destructive")} onClick={() => onTab("record")} data-testid="stem-tab-record">
        {recordingNow ? <span className="size-2 animate-pulse rounded-full bg-destructive" aria-hidden /> : null}
        {t("stems.recordTab")}
      </button>
    </div>
  );
}

/**
 * The recorder for the dock's song (issues #127, #134, #365): in the player
 * (`inline`, into the multitrack playing, over its mix once it's loaded), or
 * a drawer of its own for a new multitrack.
 */
export function DockRecorder({
  song,
  record,
  cueSections,
  inline = null,
  onClose,
}: {
  song: StemSong;
  record: NonNullable<StemSong["record"]>;
  cueSections: CueSection[];
  inline?: { into: string | null; player: StemSong | null; onPhase: (phase: string) => void } | null;
  onClose: () => void;
}) {
  return (
    <RecordScreen
      songVersionId={song.songVersionId}
      songTitle={song.title}
      multitracks={multitracksOf(record.attachments)}
      target={inline ? (song.multitrackId ?? "") : NEW_TARGET}
      {...(inline && { into: inline.into, player: inline.player, inline: true, onPhase: inline.onPhase })}
      songTempo={songBeatTempo(song)}
      songTimeSignature={song.timeSignature ? `${song.timeSignature.numerator}/${song.timeSignature.denominator}` : ""}
      songBeats={song.metronomeBeats}
      songKey={record.songKey ?? ""}
      playedKey={record.playedKey}
      setlist={record.setlist}
      cueSections={cueSections}
      onClose={onClose}
      onSaved={record.onSaved}
    />
  );
}
