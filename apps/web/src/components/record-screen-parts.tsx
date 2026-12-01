import { formatDuration, RECORDING_TIME_SIGNATURES, type Attachment, type CueSection, type Multitrack, type TakeExtent } from "@oneverse/core";
import { Check, ChevronDown, Circle, CloudOff, Hand, Headphones, ListPlus, Metronome, Mic, Play, RotateCcw, ScrollText, Square, Trash2, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertTitle } from "@oneverse/ui/components/alert";
import { Button } from "@oneverse/ui/components/button";
import { DrawerTitle } from "@oneverse/ui/components/drawer";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { Tabs, TabsList, TabsTrigger } from "@oneverse/ui/components/tabs";
import { cn } from "@oneverse/ui/lib/utils";
import { InputLevel, LevelLine } from "#/components/input-level";
import { PartPicker, usePartLabel, type PartChoice } from "#/components/part-picker";
import { useCueNames } from "#/components/stem-cues";
import { useMultitrackName } from "#/lib/multitrack-name";
import type { RecordEngine } from "#/lib/record-engine";
import type { Take } from "#/lib/recorder";
import type { TakeLog } from "#/lib/take-store";

/**
 * The recording screen's parts (issue #365): its header, the choices
 * Change unfolds, the takes, the notices and the bar at the bottom.
 * RecordScreen holds what's recorded and lays these out.
 */

export type Phase = "opening" | "ready" | "recording" | "saving" | "waiting";

/** What the take does once kept (issue #127): plays instead of another take (kept as another take), plays with the rest, or is kept aside. */
export type Use = { kind: "instead"; id: string } | { kind: "with" } | { kind: "aside" };
const useValue = (use: Use) => (use.kind === "instead" ? `instead:${use.id}` : use.kind);
const useOf = (value: string): Use => (value.startsWith("instead:") ? { kind: "instead", id: value.slice(8) } : value === "aside" ? { kind: "aside" } : { kind: "with" });

/** A take recorded in this screen, kept to compare with the others until one is kept. */
export interface RecordedTake {
  number: number;
  take: Take;
  /** The time it covers in the multitrack: from, and up to (null: to where it stopped). */
  from: number;
  to: number | null;
  /** Its own name for the range ("Chorus", "From bar 5"); null for the whole song. */
  range: string | null;
  log: TakeLog | null;
  silent: boolean;
  nudge: number;
}

export interface TakeSpan {
  from: number;
  to: number | null;
  lead: number;
  label: string | null;
}

/** The part, where it goes and what's recorded, on one line; Change unfolds the choices (issue #501). While a take records, a phone gives this line to the chart. */
export function RecorderHeader({ inline, phase, summary, songTitle, more, onMore, onClose }: { inline: boolean; phase: Phase; summary: string; songTitle: string; more: boolean; onMore: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex items-center gap-2 px-4 pb-2", phase === "recording" && "max-sm:hidden")}>
      <Mic className={cn("size-4 shrink-0", phase === "recording" ? "text-destructive" : "text-primary")} aria-hidden />
      <Title inline={inline}>
        <span data-testid="recorder-summary">{summary}</span>
        <span className="font-normal text-muted-foreground max-sm:hidden"> · {songTitle}</span>
      </Title>
      <Button
        type="button"
        variant="ghost"
        size={more ? "icon" : "sm"}
        className={cn(more ? "size-8" : "h-8 px-2 font-semibold text-primary")}
        onClick={onMore}
        disabled={phase === "recording"}
        aria-expanded={more}
        aria-label={more ? t("recorder.screen.less") : t("recorder.screen.more")}
        data-testid="recorder-more"
      >
        {more ? <ChevronDown /> : t("recorder.screen.change")}
      </Button>
      <Button type="button" variant="ghost" size="icon" className="size-8" onClick={onClose} disabled={phase === "saving" || phase === "recording"} aria-label={t("recorder.close")} data-testid="recorder-dismiss">
        <X />
      </Button>
    </div>
  );
}

function Title({ inline, children }: { inline: boolean; children: ReactNode }) {
  return inline ? <p className="min-w-0 flex-1 truncate text-sm font-semibold">{children}</p> : <DrawerTitle className="min-w-0 flex-1 truncate">{children}</DrawerTitle>;
}

/** The click or following the music, on or off: a pill before the take, an icon in the bar while it records (issue #501). */
export function RecorderToggle({ on, icon: Icon, hint, label, recording, onClick, testId }: { on: boolean; icon: LucideIcon; hint: string; label: string; recording: boolean; onClick: () => void; testId: string }) {
  return (
    <Button
      type="button"
      variant={on ? "secondary" : "outline"}
      size="sm"
      className={cn("h-9 rounded-full", on && "bg-primary/15 text-primary hover:bg-primary/20", recording && "size-9 rounded-md p-0")}
      aria-pressed={on}
      onClick={onClick}
      title={hint}
      aria-label={recording ? hint : undefined}
      data-testid={testId}
    >
      <Icon />
      {recording ? null : label}
    </Button>
  );
}

export function ClickToggle({ click, recording, onClick }: { click: boolean; recording: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  return <RecorderToggle on={click} icon={Metronome} hint={t("recorder.screen.clickToggle")} label={click ? t("recorder.screen.clickOn") : t("recorder.screen.clickOff")} recording={recording} onClick={onClick} testId="recorder-click" />;
}

export function FollowToggle({ follow, recording, onClick }: { follow: boolean; recording: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  return <RecorderToggle on={follow} icon={ScrollText} hint={t("recorder.screen.followToggle")} label={t("recorder.screen.follow")} recording={recording} onClick={onClick} testId="recorder-follow" />;
}

/** Into what (a multitrack or a new one), and which part. */
export function TargetAndPart({
  multitracks,
  target,
  targetLocked,
  settled,
  choice,
  multitrack,
  samePart,
  use,
  onTarget,
  onChoice,
  onUse,
  newMultitrack,
}: {
  multitracks: Multitrack<Attachment>[];
  target: string;
  targetLocked: boolean;
  settled: boolean;
  choice: PartChoice;
  multitrack: Multitrack<Attachment> | null;
  samePart: Attachment[];
  use: Use;
  onTarget: (target: string) => void;
  onChoice: (choice: PartChoice) => void;
  onUse: (use: Use) => void;
  /** A new multitrack's own fields, in its place. */
  newMultitrack: ReactNode;
}) {
  const { t } = useTranslation();
  const nameOf = useMultitrackName();
  const fileName = (file: Attachment) => file.partName || file.filename.replace(/\.[a-z0-9]+$/i, "");
  return (
    <div className="grid gap-3 text-sm sm:grid-cols-[7rem_minmax(0,1fr)] sm:items-center">
      <Label htmlFor="recorder-target">{t("recorder.into")}</Label>
      <NativeSelect id="recorder-target" value={target} disabled={targetLocked} onChange={(event) => onTarget(event.target.value)} data-testid="recorder-target">
        {multitracks.map((candidate, index) => (
          <option key={candidate.id ?? ""} value={candidate.id ?? ""}>
            {nameOf(candidate, index)}
          </option>
        ))}
        <option value={NEW_TARGET}>{t("stems.newMultitrack")}</option>
      </NativeSelect>
      <span className="self-start sm:mt-2">{t("recorder.part")}</span>
      {/* A voice, an instrument or the cues, then which (issue #131). */}
      <PartPicker value={choice} disabled={settled} label={t("recorder.part")} onChange={(next) => onChoice({ stemPart: next.stemPart ?? "VOCALS", partName: next.partName })} />
      {multitrack ? (
        <>
          <Label htmlFor="recorder-use">{t("recorder.use")}</Label>
          <NativeSelect id="recorder-use" value={useValue(use)} disabled={settled} onChange={(event) => onUse(useOf(event.target.value))} data-testid="recorder-use">
            {samePart.map((file) => (
              <option key={file.id} value={`instead:${file.id}`}>
                {t("recorder.useInstead", { name: fileName(file) })}
              </option>
            ))}
            <option value="with">{t("recorder.useWith")}</option>
            <option value="aside">{t("recorder.useAside")}</option>
          </NativeSelect>
        </>
      ) : (
        newMultitrack
      )}
    </div>
  );
}

/** The target that starts a new multitrack; an existing one is its id ("" for the original stems). */
export const NEW_TARGET = "new";

/** A new multitrack's name, tempo and time signature, and whether it's the set's. */
export function NewMultitrackFields({
  name,
  tempo,
  signature,
  setlist,
  forSet,
  disabled,
  onName,
  onTempo,
  onSignature,
  onForSet,
}: {
  name: string;
  tempo: string;
  signature: string;
  setlist: { id: string; name: string } | null | undefined;
  forSet: boolean;
  disabled: boolean;
  onName: (name: string) => void;
  onTempo: (tempo: string) => void;
  onSignature: (signature: string) => void;
  onForSet: (forSet: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Label htmlFor="recorder-name">{t("recorder.name")}</Label>
      <Input id="recorder-name" value={name} maxLength={60} disabled={disabled} placeholder={t("recorder.namePlaceholder")} onChange={(event) => onName(event.target.value)} data-testid="recorder-name" />
      <Label htmlFor="recorder-tempo">{t("recorder.tempo")}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input id="recorder-tempo" type="number" inputMode="decimal" min={20} max={400} step="any" value={tempo} disabled={disabled} className="w-24" onChange={(event) => onTempo(event.target.value)} data-testid="recorder-tempo" />
        <NativeSelect value={signature} disabled={disabled} aria-label={t("recorder.timeSignature")} onChange={(event) => onSignature(event.target.value)} data-testid="recorder-signature">
          {RECORDING_TIME_SIGNATURES.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </NativeSelect>
      </div>
      {setlist ? (
        <label className="flex items-center gap-2 sm:col-start-2">
          <input type="checkbox" checked={forSet} disabled={disabled} onChange={(event) => onForSet(event.target.checked)} data-testid="recorder-for-set" />
          {t("recorder.forSet", { name: setlist.name })}
        </label>
      ) : null}
    </>
  );
}

/** What to record: the whole song, a section, from a bar - and the time that covers. */
export function WhatToRecord({
  extent,
  cues,
  cueSections,
  cueIndex,
  fromBar,
  bar,
  range,
  sectionCount,
  locked,
  hasBeat,
  onExtent,
  onCue,
  onFromBar,
}: {
  extent: TakeExtent;
  cues: { sectionId: string; at: number }[];
  cueSections: CueSection[];
  cueIndex: number;
  fromBar: string;
  bar: number;
  range: TakeSpan;
  sectionCount: number;
  /** Busy, or takes recorded: they're compared as they are. */
  locked: boolean;
  hasBeat: boolean;
  onExtent: (extent: TakeExtent) => void;
  onCue: (index: number) => void;
  onFromBar: (fromBar: string) => void;
}) {
  const { t } = useTranslation();
  const cueNames = useCueNames();
  return (
    <div className="flex flex-col gap-2" data-testid="recorder-what">
      <Tabs value={extent} onValueChange={(value) => onExtent(value as TakeExtent)}>
        <TabsList className="w-full" aria-label={t("recorder.screen.what")}>
          <TabsTrigger value="song" disabled={locked} data-testid="recorder-what-song">
            {t("recorder.screen.wholeSong")}
          </TabsTrigger>
          <TabsTrigger value="section" disabled={locked} data-testid="recorder-what-section">
            {t("recorder.screen.section")}
          </TabsTrigger>
          <TabsTrigger value="bar" disabled={locked || !hasBeat} data-testid="recorder-what-bar">
            {t("recorder.fromBar")}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {extent === "section" && cues.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" data-testid="recorder-sections">
          {cues.map((item, index) => {
            const section = cueSections.find((candidate) => candidate.id === item.sectionId);
            return (
              <Button
                key={`${item.sectionId}-${item.at}`}
                type="button"
                size="sm"
                variant={index === cueIndex ? "default" : "outline"}
                className="h-8 rounded-full"
                disabled={locked}
                aria-pressed={index === cueIndex}
                onClick={() => onCue(index)}
                data-testid="recorder-section"
              >
                {section ? cueNames.long(section) : t("recorder.screen.sectionN", { n: index + 1 })}
                <span className="text-xs opacity-70 tabular-nums">{formatDuration(item.at)}</span>
              </Button>
            );
          })}
        </div>
      ) : null}
      {extent === "section" && cues.length === 0 ? <p className="text-xs text-muted-foreground">{t("recorder.screen.noSections")}</p> : null}
      {extent === "bar" ? (
        <label className="flex items-center gap-2 text-sm">
          <span className="shrink-0">{t("recorder.fromBar")}</span>
          <Input type="number" min={1} step={1} value={fromBar} disabled={locked} className="w-20" onChange={(event) => onFromBar(event.target.value)} data-testid="recorder-from-bar" />
          <span className="text-xs text-muted-foreground">{bar > 1 ? t("recorder.fromBarAt", { time: formatDuration(range.from) }) : t("recorder.fromStart")}</span>
        </label>
      ) : null}
      <p className="text-xs text-muted-foreground" data-testid="recorder-range">
        {range.from > 0 || range.to !== null ? t(range.to !== null ? "recorder.screen.rangeTo" : "recorder.screen.rangeFrom", { from: formatDuration(range.from), to: formatDuration(range.to ?? 0) }) : t("recorder.screen.rangeSong")}
        {sectionCount > 0 ? ` · ${t("recorder.sectionsCount", { count: sectionCount })}` : ""}
      </p>
    </div>
  );
}

/** The multitrack's parts heard while recording, on an engine of the recorder's own. */
export function HeardParts({ opened, heard, disabled, onHeard }: { opened: RecordEngine | null; heard: Set<string>; disabled: boolean; onHeard: (heard: Set<string>) => void }) {
  const { t } = useTranslation();
  const partLabel = usePartLabel();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      {opened && opened.kind === "own" && opened.parts.length > 0 ? (
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <legend className="mb-1 text-xs text-muted-foreground">{t("recorder.hear")}</legend>
          {opened.parts.map((file) => (
            <label key={file.id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={heard.has(file.id)}
                disabled={disabled}
                onChange={(event) => {
                  const next = new Set(heard);
                  if (event.target.checked) next.add(file.id);
                  else next.delete(file.id);
                  onHeard(next);
                }}
              />
              {file.stemPart ? partLabel(file) : file.filename}
            </label>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
}

/** Ready to record: the microphone's level, the delay taken off (measured by a loopback or by clapping), the headphones. */
export function ReadyBox({
  phase,
  opened,
  bluetooth,
  roundTrip,
  calibrating,
  clapBeat,
  calibrationFailed,
  calibrationLocked,
  onCalibrate,
}: {
  phase: Phase;
  opened: RecordEngine | null;
  bluetooth: boolean;
  roundTrip: { seconds: number; measured: boolean } | null;
  calibrating: "loopback" | "claps" | null;
  clapBeat: number;
  calibrationFailed: "loopback" | "claps" | null;
  calibrationLocked: boolean;
  onCalibrate: (method: "loopback" | "claps") => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2 rounded-md border p-3" data-testid="recorder-ready">
      {phase === "ready" || phase === "recording" ? <InputLevel recorder={opened?.recorder ?? null} /> : null}
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Headphones className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t("recorder.headphones")}
      </p>
      {bluetooth ? (
        <p className="flex items-start gap-2 text-xs text-warning" data-testid="recorder-bluetooth">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("recorder.bluetooth")}
        </p>
      ) : null}
      {roundTrip ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="recorder-latency">
          <span className="w-full">{t(roundTrip.measured ? "recorder.delayMeasured" : "recorder.delayEstimated", { ms: Math.round(roundTrip.seconds * 1000) })}</span>
          <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" disabled={calibrationLocked} onClick={() => onCalibrate("claps")} data-testid="recorder-clap">
            <Hand />
            {t("recorder.clapAlong")}
          </Button>
          <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" disabled={calibrationLocked} onClick={() => onCalibrate("loopback")} data-testid="recorder-calibrate">
            {calibrating === "loopback" ? t("recorder.measuring") : t("recorder.measure")}
          </Button>
          {calibrating === "claps" ? (
            <span className="w-full font-medium text-foreground" role="status">
              {clapBeat < 2 ? t("recorder.clapGetReady") : t("recorder.clapNow", { count: clapBeat - 1 })}
            </span>
          ) : null}
          {calibrationFailed ? <span className="w-full text-destructive">{t(calibrationFailed === "claps" ? "recorder.clapFailed" : "recorder.measureFailed")}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** The takes so far: listen to each, pick the best, line it up (the nudge, with the choices unfolded). */
export function TakeList({
  takes,
  picked,
  listening,
  lead,
  busy,
  more,
  onListen,
  onPick,
  onRemove,
  onNudge,
}: {
  takes: RecordedTake[];
  picked: number | null;
  listening: number | "rest" | null;
  lead: number;
  busy: boolean;
  more: boolean;
  onListen: (take: RecordedTake) => void;
  onPick: (number: number) => void;
  onRemove: (number: number) => void;
  onNudge: (number: number, value: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2" data-testid="recorder-takes">
      <p className="text-sm font-medium">{t("recorder.screen.takes")}</p>
      <ul className="flex flex-col divide-y rounded-md border" role="radiogroup" aria-label={t("recorder.screen.takes")}>
        {takes.map((item) => {
          const seconds = Math.max(0, item.take.captured.length / item.take.sampleRate - lead - 0.2);
          const isPicked = item.number === picked && !item.silent;
          return (
            <li key={item.number} className={cn("flex flex-col gap-2 p-2", isPicked && "bg-muted/50")} data-testid="recorder-take" data-picked={isPicked ? "true" : "false"}>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onListen(item)} disabled={busy || item.silent} data-testid="recorder-preview">
                  {listening === item.number ? <Square /> : <Play />}
                  {listening === item.number ? t("recorder.stopPreview") : t("recorder.preview")}
                </Button>
                <span className="text-sm font-medium">{t("recorder.screen.takeN", { n: item.number })}</span>
                <span className="text-xs text-muted-foreground">{[item.range, formatDuration(seconds), item.silent ? t("recorder.screen.silentTake") : null].filter(Boolean).join(" · ")}</span>
                <span className="flex-1" />
                <Button type="button" size="sm" variant={isPicked ? "default" : "ghost"} role="radio" aria-checked={isPicked} disabled={busy || item.silent} onClick={() => onPick(item.number)} data-testid="recorder-pick">
                  <Check />
                  {isPicked ? t("recorder.screen.picked") : t("recorder.screen.pick")}
                </Button>
                <Button type="button" size="icon" variant="ghost" className="size-8" disabled={busy} onClick={() => onRemove(item.number)} aria-label={t("recorder.screen.deleteTake", { n: item.number })}>
                  <Trash2 />
                </Button>
              </div>
              {isPicked && more ? (
                <label className="flex items-center gap-2 text-xs">
                  <span className="shrink-0">{t("recorder.nudge")}</span>
                  <input
                    type="range"
                    min={-150}
                    max={150}
                    step={1}
                    value={item.nudge}
                    className="min-w-0 flex-1 accent-primary"
                    disabled={busy}
                    onChange={(event) => onNudge(item.number, Number(event.target.value))}
                    aria-label={t("recorder.nudge")}
                    data-testid="recorder-nudge"
                  />
                  <span className="w-16 shrink-0 text-right tabular-nums">{t("recorder.nudgeMs", { ms: item.nudge > 0 ? `+${item.nudge}` : item.nudge })}</span>
                </label>
              ) : null}
            </li>
          );
        })}
      </ul>
      {more ? <p className="text-xs text-muted-foreground">{t("recorder.screen.takesHint")}</p> : null}
    </div>
  );
}

/** Sections kept so far, merged into one part (issue #141): heard together. */
export function SectionsKept({ count, listening, busy, onListen }: { count: number; listening: boolean; busy: boolean; onListen: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="recorder-sections-kept">
      <Button type="button" variant="outline" size="sm" onClick={onListen} disabled={busy}>
        {listening ? <Square /> : <Play />}
        {listening ? t("recorder.stopPreview") : t("recorder.preview")}
      </Button>
      <span>{t("recorder.sectionsCount", { count })}</span>
      <span className="text-xs text-muted-foreground">{t("recorder.screen.sectionsKeptHint")}</span>
    </div>
  );
}

/** What's done to the take once kept: its level evened, noise taken out, a voice cleaned up. */
export function ProcessingOptions({
  level,
  noise,
  voiceCleanUp,
  isVoice,
  disabled,
  onLevel,
  onNoise,
  onVoiceCleanUp,
}: {
  level: boolean;
  noise: boolean;
  voiceCleanUp: boolean;
  isVoice: boolean;
  disabled: boolean;
  onLevel: (on: boolean) => void;
  onNoise: (on: boolean) => void;
  onVoiceCleanUp: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={level} disabled={disabled} onChange={(event) => onLevel(event.target.checked)} data-testid="recorder-level" />
        {t("recorder.level")}
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={noise} disabled={disabled} onChange={(event) => onNoise(event.target.checked)} data-testid="recorder-noise" />
        {t("recorder.noise")}
      </label>
      {isVoice ? (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={voiceCleanUp} disabled={disabled} onChange={(event) => onVoiceCleanUp(event.target.checked)} data-testid="recorder-voice" />
          {t("recorder.voiceCleanUp")}
        </label>
      ) : null}
    </div>
  );
}

/** What the screen has to say: the sound gone elsewhere, a take cut short by the device, kept on the device, an error, the microphone refused, closing with takes. */
export function RecorderNotices({
  phase,
  routeChanged,
  roundTrip,
  interrupted,
  error,
  micRefused,
  confirmClose,
  onAllowMicrophone,
  onDiscard,
  onKeepRecording,
}: {
  phase: Phase;
  routeChanged: string | null;
  roundTrip: { seconds: number; measured: boolean } | null;
  interrupted: "device" | "suspended" | null;
  error: string | null;
  micRefused: boolean;
  confirmClose: boolean;
  onAllowMicrophone: () => void;
  onDiscard: () => void;
  onKeepRecording: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {routeChanged && roundTrip ? (
        <p className="flex items-start gap-2 text-sm text-warning" role="status" data-testid="recorder-route-changed">
          <Headphones className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t(roundTrip.measured ? "recorder.screen.routeMeasured" : "recorder.screen.routeNotMeasured", { name: routeChanged, ms: Math.round(roundTrip.seconds * 1000) })}
        </p>
      ) : null}
      {interrupted && phase !== "recording" ? (
        <p className="flex items-start gap-2 text-sm text-warning" role="alert" data-testid="recorder-interrupted">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t(interrupted === "device" ? "recorder.interruptedDevice" : "recorder.interruptedSuspended")}
        </p>
      ) : null}
      {phase === "waiting" ? (
        <Alert variant="warning" data-testid="recorder-waiting">
          <CloudOff aria-hidden />
          <AlertTitle className="font-normal">{t("recorder.keptOnDevice")}</AlertTitle>
        </Alert>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
      {micRefused ? (
        <Button type="button" variant="outline" className="self-start" onClick={onAllowMicrophone} data-testid="recorder-allow">
          <Mic />
          {t("recorder.allowMicrophone")}
        </Button>
      ) : null}
      {confirmClose ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 p-3 text-sm" role="alert" data-testid="recorder-confirm-close">
          <span className="flex-1">{t("recorder.screen.closeDiscards")}</span>
          <Button type="button" size="sm" variant="destructive" onClick={onDiscard} data-testid="recorder-discard-close">
            {t("recorder.screen.discardAndClose")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onKeepRecording}>
            {t("recorder.screen.keepRecording")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** While a take records, the slim bar (issue #501): where the take is (or the count-in), the part, the level, the click, following, and Stop. */
export function RecordingBar({ counting, beatsLeft, position, summary, opened, toggles, onStop }: { counting: boolean; beatsLeft: number | null; position: number; summary: string; opened: RecordEngine | null; toggles: ReactNode; onStop: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold whitespace-nowrap text-destructive tabular-nums" role="status" data-testid="recorder-status">
        <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
        {counting ? (beatsLeft ? t("recorder.screen.countInBeats", { count: beatsLeft }) : t("recorder.countIn")) : t("recorder.recordingAt", { time: formatDuration(Math.max(0, position)) })}
      </span>
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground sm:hidden">{summary}</span>
      <span className="hidden flex-1 sm:block" />
      <LevelLine recorder={opened?.recorder ?? null} compact />
      {toggles}
      <Button type="button" variant="destructive" onClick={onStop} data-testid="recorder-stop">
        <Square />
        {t("recorder.stop")}
      </Button>
    </>
  );
}

/** Ready: keep the take into the sections kept and go on to the next (issue #141), keep it, or record (again). */
export function ReadyActions({
  phase,
  error,
  chosen,
  canKeepSection,
  sectionCount,
  takeCount,
  canRecord,
  busy,
  onKeepSection,
  onKeep,
  onRecord,
}: {
  phase: Phase;
  error: string | null;
  chosen: RecordedTake | null;
  canKeepSection: boolean;
  sectionCount: number;
  takeCount: number;
  canRecord: boolean;
  busy: boolean;
  onKeepSection: () => void;
  onKeep: () => void;
  onRecord: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {canKeepSection ? (
        <Button type="button" variant="outline" onClick={onKeepSection} disabled={busy} data-testid="recorder-add-section">
          <ListPlus />
          {t("recorder.screen.keepSectionNext")}
        </Button>
      ) : null}
      {chosen || sectionCount > 0 ? (
        <Button type="button" variant="outline" onClick={onKeep} disabled={busy} data-testid="recorder-keep">
          {phase === "saving" ? <Spinner /> : null}
          {phase === "saving" ? t("recorder.saving") : chosen ? t("recorder.screen.keepTake", { n: chosen.number }) : t("recorder.keep")}
        </Button>
      ) : null}
      <Button type="button" variant="destructive" size="lg" onClick={onRecord} disabled={!canRecord} data-testid={takeCount > 0 ? "recorder-again" : "recorder-start"}>
        {phase === "opening" && !error ? <Spinner /> : takeCount > 0 ? <RotateCcw /> : <Circle className="fill-current" />}
        {takeCount > 0 ? t("recorder.again") : t("recorder.record")}
      </Button>
    </>
  );
}
