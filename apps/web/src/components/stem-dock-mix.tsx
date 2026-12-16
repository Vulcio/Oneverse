import type { StemPart } from "@oneverse/core";
import { ArrowUpDown, AudioLines, ChevronDown, ClefBass, Drum, Ellipsis, Guitar, Metronome, Mic, MicVocal, Piano, UserRoundPlus, type LucideIcon } from "lucide-react";
import { useId, useMemo, type CSSProperties, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { StemTrackActions } from "#/components/stem-track-actions";
import { StoredTakes } from "#/components/stored-takes";
import { Button } from "@oneverse/ui/components/button";
import { seekStems, setStemVolume, toggleStemMute, toggleStemSolo } from "#/lib/stem-engine";
import { isAudible, isTransposed, volumeGain, type StemSong, type StemState, type StemTrack } from "#/lib/stem-files";
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { cn } from "@oneverse/ui/lib/utils";

/**
 * The stem player's parts (issues #64, #137, #140, #142): their buttons,
 * waveforms, faders, mutes and solos, as rows or combined into one
 * waveform - the mix the dock shows, beside the recorder or alone.
 */

const PART_ICONS: Record<StemPart, LucideIcon> = {
  VOCALS: MicVocal,
  // Sung harmonies (issue #131): a microphone, with the voice's letter on it.
  HARMONY_SOPRANO: Mic,
  HARMONY_ALTO: Mic,
  HARMONY_TENOR: Mic,
  HARMONY_BASS: Mic,
  BACKING_VOCALS: UserRoundPlus,
  DRUMS: Drum,
  BASS: ClefBass,
  GUITAR: Guitar,
  KEYS: Piano,
  OTHER: Ellipsis,
  CLICK: Metronome,
};

/** A number of semitones, signed: +2, −1. */
export const signed = (value: number) => (value > 0 ? `+${value}` : `−${Math.abs(value)}`);

/** What the mix shows and does: the player's state, and the dock's choices for it. */
export interface StemMixProps {
  song: StemSong;
  tracks: StemTrack[];
  engine: StemState;
  /** The song's stems are the engine's. */
  active: boolean;
  /** A song without stems: its whole recording (issue #66). */
  whole: boolean;
  loading: boolean;
  position: number;
  duration: number;
  /** What the waveforms are drawn against (issue #388). */
  drawnDuration: number;
  /** Following Sync play's leader: seeking is theirs. */
  following: string | null;
  /** The parts combined into one waveform (issue #137), and that waveform. */
  combined: boolean;
  combinedPeaks: number[] | null;
  mixer: boolean;
  /** Takes may be recorded (the stored ones are shown). */
  recordable: boolean;
  /** What the stems were recorded in, when it isn't the song's. */
  recorded: string;
  nameOf: (track: StemTrack) => string;
  volumeOf: (track: StemTrack) => number;
  /** Transposed parts' toggles shown (issue #135), what's heard transposed, and a part's toggled. */
  moving: boolean;
  heard: Pick<StemState, "transposeParts">;
  onToggleTransposed: (track: StemTrack) => void;
  /** One of the viewer's own parts, with actions (issue #142); the one open, and opening one. */
  actionable: (track: StemTrack) => boolean;
  selected: string | null;
  onSelect: (trackId: string | null) => void;
  onRecordInto: (trackId: string) => void;
}

/** The parts, their waveforms and mix (and the takes waiting on this device). */
export function StemMix(props: StemMixProps) {
  const { t } = useTranslation();
  const { song, recordable, recorded, combined, whole } = props;
  return (
    <>
      {/* Takes of this song not on the server yet (issue #365): waiting to upload, or cut short. */}
      {recordable ? <StoredTakes songVersionId={song.songVersionId} onUploaded={() => song.record?.onSaved()} /> : null}
      {recorded ? (
        <p className="text-xs text-muted-foreground" data-testid="stem-recorded">
          {t("stems.recordedIn", { details: recorded })}
        </p>
      ) : null}
      {combined && !whole ? <CombinedParts {...props} /> : <PartRows {...props} />}
    </>
  );
}

/** A click on a waveform, `at` 0-1 through: there, unless it isn't ready or the leader's. */
function seekerOf({ active, engine, following, duration }: Pick<StemMixProps, "active" | "engine" | "following" | "duration">) {
  return active && engine.status === "ready" && !following ? (at: number) => seekStems(at * duration) : undefined;
}

/** The parts combined (issue #137): their buttons, and one waveform of what's heard - less of the screen taken; the mixer compact under them (issue #142). */
function CombinedParts({ tracks, engine, active, loading, position, duration, following, combinedPeaks, mixer, nameOf, volumeOf }: StemMixProps) {
  const partButton = (track: StemTrack) => <PartButton key={track.id} track={track} name={nameOf(track)} on={isAudible(engine, track.id)} muted={engine.muted.has(track.id)} soloed={engine.soloed.has(track.id)} soloing={engine.soloed.size > 0} chip />;
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3" data-testid="stem-combined">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-1.5 py-1">
        {tracks.map(partButton)}
      </div>
      <Waveform peaks={combinedPeaks} progress={duration ? position / duration : 0} loading={loading ? engine.downloaded : null} span={1} dim={false} onSeek={seekerOf({ active, engine, following, duration })} />
      {mixer ? (
        <ul className="grid grid-cols-1 gap-x-6 gap-y-1 sm:basis-full sm:grid-cols-2" data-testid="stem-combined-mixer">
          {tracks.map((track) => (
            <li key={track.id} className="flex items-center gap-2" data-testid="stem-combined-part">
              {partButton(track)}
              <span className="w-24 shrink-0 truncate text-xs">{nameOf(track)}</span>
              <div className="relative flex h-8 min-w-0 flex-1 items-center">
                <Fader name={nameOf(track)} volume={volumeOf(track)} disabled={!active || engine.status !== "ready"} onChange={(volume) => setStemVolume(track.id, volume)} compact />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A row per part: its button, name, waveform (with its fader in the mixer), transposed or not, M and S, and its actions. */
function PartRows(props: StemMixProps) {
  return (
    <ul className="-mx-1.5 flex max-h-[45vh] flex-col divide-y overflow-y-auto px-1.5">
      {props.tracks.map((track) => (
        <PartRow key={track.id} track={track} {...props} />
      ))}
    </ul>
  );
}

function PartRow({ track, ...props }: StemMixProps & { track: StemTrack }) {
  const { t } = useTranslation();
  const { song, tracks, engine, active, whole, duration, position, drawnDuration, following, mixer, nameOf, volumeOf, moving, heard, actionable, selected, onSelect } = props;
  const name = nameOf(track);
  const on = isAudible(engine, track.id);
  const open = selected === track.id;
  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5 sm:gap-3" data-testid="stem-track" data-part={track.part ?? "MIX"} data-audible={String(on)}>
      <PartButton track={track} name={name} on={on} muted={engine.muted.has(track.id)} soloed={engine.soloed.has(track.id)} soloing={engine.soloed.size > 0} />
      <span className={cn("w-20 shrink-0 min-w-0 sm:w-36", !on && "opacity-50")}>
        {/* A recording the viewer can change: its name opens what can be done with it (issue #142). */}
        {actionable(track) ? (
          <button
            type="button"
            className={cn("flex max-w-full items-center gap-0.5 rounded-sm text-left text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50", open && "text-primary underline")}
            aria-expanded={open}
            onClick={() => onSelect(open ? null : track.id)}
            data-testid="stem-track-name"
          >
            <span className="truncate">{name}</span>
            {/* Something to tap, on a phone too. */}
            <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
          </button>
        ) : (
          <span className="block truncate text-sm font-medium">{name}</span>
        )}
        {/* Who recorded it, and the key it was sung in (issues #131, #135) - never its file's name. */}
        {track.by || track.offset || track.forWhom ? (
          <span className="hidden truncate text-xs text-muted-foreground sm:block" data-testid="stem-track-details">
            {[track.by ? t("stems.recordedBy", { name: track.by }) : null, track.offset ? t("stems.sungAt", { shift: signed(track.offset) }) : null, forWhomText(track.forWhom, t)].filter(Boolean).join(" · ")}
          </span>
        ) : null}
      </span>
      {track.failed ? (
        <span className="min-w-0 flex-1 text-xs text-destructive">{t(track.empty ? "stems.emptyFile" : "stems.failed", { name })}</span>
      ) : (
        // In the mixer (issue #140), its volume: a fader over the waveform on a phone, beside it wider; the waveform as loud.
        <div className="relative flex min-w-0 flex-1 items-center gap-3">
          <Waveform
            peaks={track.peaks}
            progress={duration ? position / duration : 0}
            loading={active && !track.ready ? (track.downloaded ?? 0) : null}
            span={drawnDuration ? Math.min(1, track.length / drawnDuration) : 1}
            dim={!on}
            scale={Math.sqrt(volumeGain(volumeOf(track)))}
            onSeek={seekerOf({ active, engine, following, duration })}
          />
          {mixer && !whole ? <Fader name={name} volume={volumeOf(track)} disabled={!active || engine.status !== "ready"} onChange={(volume) => setStemVolume(track.id, volume)} /> : null}
        </div>
      )}
      {/* Moved when transposing, or not (issue #135): the drums and cues aren't, to start with. */}
      {moving && !whole ? (
        <Button
          type="button"
          size="icon"
          className="shrink-0"
          variant={isTransposed(heard, track) ? "secondary" : "ghost"}
          aria-pressed={isTransposed(heard, track)}
          disabled={!!following}
          aria-label={t("stems.transposePart", { part: name })}
          title={t("stems.transposePart", { part: name })}
          onClick={() => props.onToggleTransposed(track)}
          data-testid="stem-transpose-part"
        >
          <ArrowUpDown />
        </Button>
      ) : null}
      {/* A whole recording has nothing to mute or solo against. M on wider screens, beside S as on a desk (issue #142). */}
      {whole ? null : (
        <>
          <LetterButton letter="M" on={engine.muted.has(track.id)} tone="mute" className="hidden sm:flex" label={t("stems.mute", { part: name })} onClick={() => toggleStemMute(track.id)} testId="stem-mute" />
          <LetterButton letter="S" on={engine.soloed.has(track.id)} tone="solo" label={t("stems.solo", { part: name })} onClick={() => toggleStemSolo(track.id)} testId="stem-solo" />
        </>
      )}
      {open && actionable(track) ? (
        <div className="w-full">
          <StemTrackActions song={song} track={track} tracks={tracks} name={name} nameOf={nameOf} onRecordInto={() => props.onRecordInto(track.id)} onClose={() => onSelect(null)} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * A part's round button, its instrument's icon: tap to mute it, again to
 * bring it back. Filled while heard, hollow when muted, ringed when soloed.
 * While some parts are soloed, a tap moves this one in or out of the solo
 * instead (muting a part that isn't heard anyway would change nothing).
 */
export function PartButton({
  track,
  name,
  on,
  muted,
  soloed,
  soloing,
  chip = false,
}: {
  track: StemTrack;
  name: string;
  on: boolean;
  muted: boolean;
  soloed: boolean;
  /** Some part is soloed. */
  soloing: boolean;
  chip?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = track.part ? PART_ICONS[track.part] : AudioLines;
  // Who recorded it (issue #142), on a multitrack's layer; else which of two of a part.
  const recorder = track.recorder;
  const badge = recorder ? null : track.number || null;
  return (
    <button
      type="button"
      title={track.recorder ? `${name} · ${track.recorder.name}` : name}
      aria-label={soloed ? t("stems.unsolo", { part: name }) : soloing ? t("stems.solo", { part: name }) : t("stems.mute", { part: name })}
      aria-pressed={soloing ? soloed : muted}
      onClick={() => (soloing ? toggleStemSolo(track.id) : toggleStemMute(track.id))}
      data-testid={chip ? "stem-chip" : "stem-part"}
      data-part={track.part ?? "MIX"}
      data-audible={String(on)}
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        on ? "border-primary bg-primary text-primary-foreground" : "border-dashed border-muted-foreground/50 text-muted-foreground",
        soloed && "ring-2 ring-primary ring-offset-2 ring-offset-background",
        track.failed && "opacity-40",
      )}
    >
      <Icon className="size-4" aria-hidden />
      {badge ? (
        <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border bg-background text-[10px] font-semibold text-foreground" aria-hidden>
          {badge}
        </span>
      ) : null}
      {recorder ? (
        <span className="absolute -right-1.5 -bottom-1.5 flex size-5 items-center justify-center overflow-hidden rounded-full border-2 border-background bg-muted text-[9px] font-semibold text-foreground" aria-hidden data-testid="stem-recorder">
          {recorder.avatarUrl ? <img src={sizedAvatarUrl(recorder.avatarUrl, 20)} alt="" className="size-full object-cover" /> : initialsOf(recorder.name)}
        </span>
      ) : null}
    </button>
  );
}

/** Two letters of a name, for an avatar that has no picture. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

/** M or S on a part's row (issue #142), as on a mixing desk: solo green when on, mute amber. */
function LetterButton({ letter, on, tone, label, onClick, className, testId }: { letter: string; on: boolean; tone: "mute" | "solo"; label: string; onClick: () => void; className?: string; testId: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md border text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        on ? (tone === "solo" ? "border-primary bg-primary text-primary-foreground" : "border-amber-500 bg-amber-500 text-white") : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
        className,
      )}
    >
      {letter}
    </button>
  );
}

/** A part's volume in the mixer (issue #140): 0-100%, heard as it moves. */
function Fader({ name, volume, disabled, onChange, compact = false }: { name: string; volume: number; disabled: boolean; onChange: (volume: number) => void; /** On its own, not over a waveform: as wide as its place. */ compact?: boolean }) {
  const { t } = useTranslation();
  const percent = Math.round(volume * 100);
  return (
    <>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
        aria-label={t("stems.volume", { part: name })}
        aria-valuetext={`${percent}%`}
        className={cn("stem-fader", compact ? "h-8 min-w-0 flex-1" : "absolute inset-0 h-full w-full sm:static sm:h-8 sm:w-32 sm:shrink-0")}
        style={{ "--level": `${percent}%` } as CSSProperties}
        data-testid="stem-volume"
      />
      <span className="hidden w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">{percent}%</span>
    </>
  );
}

/**
 * A part's waveform, the part played in the accent colour; a click or a
 * drag seeks. Drawn as long as the part is, against the longest (`span`,
 * 0-1): a take shorter than the rest isn't stretched to look like it lasts.
 */
export function Waveform({
  peaks,
  progress,
  loading = null,
  span,
  dim,
  scale = 1,
  onSeek,
}: {
  peaks: number[] | null;
  progress: number;
  /** Still downloading (issue #388): how much has come, 0-1 - the server's waveform drawn faint, filled in as far as that. Null: it plays. */
  loading?: number | null;
  span: number;
  dim: boolean;
  /** Drawn this high (0-1): as loud as the mixer has it. */ scale?: number;
  onSeek?: (at: number) => void;
}) {
  const clip = useId();
  const path = useMemo(
    () =>
      peaks
        ?.map((peak, i) => {
          const height = Math.max(2, peak * 92 * scale);
          return `M${i} ${(100 - height) / 2}h0.7v${height}h-0.7z`;
        })
        .join("") ?? "",
    [peaks, scale],
  );
  const width = peaks?.length ?? 1;

  function seek(event: PointerEvent<HTMLDivElement>) {
    if (!onSeek || (event.type === "pointermove" && event.buttons !== 1)) return;
    const box = event.currentTarget.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
  }

  if (!peaks) return <div className="h-px min-w-0 flex-1 bg-border" aria-hidden />;
  return (
    <div
      className={cn("relative flex h-8 min-w-0 flex-1 items-center touch-none", onSeek && "cursor-pointer", dim && "opacity-40")}
      onPointerDown={seek}
      onPointerMove={seek}
      aria-hidden
    >
      {/* After its end: nothing, a line. */}
      <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
      <svg
        viewBox={`0 0 ${width} 100`}
        preserveAspectRatio="none"
        className="relative h-8 shrink-0"
        style={{ width: `${span * 100}%` }}
        data-testid="stem-waveform"
        data-span={span.toFixed(3)}
        data-loading={loading === null ? undefined : loading.toFixed(2)}
      >
        <defs>
          <clipPath id={clip}>
            {/* Played so far; while it downloads, how much has come. */}
            <rect x={0} y={0} width={Math.min(1, loading ?? (span ? progress / span : 0)) * width} height={100} className={cn(loading !== null && "transition-[width] duration-150")} />
          </clipPath>
        </defs>
        <path d={path} className={loading === null ? "fill-muted-foreground/35" : "fill-muted-foreground/15"} />
        <path d={path} className={loading === null ? "fill-primary" : "fill-muted-foreground/45"} clipPath={`url(#${clip})`} />
      </svg>
    </div>
  );
}


/** Who a track is for (issue #728): "Only me", "For Sunday", "For Morning Band", "Asked to Morning Band". */
function forWhomText(forWhom: StemTrack["forWhom"], t: TFunction): string | null {
  if (!forWhom) return null;
  if (forWhom.kind === "ME") return t("recorder.forMeShort");
  const name = forWhom.name ?? (forWhom.kind === "SET" ? t("sets.untitled") : "…");
  return forWhom.kind === "SET" ? t("recorder.forSetShort", { set: name }) : forWhom.kind === "TEAM" ? t("recorder.forTeamShort", { team: name }) : t("recorder.askedTeamShort", { team: name });
}
