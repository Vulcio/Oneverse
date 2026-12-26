import {
  alignTake,
  encodeWav,
  hasSound,
  mergeTake,
  newMultitrackId,
  partKind,
  recordingPlan,
  sortedCues,
  takeRange,
  TIME_SIGNATURE_PATTERN,
  patternFor,
  type Attachment,
  type AttachmentAudience,
  type BeatLevel,
  type CueSection,
  type Multitrack,
  type RecordingDetails,
  type TakeExtent,
  type TeamSummary,
} from "@oneverse/core";
import { AudienceSelect } from "#/components/song-editor/attachment-parts";
import { setlistTitle } from "#/lib/setlists";
import { useBlocker, useRouteContext } from "@tanstack/react-router";
import { LevelLine } from "#/components/input-level";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Drawer, DrawerContent } from "@oneverse/ui/components/drawer";
import { cn } from "@oneverse/ui/lib/utils";
import { usePartLabel, type PartChoice } from "#/components/part-picker";
import {
  ClickToggle,
  FollowToggle,
  HeardParts,
  NEW_TARGET,
  NewMultitrackFields,
  ProcessingOptions,
  ReadyActions,
  ReadyBox,
  RecorderHeader,
  RecorderNotices,
  RecordingBar,
  SectionsKept,
  TakeList,
  TargetAndPart,
  WhatToRecord,
  type Phase,
  type RecordedTake,
  type TakeSpan,
  type Use,
} from "#/components/record-screen-parts";
import { useCueNames } from "#/components/stem-cues";
import { TakeStrip } from "#/components/take-strip";
import { Button } from "@oneverse/ui/components/button";
import { apiClient } from "#/lib/api-client";
import { getMetronomeState, ownMetronomeSettings, stopMetronome } from "#/lib/metronome-engine";
import { useMultitrackName } from "#/lib/multitrack-name";
import { openOwnEngine, openPlayerEngine, type RecordEngine } from "#/lib/record-engine";
import type { Beat } from "#/lib/recorder";
import { getStemState, pauseStems } from "#/lib/stem-engine";
import { setFollowMusic, useFollowMusic } from "#/lib/follow-music";
import { useRecordingClick } from "#/lib/recording-click";
import { refusedWhileRecording, setRecordingTake } from "#/lib/recording-lock";
import { pauseYouTube } from "#/lib/youtube-player";
import type { StemSong } from "#/lib/stem-files";
import { keepTake, TakeLog, type TakeTarget } from "#/lib/take-store";

/** A take can be this long at most: its WAV file stays under the upload limit for audio (50 MB). */
const MAX_BYTES = 50 * 1024 * 1024 - 1024;
/** A section's take goes on this long past its end, then stops: its last note rings out (and is faded into what follows). */
const TAIL = 0.4;

/** The target that starts a new multitrack; an existing one is its id ("" for the original stems). */
export { NEW_TARGET };


/**
 * The recording screen (issue #365): one screen to record a part, the same
 * from a song's page, from Practice and from the stem player. Into one of
 * the song's multitracks (hearing its other parts and the click) or a new
 * one (the metronome only); the whole song, a section from its cue points,
 * or from a bar on - with a count-in, the music before it heard, and the
 * part it replaces kept either side (punched in and out). Each take is kept
 * to listen to and compare; Record again in one tap; the one picked is
 * lined up (the device's delay, a nudge) and kept - on the device first,
 * until it's uploaded. Sections can be recorded one after the other into
 * one part (issue #141). From the player, it records over the player's own
 * mix and clock (issue #134); elsewhere on a context of its own.
 */
export function RecordScreen({
  songVersionId,
  songTitle,
  multitracks,
  target: initialTarget,
  into = null,
  songTempo,
  songTimeSignature,
  songBeats = null,
  songKey,
  playedKey,
  setlist,
  cueSections = [],
  player = null,
  inline = false,
  onPhase,
  onClose,
  onSaved,
}: {
  songVersionId: string;
  songTitle: string;
  /** The song's multitracks, to record into. */
  multitracks: Multitrack<Attachment>[];
  /** Where to start: a multitrack's id ("" for the original stems), or NEW_TARGET. */
  target: string;
  /** A part to record into (issue #142): chosen as the part, and as the take it replaces. */
  into?: string | null;
  songTempo: number | null;
  /** "4/4", or "". */
  songTimeSignature: string;
  /** The version's own metronome pattern (issue #384); null: the player's. */
  songBeats?: BeatLevel[] | null;
  songKey: string;
  /** The key it's practised in, when it isn't the song's (issue #965): a new recording's. */
  playedKey?: string;
  /** Recording from a set's song page: a new multitrack can be that set's. */
  setlist?: { id: string; name: string } | null;
  /** The song's sections, to name the cue points. */
  cueSections?: CueSection[];
  /** Opened from the stem player: records over its mix when it's this multitrack. */
  player?: StemSong | null;
  onClose: () => void;
  onSaved: () => void;
  /** In the player (issue #365): a part of it, not a drawer of its own - the player's tracks stay in reach. */
  inline?: boolean;
  /** Hears whether a take is being recorded: the player's Record tab says so. */
  onPhase?: (phase: "opening" | "ready" | "recording" | "saving" | "waiting") => void;
}) {
  const { t, i18n } = useTranslation();
  const { session } = useRouteContext({ from: "/_protected" });
  const nameOf = useMultitrackName();
  const partLabel = usePartLabel();
  const cueNames = useCueNames();
  const engine = useRef<RecordEngine | null>(null);
  const [opened, setOpened] = useState<RecordEngine | null>(null);
  const [phase, setPhase] = useState<Phase>("opening");
  useEffect(() => onPhase?.(phase), [phase]);
  // Leaving the page would end the take (issue #501): it waits for Stop, and says so; the browser asks before closing it.
  useBlocker({ shouldBlockFn: () => refusedWhileRecording(), enableBeforeUnload: () => phase === "recording", disabled: phase !== "recording" });
  const [error, setError] = useState<string | null>(null);
  const [micRefused, setMicRefused] = useState(false);
  const [target, setTarget] = useState(initialTarget);
  const multitrack = target === NEW_TARGET ? null : (multitracks.find((candidate) => (candidate.id ?? "") === target) ?? null);
  const first = multitrack?.files[0];
  const onPlayer = !!player && !!multitrack && (player.multitrackId ?? "") === (multitrack.id ?? "");

  // The part: the one recorded into, else a voice - the first of the lead and harmonies not there yet (issue #131).
  const intoFile = into ? multitrack?.files.find((file) => file.id === into) : undefined;
  const initialFiles = multitracks.find((candidate) => (candidate.id ?? "") === initialTarget)?.files ?? [];
  const firstFree = (["VOCALS", "HARMONY_SOPRANO", "HARMONY_ALTO", "HARMONY_TENOR", "HARMONY_BASS"] as const).find((voice) => !initialFiles.some((file) => file.stemPart === voice && !file.partName));
  const [choice, setChoice] = useState<PartChoice>(
    intoFile?.stemPart ? { stemPart: intoFile.stemPart, partName: intoFile.partName ?? null } : { stemPart: firstFree ?? "BACKING_VOCALS", partName: null },
  );
  const part = choice.stemPart ?? "OTHER";
  const isVoice = partKind(part) === "VOICE";
  // The same part, already in the multitrack, that this take could replace.
  const samePart = multitrack?.files.filter((file) => file.stemPart === part && (file.partName ?? null) === (choice.partName ?? null) && file.canChange && !file.locked) ?? [];
  const [use, setUse] = useState<Use>({ kind: "with" });
  useEffect(() => {
    const replaced = samePart.find((file) => file.id === into) ?? samePart[0];
    setUse(replaced ? { kind: "instead", id: replaced.id } : { kind: "with" });
  }, [target, part, choice.partName]);
  const replace = use.kind === "instead" ? use.id : null;

  // A new multitrack's name, tempo and time signature, and its set; an existing one's are its own.
  const [name, setName] = useState("");
  const [tempo, setTempo] = useState(String(songTempo ?? 100));
  const [newSignature, setNewSignature] = useState(songTimeSignature || "4/4");
  const [forSet, setForSet] = useState(!!setlist);
  // Who the take is for (issue #728): its recorder (the default), everyone in the set it's recorded for, or a team -
  // asked, unless they run it. The set: an existing multitrack's, or this set's for a new one marked so.
  const [audience, setAudience] = useState<AttachmentAudience>({ visibility: "PRIVATE" });
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  useEffect(() => {
    apiClient
      .listTeams()
      .then(setTeams)
      .catch(() => {});
  }, []);
  const freshMultitrack = useRef(newMultitrackId());
  const tempoValue = multitrack ? (first?.recordingTempo ?? songTempo ?? NaN) : Number(tempo);
  const signature = multitrack ? (first?.recordingTimeSignature ?? (songTimeSignature || "4/4")) : newSignature;
  const signatureMatch = TIME_SIGNATURE_PATTERN.exec(signature);
  const beatsPerBar = signatureMatch ? Number(signatureMatch[1]) : 4;
  const hasTempo = tempoValue >= 20 && tempoValue <= 400;
  const plan = hasTempo
    ? recordingPlan({
        tempo: tempoValue,
        beatsPerBar,
        firstBeat: multitrack ? (first?.recordingFirstBeat ?? 0) : null,
      })
    : null;
  // The click sounds the metronome's pattern for the bar (issue #384): the version's, else the player's.
  const levels = signatureMatch
    ? songBeats?.length === beatsPerBar && signature === (songTimeSignature || "4/4")
      ? songBeats
      : patternFor(ownMetronomeSettings(), { numerator: beatsPerBar, denominator: Number(signatureMatch[2]) })
    : undefined;
  const beat: Beat | null = plan ? { tempo: tempoValue, beatsPerBar, firstBeat: plan.firstBeat, levels } : null;
  const barLength = beat ? (60 / beat.tempo) * beat.beatsPerBar : 2;
  const valid = multitrack ? true : hasTempo && !!signatureMatch;
  const forSetName = setlist?.name || t("sets.untitled");
  const takeSet = multitrack
    ? first?.multitrackSetlist
      ? { name: setlistTitle(first.multitrackSetlist, t, i18n.language) }
      : null
    : setlist && forSet
      ? { name: forSetName }
      : null;
  const takeAudience: AttachmentAudience = audience.visibility === "SET" && !takeSet ? { visibility: "PRIVATE" } : audience;
  const askedTeam = takeAudience.visibility === "TEAM" ? teams.find((team) => team.id === takeAudience.teamId && team.currentUserRole !== "ADMIN") : undefined;

  // What's recorded: the whole song, a section, or from a bar.
  const cues = sortedCues(multitrack?.files.find((file) => file.cuePoints?.length)?.cuePoints, cueSections);
  const [what, setWhat] = useState<TakeExtent>("song");
  const [cueIndex, setCueIndex] = useState(0);
  const [fromBar, setFromBar] = useState("1");
  const bar = Math.max(1, Math.floor(Number(fromBar)) || 1);
  const cue = cues[cueIndex];
  // From the player: from the bar its playhead is in (issue #134), as the small panel did.
  useEffect(() => {
    if (!onPlayer || !beat) return;
    const at = getStemState().position;
    const from = Math.floor((at - beat.firstBeat) / barLength) + 1;
    if (from > 1) {
      setWhat("bar");
      setFromBar(String(from));
    }
  }, []);
  const cueSection = cue ? cueSections.find((section) => section.id === cue.sectionId) : undefined;
  const span = takeRange({
    intoMultitrack: !!multitrack,
    extent: what,
    cue,
    nextCueAt: cues[cueIndex + 1]?.at ?? null,
    beat,
    fromBar: bar,
    planLead: plan?.lead ?? 0,
    barLength,
  });
  const range: TakeSpan = {
    from: span.from,
    to: span.to,
    lead: span.lead,
    label: span.named === "section" ? (cueSection ? cueNames.long(cueSection) : null) : span.named === "bar" ? t("recorder.screen.fromBarLabel", { bar }) : null,
  };


  const [ownClick, setOwnClick] = useState(true);
  // Over the player, its own click with the recording (issue #501: one toggle, before and during the take).
  const playerClick = useRecordingClick();
  const follow = useFollowMusic();
  const [heard, setHeard] = useState<Set<string>>(new Set());
  const [level, setLevel] = useState(true);
  const [noise, setNoise] = useState(false);
  const [voiceCleanUp, setVoiceCleanUp] = useState(false);
  const [roundTrip, setRoundTrip] = useState<{
    seconds: number;
    measured: boolean;
  } | null>(null);
  const [bluetooth, setBluetooth] = useState(false);
  const [calibrating, setCalibrating] = useState<"loopback" | "claps" | null>(null);
  const [clapBeat, setClapBeat] = useState(-1);
  const [calibrationFailed, setCalibrationFailed] = useState<"loopback" | "claps" | null>(null);
  const [interrupted, setInterrupted] = useState<"device" | "suspended" | null>(null);
  // The sound now goes elsewhere (its name): said once, with its delay.
  const [routeChanged, setRouteChanged] = useState<string | null>(null);

  const click = opened?.kind === "player" ? playerClick : ownClick;
  /** The click heard or not, at once, even while a take records. */
  function toggleClick() {
    const next = !click;
    if (opened?.kind === "player") engine.current?.setClick(next);
    else {
      setOwnClick(next);
      engine.current?.setClick(next);
    }
  }

  // The take being recorded, and those recorded so far (newest last); the one picked to keep.
  const zeroAt = useRef(0);
  const recording = useRef<{
    from: number;
    to: number | null;
    label: string | null;
    log: TakeLog | null;
  } | null>(null);
  const [position, setPosition] = useState(0);
  const [takes, setTakes] = useState<RecordedTake[]>([]);
  const takesRef = useRef<RecordedTake[]>([]);
  takesRef.current = takes;
  const [picked, setPicked] = useState<number | null>(null);
  const counter = useRef(0);
  const [listening, setListening] = useState<number | "rest" | null>(null);
  // Sections kept so far, merged into one part (issue #141): what the next one goes into.
  const sections = useRef<Float32Array | null>(null);
  const [sectionCount, setSectionCount] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);
  // All the choices, or only the take (the song behind stays in view): folded once the part is known - into a
  // multitrack, it's picked for you - and while recording (issue #501); a new multitrack opens on its name and tempo.
  const [more, setMore] = useState(initialTarget === NEW_TARGET);
  const closed = useRef(false);

  /** Opens the microphone, and what plays with it: the player's clock, or one of its own with the multitrack's parts. */
  function open(next: string = target) {
    setError(null);
    setMicRefused(false);
    setPhase("opening");
    engine.current?.close();
    engine.current = null;
    setOpened(null);
    const nextMultitrack = next === NEW_TARGET ? null : (multitracks.find((candidate) => (candidate.id ?? "") === next) ?? null);
    const withPlayer = !!player && !!nextMultitrack && (player.multitrackId ?? "") === (nextMultitrack.id ?? "");
    (withPlayer && player ? openPlayerEngine(player) : openOwnEngine(songVersionId, nextMultitrack?.files ?? []))
      .then(async (ready) => {
        if (closed.current) return ready.close();
        engine.current = ready;
        setOpened(ready);
        ready.recorder.onInterrupted = (reason) => setInterrupted(reason);
        // Headphones plugged in, Bluetooth connected (issue #365): that route's own delay, or measure it.
        ready.recorder.onRouteChanged = (output) => {
          setRoundTrip(ready.recorder.roundTrip());
          setRouteChanged(output || t("recorder.screen.otherOutput"));
          void ready.recorder.bluetoothOutput().then((yes) => setBluetooth(yes || ready.recorder.context.outputLatency > 0.1));
        };
        ready.recorder.onBlock = (frame, data) => recording.current?.log?.add(frame, data);
        setHeard(new Set(ready.parts.map((file) => file.id)));
        setRoundTrip(ready.recorder.roundTrip());
        setBluetooth((await ready.recorder.bluetoothOutput()) || ready.recorder.context.outputLatency > 0.1);
        setPhase("ready");
      })
      .catch((err: unknown) => {
        if (closed.current) return;
        const refused = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError");
        setMicRefused(refused);
        setError(refused ? t("recorder.noMicrophone") : t("recorder.cantOpen"));
      });
  }

  useEffect(() => {
    closed.current = false;
    // Nothing else plays over the take; the player, when it's recorded over, is started by the take.
    if (!onPlayer) pauseStems();
    pauseYouTube();
    if (getMetronomeState().playing && !getMetronomeState().following) stopMetronome();
    open();
    return () => {
      closed.current = true;
      setRecordingTake(false);
      engine.current?.close();
      engine.current = null;
      // Closed without keeping them: the takes go (one kept was already handed over).
      for (const take of takesRef.current) void take.log?.drop();
      void recording.current?.log?.drop();
    };
  }, []);

  /** Another multitrack: its parts to hear, its clock. Takes so far were of the other one. */
  function changeTarget(next: string) {
    for (const take of takes) void take.log?.drop();
    setTakes([]);
    setPicked(null);
    sections.current = null;
    setSectionCount(0);
    setWhat("song");
    setTarget(next);
    open(next);
  }

  /** What the take is, to keep it on the device and upload it. */
  function takeTarget(): TakeTarget {
    return {
      audience: takeAudience,
      userId: session.userId,
      songVersionId,
      songTitle,
      name: `${songTitle || t("recorder.recording")} - ${partLabel(choice)}`,
      part,
      details: details(),
      instead: replace,
    };
  }

  /** What the take was recorded in: a new multitrack's, or the existing one's own, shared by its parts. */
  function details(): RecordingDetails {
    const result: RecordingDetails = multitrack
      ? {
          ...(multitrack.id ? { multitrackId: multitrack.id } : {}),
          ...(first?.multitrackName ? { multitrackName: first.multitrackName } : {}),
          ...(first?.recordingKey ? { recordingKey: first.recordingKey } : {}),
          ...(first?.recordingTempo != null ? { recordingTempo: first.recordingTempo } : {}),
          ...(first?.recordingTimeSignature ? { recordingTimeSignature: first.recordingTimeSignature } : {}),
          ...(first?.recordingFirstBeat != null ? { recordingFirstBeat: first.recordingFirstBeat } : {}),
          ...(first?.recordingFreeIntro ? { recordingFreeIntro: true } : {}),
          ...(multitrack.setlistId ? { multitrackSetlistId: multitrack.setlistId } : {}),
        }
      : {
          multitrackId: freshMultitrack.current,
          ...(name.trim() ? { multitrackName: name.trim() } : {}),
          ...(playedKey ? { recordingKey: playedKey } : {}),
          recordingTempo: tempoValue,
          recordingTimeSignature: signature,
          recordingFirstBeat: plan?.firstBeat ?? 0,
          ...(setlist && forSet ? { multitrackSetlistId: setlist.id } : {}),
        };
    // Sung while the player was transposed (issue #135): that far above the multitrack.
    if (onPlayer && player?.transpose) result.pitchOffset = player.transpose;
    result.process = ["encode", isVoice && voiceCleanUp ? "voice" : null, level ? "level" : null, noise ? "noise" : null].filter(Boolean).join(",");
    if (choice.partName) result.partName = choice.partName;
    if (use.kind === "aside") result.otherTake = true;
    return result;
  }

  async function start() {
    const current = engine.current;
    if (!current || !valid || phase !== "ready") return;
    current.stopPlaying();
    setListening(null);
    setError(null);
    setInterrupted(null);
    const { from, to, lead, label } = range;
    recording.current = { from, to, label, log: null };
    setPosition(from - lead);
    setMore(false);
    // Nothing else plays over it (issue #501).
    setRecordingTake(true);
    setPhase("recording");
    const at = await current.start({ from, lead, beat, click, heard, replace });
    zeroAt.current = at;
    // Written to the device as it comes in (issue #365); blocks before this are in the recorder's own memory.
    if (recording.current)
      recording.current.log = TakeLog.begin(takeTarget(), {
        sampleRate: current.recorder.context.sampleRate,
        zeroAt: at,
        delay: current.recorder.roundTrip().seconds,
        from,
      });
  }

  const stopping = useRef(false);
  async function stop() {
    const current = engine.current;
    const now = recording.current;
    if (!current || !now || stopping.current) return;
    stopping.current = true;
    setRecordingTake(false);
    try {
      const done = await current.stop(zeroAt.current);
      await now.log?.finish();
      recording.current = null;
      const silent = !hasSound(done.captured, done.sampleRate);
      const number = ++counter.current;
      setTakes((list) => [
        ...list,
        {
          number,
          take: done,
          from: now.from,
          to: now.to,
          range: now.label,
          log: now.log,
          silent,
          nudge: 0,
        },
      ]);
      // The newest is the one picked, unless it's silent.
      if (!silent) setPicked(number);
      setError(silent ? t("recorder.silent") : null);
      setPhase("ready");
    } finally {
      stopping.current = false;
    }
  }

  // The time while recording; the end of a section, and the size limit, stop it.
  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => {
      const current = engine.current;
      const now = recording.current;
      if (!current || !now) return;
      const at = current.position(zeroAt.current);
      setPosition(at);
      const ended = now.to !== null && at >= now.to + TAIL;
      const tooLong = (at - now.from) * current.recorder.context.sampleRate * 2 > MAX_BYTES;
      if (ended || tooLong || (current.kind === "player" && zeroAt.current > 0 && !current.playing())) void stop();
    }, 100);
    return () => clearInterval(timer);
  }, [phase]);

  // Stopped by the device: what was recorded is kept, and said why.
  useEffect(() => {
    if (interrupted && phase === "recording") void stop();
  }, [interrupted]);

  /** A take as it will be kept: lined up (nudged), cut at its section's end, into the sections kept so far or the part it replaces - kept either side. */
  function result(recorded: RecordedTake): Float32Array {
    const current = engine.current;
    const { take } = recorded;
    const delay = (current?.recorder.roundTrip().seconds ?? 0) + recorded.nudge / 1000;
    let aligned = alignTake(take.captured, {
      sampleRate: take.sampleRate,
      capturedAt: take.capturedAt,
      zeroAt: take.zeroAt,
      delay,
    });
    if (recorded.to !== null) aligned = aligned.subarray(0, Math.min(aligned.length, Math.round((recorded.to + TAIL / 2) * take.sampleRate)));
    const base = sections.current ?? (replace && current ? current.base(replace) : null);
    if (!base && recorded.from === 0) return aligned;
    return mergeTake(base, aligned, Math.round(recorded.from * take.sampleRate));
  }

  async function listen(recorded: RecordedTake | null) {
    const current = engine.current;
    if (!current) return;
    const key = recorded?.number ?? "rest";
    if (listening === key) {
      current.stopPlaying();
      return setListening(null);
    }
    const samples = recorded ? result(recorded) : sections.current;
    const from = Math.max(0, (recorded?.from ?? range.from) - (recorded && recorded.from > 0 ? barLength : 0));
    await current.play(samples, {
      from,
      beat,
      click,
      heard,
      replace: samples ? replace : null,
      name: t("recorder.newTake", { part: partLabel(choice) }),
      part,
    });
    setListening(key);
  }

  // Back to "Listen" once what plays has ended.
  useEffect(() => {
    if (listening === null) return;
    const timer = setInterval(() => {
      if (!engine.current?.playing()) setListening(null);
    }, 250);
    return () => clearInterval(timer);
  }, [listening]);

  function nudge(number: number, value: number) {
    engine.current?.stopPlaying();
    setListening(null);
    setTakes((list) => list.map((item) => (item.number === number ? { ...item, nudge: value } : item)));
  }

  async function remove(number: number) {
    const gone = takes.find((item) => item.number === number);
    if (listening === number) engine.current?.stopPlaying();
    void gone?.log?.drop();
    const rest = takes.filter((item) => item.number !== number);
    setTakes(rest);
    if (picked === number) setPicked(rest.filter((item) => !item.silent).at(-1)?.number ?? null);
  }

  const chosen = takes.find((item) => item.number === picked && !item.silent) ?? null;

  /** The take picked goes into the sections kept (issue #141); the next section's to record. */
  function keepSection() {
    if (!chosen) return;
    engine.current?.stopPlaying();
    setListening(null);
    sections.current = result(chosen);
    setSectionCount((count) => count + 1);
    for (const item of takes) void item.log?.drop();
    setTakes([]);
    setPicked(null);
    if (what === "section" && cueIndex + 1 < cues.length) setCueIndex(cueIndex + 1);
  }

  async function calibrate(method: "loopback" | "claps") {
    const current = engine.current;
    if (!current) return;
    current.stopPlaying();
    setCalibrating(method);
    setCalibrationFailed(null);
    const measured = method === "loopback" ? await current.recorder.calibrate() : await current.recorder.calibrateByClapping(setClapBeat);
    setCalibrating(null);
    setClapBeat(-1);
    if (measured === null) setCalibrationFailed(method);
    else setRouteChanged(null);
    setRoundTrip(current.recorder.roundTrip());
  }

  async function keep() {
    const current = engine.current;
    const samples = chosen ? result(chosen) : sections.current;
    if (!current || !samples) return;
    current.stopPlaying();
    setListening(null);
    setPhase("saving");
    setError(null);
    try {
      const sampleRate = chosen?.take.sampleRate ?? current.recorder.context.sampleRate;
      const wav = new Blob([encodeWav(samples, sampleRate) as Uint8Array<ArrayBuffer>], { type: "audio/wav" });
      // Kept on the device first, then uploaded (issue #365): without a connection, it waits and goes on its own.
      const handed = chosen?.log ?? null;
      for (const item of takes) if (item !== chosen) void item.log?.drop();
      setTakes([]);
      const kept = await keepTake({ log: handed, target: takeTarget(), wav, sampleRate }, apiClient);
      if (kept.waiting) return setPhase("waiting");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("ready");
    }
  }

  function close() {
    if (phase === "saving" || phase === "recording") return;
    if ((takes.some((item) => !item.silent) || sectionCount > 0) && !confirmClose) return setConfirmClose(true);
    onClose();
  }

  const busy = phase === "opening" || phase === "recording" || phase === "saving" || calibrating !== null;
  // Choices that shape the take: fixed once there are takes or sections, as they're compared (and merged) with one another.
  const settled = busy || takes.length > 0 || sectionCount > 0;
  const counting = phase === "recording" && position < range.from;
  const beatsLeft = counting && beat ? Math.max(1, Math.ceil((range.from - position) / (60 / beat.tempo) - 1e-6)) : null;

  // The strip: what's heard with the take, from where the playhead is - the take's place, the player's, or where the next take starts.
  const aheadParts = opened?.ahead(heard, replace) ?? [];
  const stripPosition = () => {
    const current = engine.current;
    if (!current) return null;
    if (phase === "recording") return current.position(zeroAt.current);
    if (current.kind === "player" && getStemState().playing) return getStemState().position;
    return multitrack ? Math.max(0, range.from - range.lead) : null;
  };
  const stripMarks = cues.flatMap((item) => {
    const section = cueSections.find((candidate) => candidate.id === item.sectionId);
    return section ? [{ at: item.at, label: cueNames.short(section) }] : [];
  });

  const intoName = multitrack ? nameOf(multitrack, multitracks.indexOf(multitrack)) : t("stems.newMultitrack");
  // Who the take is for (issue #728), on the line that stays when the choices are folded.
  const chosenTeam = takeAudience.visibility === "TEAM" ? teams.find((team) => team.id === takeAudience.teamId) : undefined;
  const forWhom =
    takeAudience.visibility === "SET" && takeSet
      ? t("recorder.forSetShort", { set: takeSet.name })
      : chosenTeam
        ? t(askedTeam ? "recorder.askedTeamShort" : "recorder.forTeamShort", { team: chosenTeam.name })
        : t("recorder.forMeShort");
  const summary = [partLabel(choice), intoName, multitrack ? (range.label ?? (what === "song" ? t("recorder.screen.wholeSong") : null)) : null, forWhom].filter(Boolean).join(" · ");
  const recordingNow = phase === "recording";
  const toggles = (
    <>
      {beat ? <ClickToggle click={click} recording={recordingNow} onClick={toggleClick} /> : null}
      <FollowToggle follow={follow} recording={recordingNow} onClick={() => setFollowMusic(!follow)} />
    </>
  );

  return (
    <Shell
      inline={inline}
      onDismiss={close}
      label={t("recorder.title")}
      data-testid="recorder"
      data-phase={phase}
      data-engine={opened?.kind}
      data-more={more ? "true" : "false"}
    >
      <RecorderHeader inline={inline} phase={phase} summary={summary} songTitle={songTitle} more={more} onMore={() => setMore(!more)} onClose={close} />
      <div className={cn("flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4", inline && "max-h-[45dvh] px-3", recordingNow && "max-sm:pt-2 max-sm:pb-1")}>
        {/* The take as it's recorded: the microphone left of the playhead, the parts to come right of it. */}
        <TakeStrip recorder={opened?.recorder ?? null} ahead={aheadParts} position={stripPosition} marks={stripMarks} recording={recordingNow && !counting} className={cn(recordingNow && "max-sm:h-9")} />
        {/* The level in a line once the choices (and their meter) are folded away; while recording, a dot in the bar below. */}
        {!more && phase === "ready" ? <LevelLine recorder={opened?.recorder ?? null} className="-mt-2" /> : null}
        {/* The click and following the music, in reach before the take (issue #501). */}
        {phase === "ready" || phase === "opening" ? <div className="flex flex-wrap items-center gap-2">{toggles}</div> : null}
        {more ? (
          <div className="flex flex-col gap-4">
            <TargetAndPart
              multitracks={multitracks}
              target={target}
              targetLocked={settled && phase !== "opening"}
              settled={settled}
              choice={choice}
              multitrack={multitrack}
              samePart={samePart}
              use={use}
              onTarget={changeTarget}
              onChoice={setChoice}
              onUse={setUse}
              newMultitrack={
                <NewMultitrackFields
                  name={name}
                  tempo={tempo}
                  signature={newSignature}
                  setlist={setlist}
                  forSet={forSet}
                  disabled={settled}
                  onName={setName}
                  onTempo={setTempo}
                  onSignature={setNewSignature}
                  onForSet={setForSet}
                />
              }
            />
            <div className="flex flex-col gap-1">
              <label className="flex flex-wrap items-center gap-2 text-sm">
                {t("recorder.forWho")}
                <span data-testid="recorder-audience">
                  <AudienceSelect value={takeAudience} teams={teams} canShowToSong={false} canShowToShared={false} disabled={busy} label={t("recorder.forWho")} set={takeSet} asksTeams onChange={setAudience} />
                </span>
              </label>
              {askedTeam ? <p className="text-xs text-muted-foreground">{t("recorder.askHint", { team: askedTeam.name })}</p> : null}
              {takeAudience.visibility === "SET" ? <p className="text-xs text-muted-foreground">{t("recorder.setHint")}</p> : null}
            </div>
            {multitrack ? (
              <p className="text-xs text-muted-foreground" data-testid="recorder-beat">
                {[first?.recordingKey ?? (playedKey || songKey || null), beat ? `${beat.tempo} BPM` : t("recorder.noTempo"), signature].filter(Boolean).join(" · ")}
                {onPlayer ? ` · ${t("recorder.screen.overPlayer")}` : ""}
              </p>
            ) : null}
            {multitrack ? (
              <WhatToRecord
                extent={what}
                cues={cues}
                cueSections={cueSections}
                cueIndex={cueIndex}
                fromBar={fromBar}
                bar={bar}
                range={range}
                sectionCount={sectionCount}
                locked={busy || takes.length > 0}
                hasBeat={!!beat}
                onExtent={setWhat}
                onCue={setCueIndex}
                onFromBar={setFromBar}
              />
            ) : null}
            <HeardParts opened={opened} heard={heard} disabled={busy} onHeard={setHeard} />
            <ReadyBox
              phase={phase}
              opened={opened}
              bluetooth={bluetooth}
              roundTrip={roundTrip}
              calibrating={calibrating}
              clapBeat={clapBeat}
              calibrationFailed={calibrationFailed}
              calibrationLocked={busy || takes.length > 0}
              onCalibrate={(method) => void calibrate(method)}
            />
          </div>
        ) : null}
        {takes.length > 0 ? (
          <TakeList
            takes={takes}
            picked={picked}
            listening={listening}
            lead={range.lead}
            busy={busy}
            more={more}
            onListen={(item) => void listen(item)}
            onPick={setPicked}
            onRemove={(number) => void remove(number)}
            onNudge={nudge}
          />
        ) : null}
        {sectionCount > 0 && takes.length === 0 ? <SectionsKept count={sectionCount} listening={listening === "rest"} busy={busy} onListen={() => void listen(null)} /> : null}
        {more ? (
          <ProcessingOptions
            level={level}
            noise={noise}
            voiceCleanUp={voiceCleanUp}
            isVoice={isVoice}
            disabled={phase === "saving"}
            onLevel={setLevel}
            onNoise={setNoise}
            onVoiceCleanUp={setVoiceCleanUp}
          />
        ) : null}
        <RecorderNotices
          phase={phase}
          routeChanged={routeChanged}
          roundTrip={roundTrip}
          interrupted={interrupted}
          error={error}
          micRefused={micRefused}
          confirmClose={confirmClose}
          onAllowMicrophone={() => open()}
          onDiscard={onClose}
          onKeepRecording={() => setConfirmClose(false)}
        />
      </div>
      <div className={cn("flex flex-row flex-wrap items-center justify-end gap-2 border-t bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]", inline && "rounded-b-lg bg-background px-3 pb-3", recordingNow && "flex-nowrap max-sm:pt-2")}>
        {phase === "waiting" ? (
          <Button type="button" onClick={onClose} data-testid="recorder-close">
            {t("recorder.close")}
          </Button>
        ) : recordingNow ? (
          <RecordingBar counting={counting} beatsLeft={beatsLeft} position={position} summary={summary} opened={opened} toggles={toggles} onStop={() => void stop()} />
        ) : (
          <ReadyActions
            phase={phase}
            error={error}
            chosen={chosen}
            canKeepSection={!!chosen && !!multitrack && (what === "section" || what === "bar" || sectionCount > 0)}
            sectionCount={sectionCount}
            takeCount={takes.length}
            canRecord={phase === "ready" && valid && calibrating === null}
            busy={busy}
            onKeepSection={keepSection}
            onKeep={() => void keep()}
            onRecord={() => void start()}
          />
        )}
      </div>
    </Shell>
  );
}


/** A drawer from the bottom, not modal; or, in the player, a part of it. */
function Shell({ inline, onDismiss, label, children, ...data }: { inline: boolean; onDismiss: () => void; label: string; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  if (inline)
    return (
      <section className="flex flex-col rounded-lg border bg-background pt-2" aria-label={label} {...data}>
        {children}
      </section>
    );
  return (
    <Drawer open modal={false} disablePointerDismissal swipeDirection="down" onOpenChange={(open) => !open && onDismiss()}>
      <DrawerContent className="max-h-[85dvh] sm:right-4 sm:left-4 sm:mx-auto sm:w-auto sm:max-w-3xl" aria-label={label} {...data}>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
