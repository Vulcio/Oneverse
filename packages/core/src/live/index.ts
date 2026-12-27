import "../zod-config.js";
import { z } from "zod";
import { STEM_SPEED_MAX, STEM_SPEED_MIN } from "../stems/index.js";
import { PLAYBACK_SOURCES } from "../playback/index.js";
import { DECK_PRESSES_MAX, DeckPressSchema } from "../slides/animations.js";
import { HTML_DECK_LIMITS, HtmlActSchema } from "../slides/html.js";
import type { SyncPresenting, SyncSession } from "../sync/index.js";
import { MediaPlaybackSchema } from "../sync/playback.js";
import { cueTarget, type CueItem } from "./cue.js";

/**
 * The live session (issue #247, docs/live-session.md): how a set's session
 * changes, the same way wherever it runs - the API now, Oneverse Pulse when
 * the room runs on its own. Every change is an op from someone on a device,
 * checked and applied by applyLiveOp(); the server only reads the session,
 * applies the op under the set's lock and writes what comes back. The ops'
 * answers are shared test cases (conformance/live.json), for Pulse to pass too.
 */

/** Who holds a part of the session: a person, on a device (today a connection, `instance:id`). */
export interface LiveHolder {
  id: string;
  name: string;
  device: string;
}

/** A set's session as it's kept: SyncSession, with who leads it and runs its screens by device. */
export interface LiveSessionState extends Omit<SyncSession, "leader" | "screens"> {
  /** "cloud", or "pulse:<node id>" while a Pulse runs the session (see live/engine.ts). Left out: the cloud. */
  authority?: string;
  leader: LiveHolder;
  /** The media operator running the screens (issue #275); `leftAt`: when their device dropped, kept LIVE_SCREENS_GRACE_MS for it to come back. */
  screens?: (LiveHolder & { exclusive: boolean; leftAt?: number }) | null;
}

/** Who sends an op: a person on a device, and what they may do in the set (looked up fresh by the server). */
export interface LiveActor {
  userId: string;
  name: string;
  device: string;
  /** Can edit the set: leads it, runs its screens. */
  canLead: boolean;
  /** Runs screens by a role where the set's team or organisation has it (issue #270). */
  canOperate: boolean;
  /** Cues by a role where the set's team or organisation has it (issue #322): the next or previous song or section only. */
  canCue?: boolean;
  /** Routes the screens by a role where the set's team or organisation has it (issue #322): their layers and overlays only. */
  canRoute?: boolean;
}

/** What an op may need from the set beside the session, given by where it runs: a cue, the set's items as it cuts them (issue #322). */
export interface LiveOpContext {
  cueItems?: CueItem[];
}

/**
 * How long the screens stay with an operator whose device dropped (a Wi-Fi
 * blip at the desk, a reload, issue #312): their console takes them back on
 * reconnecting, and until then a lock stays theirs. After it, they're the
 * leader's again.
 */
export const LIVE_SCREENS_GRACE_MS = 60_000;

/** The most people the leader hands presenting to (issue #305). */
export const LIVE_PRESENTERS_MAX = 20;

const id = z.string().max(64);

/** A slide of a set item, or black (issue #186). */
export const SyncPresentingSchema = z.object({
  itemId: id,
  slide: z.int().min(0).max(9_999),
  line: z.int().min(0).max(99).optional(),
  black: z.boolean(),
  slideKey: z.string().max(32).optional(),
  acts: z.array(HtmlActSchema).max(HTML_DECK_LIMITS.acts).optional(),
  pressed: z.object({ slide: id, from: z.int().min(0).max(9_999), to: z.int().min(0).max(9_999), list: z.array(DeckPressSchema).max(DECK_PRESSES_MAX) }).optional(),
  playback: MediaPlaybackSchema.optional(),
  from: z.object({ itemId: id, slide: z.int().min(0).max(9_999) }).optional(),
});

/** The leader's metronome: its timeline, and its settings as the metronome reads them (the rest kept as sent). */
export const SyncMetronomeSchema = z.object({
  settings: z.looseObject({ tempo: z.number(), numerator: z.int(), denominator: z.int(), beats: z.array(z.unknown()).max(32) }),
  playing: z.boolean(),
  anchorAt: z.number(),
  anchorPosition: z.number(),
});

/** The leader's stems or recording (issue #100). */
export const SyncStemsSchema = z.object({
  songVersionId: id,
  multitrackId: z.string().max(40).nullish(),
  source: z.enum(["MASTER", "STEMS", "TAKES"]).optional(),
  transpose: z.int().min(-12).max(12).optional(),
  transposeParts: z
    .record(id, z.boolean())
    .refine((parts) => Object.keys(parts).length <= 64)
    .optional(),
  speed: z.number().min(STEM_SPEED_MIN).max(STEM_SPEED_MAX).optional(),
  title: z.string().max(300),
  playing: z.boolean(),
  position: z.number().min(0),
  anchorAt: z.number(),
});

/** The most songs of a set the leader chooses what plays for (issue #366). */
export const LIVE_PLAYBACK_MAX = 200;

/** What plays with each song of the set, as the leader chose it for everyone (issue #366): by item, null to leave it to each person. */
export const SyncPlaybackSchema = z.record(id, z.enum(PLAYBACK_SOURCES).nullable()).refine((items) => Object.keys(items).length <= LIVE_PLAYBACK_MAX);

/** The most songs of a set marked played in a session (issue #200). */
export const LIVE_PLAYED_MAX = 500;

/** The set's songs the leader played (issue #200), by item. */
export const SyncPlayedSchema = z.array(id).max(LIVE_PLAYED_MAX);

/** The revision of what's presented a command was decided from (issue #305). */
const basedOn = z.int().min(0).optional();

/** A change to a set's session; see applyLiveOp for what each does and who may. */
export const LiveOpSchema = z.discriminatedUnion("kind", [
  /** Starts a session, or takes over the lead of the one going on. */
  z.object({ kind: z.literal("lead") }),
  /** The leader's metronome, stems, open item and what's presented (sync play's `update`). */
  z.object({
    kind: z.literal("tempo"),
    metronome: SyncMetronomeSchema.nullable().optional(),
    stems: SyncStemsSchema.nullable().optional(),
    // Read as before: anything but a string is no item.
    itemId: z.unknown().optional(),
    presenting: SyncPresentingSchema.nullable().optional(),
    basedOn,
    /** What plays with these songs of the set, for everyone (issue #366): merged into the session's, null taking one back. */
    playback: SyncPlaybackSchema.optional(),
    /** The set's songs played, for everyone (issue #200): all of them, in place of the session's; [] from the top. */
    played: SyncPlayedSchema.optional(),
  }),
  /** The media operator takes the screens, shared or alone (issue #275), or gives them back (null). */
  z.object({ kind: z.literal("screens"), control: z.enum(["shared", "exclusive"]).nullable() }),
  /** What the screens show (issue #305), from anyone who may present. */
  z.object({ kind: z.literal("present"), presenting: SyncPresentingSchema.nullable(), basedOn }),
  /** The screens to the next or previous song or section (issue #322), from someone who may cue: where to is worked out from the set, not sent. */
  z.object({ kind: z.literal("cue"), direction: z.enum(["next", "previous"]), to: z.enum(["item", "section"]), basedOn }),
  /** The set's own moves (issue #895) held where they are, or let go on, by anyone who may present. */
  z.object({ kind: z.literal("hold"), on: z.boolean() }),
  /** The leader hands presenting to someone in the set, by the name they're there with, or takes it back. */
  z.object({ kind: z.literal("presenter"), userId: id, name: z.string().max(200).optional(), allow: z.boolean() }),
  /**
   * The leader hands the lead to someone in the set who can edit it (issue #732), by the name they're there with:
   * they take it with `lead`. null takes the offer back - the leader, or the person offered saying no.
   */
  z.object({ kind: z.literal("offer"), userId: id.nullable(), name: z.string().max(200).optional() }),
  /** The device leaves the set; `dropped`: its connection went, so the screens it runs wait for it. */
  z.object({ kind: z.literal("leave"), dropped: z.boolean() }),
  /** The device is back in the set (a reload, a Wi-Fi blip): what it held within its lease is its own again. */
  z.object({ kind: z.literal("back") }),
  /** Ends the session. */
  z.object({ kind: z.literal("end") }),
]);

export type LiveOp = z.input<typeof LiveOpSchema>;

/** What a device may send as a command: every op but those the server makes itself (leaving, coming back), and the presenter's name found by the server. */
export type LiveCommandOp = Exclude<LiveOp, { kind: "leave" } | { kind: "back" } | { kind: "presenter" } | { kind: "offer" }> | { kind: "presenter"; userId: string; allow: boolean } | { kind: "offer"; userId: string | null };

/** A command's id: chosen by the device, 8 to 64 letters, digits, `-` or `_`. */
export const LIVE_COMMAND_ID = /^[A-Za-z0-9_-]{8,64}$/;

export type LiveRefusal = "forbidden" | "stale" | "bad-request";

/** An op's outcome: the session after it (null: none, ended) and whether it changed; or why it was refused. */
export type LiveResult = { ok: true; changed: boolean; session: LiveSessionState | null } | { ok: false; code: LiveRefusal; message: string };

/** What a field that can't be read is refused with, by field. */
const INVALID: Record<string, string> = {
  metronome: "Invalid metronome",
  stems: "Invalid stems",
  presenting: "Invalid presenting",
  basedOn: "basedOn must be a revision",
  control: "Invalid control",
  userId: "Give a userId and allow",
  allow: "Give a userId and allow",
  played: "played must list the set's items",
  direction: "direction must be next or previous",
  to: "to must be item or section",
  on: "on must be true or false",
};

/** The session as it is at `now`: screens whose operator dropped more than LIVE_SCREENS_GRACE_MS ago are the leader's again. */
export function liveSessionAt(session: LiveSessionState | null, now: number): LiveSessionState | null {
  if (session?.screens?.leftAt === undefined || now - session.screens.leftAt < LIVE_SCREENS_GRACE_MS) return session;
  return { ...session, screens: null };
}

/** Whether someone may present now (issue #305): they lead, run screens, can edit the set or were handed it - and the screens aren't locked to someone else. */
export function mayPresent(session: LiveSessionState | null, actor: LiveActor): boolean {
  if (!session) return actor.canLead || actor.canOperate;
  // Locked to someone: to them, on whichever of their devices - one they came back on after a drop too.
  if (session.screens?.exclusive && session.screens.id !== actor.userId) return false;
  return actor.canLead || actor.canOperate || session.leader.device === actor.device || !!session.presenters?.some((one) => one.id === actor.userId);
}

/** Whether someone may cue now (issue #322): anyone who may present, or cues by a role - and the screens aren't locked to someone else. */
export function mayCue(session: LiveSessionState | null, actor: LiveActor): boolean {
  if (mayPresent(session, actor)) return true;
  if (!actor.canCue) return false;
  return !(session?.screens?.exclusive && session.screens.id !== actor.userId);
}

/**
 * Whether someone may route the screens now (issue #322): change what they
 * draw - layers hidden or cleared, the title card - for all of them or one.
 * Who can edit the set, runs screens or routes by a role; while the screens
 * are locked to someone, only they do (#275: the exclusive operator holds
 * Present and Route).
 */
export function mayRoute(session: LiveSessionState | null, actor: LiveActor): boolean {
  if (!actor.canLead && !actor.canOperate && !actor.canRoute) return false;
  return !(session?.screens?.exclusive && session.screens.id !== actor.userId);
}

/** Whether two "this item, slide N" say the same: the same slide, black or not, of the same words (issue #247). */
export function samePresenting(a: SyncPresenting | null, b: SyncPresenting | null): boolean {
  if (!a || !b) return a === b;
  // What the presenter did on an HTML presentation's page (issue #768), pressed on a slide (issue #832) or asked of its video (issue #995) counts too.
  return a.itemId === b.itemId && a.slide === b.slide && a.line === b.line && a.black === b.black && a.slideKey === b.slideKey && JSON.stringify(a.acts ?? []) === JSON.stringify(b.acts ?? []) && JSON.stringify(a.pressed ?? null) === JSON.stringify(b.pressed ?? null) && JSON.stringify(a.playback ?? null) === JSON.stringify(b.playback ?? null) && a.from?.itemId === b.from?.itemId && a.from?.slide === b.from?.slide;
}

/**
 * What's presented next, with what was pressed on the presentation's slide
 * (issue #832) and asked of its video (issue #995) as long as it's one of its
 * steps, whoever moved to it and whatever they knew: come back to later, it's
 * as if nothing had been. Where an unplanned item came over the set (issue
 * #1025) is kept the same way, for as long as that item shows.
 */
function withSlideState(before: SyncPresenting | null | undefined, next: SyncPresenting | null): SyncPresenting | null {
  if (!next) return null;
  const was = before?.itemId === next.itemId ? before : undefined;
  const { pressed: saidPressed, playback: saidPlayback, ...rest } = next;
  const [pressed, playback] = [saidPressed ?? was?.pressed, saidPlayback ?? was?.playback];
  const from = next.from ?? was?.from;
  const here = (kept: { from: number; to: number } | undefined) => !!kept && kept.from <= next.slide && next.slide <= kept.to;
  return { ...rest, ...(here(pressed) && { pressed }), ...(here(playback) && { playback }), ...(from && { from }) };
}

const refuse = (code: LiveRefusal, message: string): LiveResult => ({ ok: false, code, message });
const unchanged = (session: LiveSessionState | null): LiveResult => ({ ok: true, changed: false, session });
const changed = (session: LiveSessionState | null): LiveResult => ({ ok: true, changed: true, session });

/**
 * A set's session after `actor`'s op, at `now` (server time, ms): pure, the
 * same answer wherever it runs. Each change goes up a revision (`rev`), and
 * a change of what's presented its own (`presentingRev`), which a command's
 * `basedOn` is checked against: two people pressing Next together move the
 * screens once, the second is refused as stale. An op that changes nothing
 * (the same slide again, giving back screens one doesn't have) is no change.
 */
export function applyLiveOp(stored: LiveSessionState | null, actor: LiveActor, input: unknown, now: number, context: LiveOpContext = {}): LiveResult {
  const parsed = LiveOpSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return refuse("bad-request", (typeof field === "string" && INVALID[field]) || "Invalid command");
  }
  const op = parsed.data;
  const current = liveSessionAt(stored, now);
  const me: LiveHolder = { id: actor.userId, name: actor.name, device: actor.device };
  const lockedBy = current?.screens?.exclusive && current.screens.id !== actor.userId ? current.screens.name : null;
  const stale = (basedOn: number | undefined) => basedOn !== undefined && basedOn !== (current?.presentingRev ?? 0);
  switch (op.kind) {
    case "lead":
      if (!actor.canLead) return refuse("forbidden", "Only someone who can edit the set leads it");
      return changed({
        // The same session, its id and epoch kept.
        ...(current?.sessionId !== undefined && { sessionId: current.sessionId, epoch: current.epoch ?? 0 }),
        rev: (current?.rev ?? 0) + 1,
        leader: me,
        // Taking over carries on from where it was.
        metronome: current?.metronome ?? null,
        stems: current?.stems ?? null,
        itemId: current?.itemId ?? null,
        presenting: current?.presenting ?? null,
        presentingRev: current?.presentingRev ?? 0,
        // What was played stays the set's (issue #200).
        ...(current?.played && { played: current.played }),
        // What moves by itself goes on (issue #895).
        ...(current?.auto && { auto: current.auto }),
        // Who the last leader handed presenting to keeps it (issue #305), and an operator running the screens keeps them (issue #275).
        presenters: current?.presenters ?? [],
        screens: current?.screens ?? null,
      });
    case "tempo": {
      if (!current || !actor.canLead || current.leader.device !== actor.device) return refuse("forbidden", "Only the leader changes the session");
      const next: LiveSessionState = { ...current, rev: current.rev + 1 };
      if (op.metronome !== undefined) next.metronome = op.metronome as LiveSessionState["metronome"];
      if (op.stems !== undefined) next.stems = op.stems;
      if (op.itemId !== undefined) next.itemId = typeof op.itemId === "string" ? op.itemId.slice(0, 64) : null;
      if (op.playback !== undefined) {
        const playback = { ...current.playback };
        for (const [itemId, source] of Object.entries(op.playback)) {
          if (source) playback[itemId] = source;
          else delete playback[itemId];
        }
        if (Object.keys(playback).length > LIVE_PLAYBACK_MAX) return refuse("bad-request", "Too many songs");
        next.playback = playback;
      }
      // Each item once, in the order played.
      if (op.played !== undefined) next.played = [...new Set(op.played)];
      if (op.presenting !== undefined) {
        // Control locked to an operator (issues #275, #305): the leader's Live waits.
        if (lockedBy) return refuse("forbidden", `${lockedBy} runs the screens`);
        if (stale(op.basedOn)) return refuse("stale", "The screens moved on before this: here's what they show now");
        const presenting = withSlideState(current.presenting, op.presenting);
        if (!samePresenting(current.presenting ?? null, presenting)) {
          next.presenting = presenting;
          next.presentingRev = (current.presentingRev ?? 0) + 1;
        }
      }
      return changed(next);
    }
    case "screens":
      if (!actor.canLead && !actor.canOperate) return refuse("forbidden", "Only someone who can edit the set, or runs screens, runs its screens");
      // With no session yet, taking the screens starts one, led by them: someone has to.
      if (!current) {
        if (op.control === null) return unchanged(null);
        return changed({ rev: 1, leader: me, metronome: null, stems: null, itemId: null, presenting: null, presentingRev: 0, presenters: [], screens: { ...me, exclusive: op.control === "exclusive" } });
      }
      // The leader overrules whoever runs the screens (issue #561): takes them, or frees them, locked or not.
      if (current.leader.device === actor.device && current.screens && current.screens.id !== actor.userId) {
        return changed({ ...current, rev: current.rev + 1, screens: op.control === null ? null : { ...me, exclusive: op.control === "exclusive" } });
      }
      // Giving them back: only who has them, a person (back from a dropped connection, they take them again). Locking them: not while someone else has them locked.
      if (op.control === null && current.screens?.id !== actor.userId) return unchanged(current);
      if (lockedBy) return refuse("forbidden", `${lockedBy} runs the screens`);
      return changed({ ...current, rev: current.rev + 1, screens: op.control === null ? null : { ...me, exclusive: op.control === "exclusive" } });
    case "present": {
      if (!current) return refuse("forbidden", "Nobody's leading this set yet: take the screens first");
      if (!mayPresent(current, actor)) return refuse("forbidden", lockedBy ? `${lockedBy} runs the screens` : "Take the screens first");
      if (stale(op.basedOn)) return refuse("stale", "The screens moved on before this: here's what they show now");
      const presenting = withSlideState(current.presenting, op.presenting);
      if (samePresenting(current.presenting ?? null, presenting)) return unchanged(current);
      return changed({ ...current, rev: current.rev + 1, presenting, presentingRev: (current.presentingRev ?? 0) + 1 });
    }
    case "cue": {
      if (!current) return refuse("forbidden", "Nobody's leading this set yet");
      if (!mayCue(current, actor)) return refuse("forbidden", lockedBy ? `${lockedBy} runs the screens` : "Only someone who may present or cue moves the screens");
      if (stale(op.basedOn)) return refuse("stale", "The screens moved on before this: here's what they show now");
      if (!context.cueItems) return refuse("bad-request", "The set isn't known here");
      const presenting = withSlideState(current.presenting, cueTarget(context.cueItems, current.presenting ?? null, op.direction, op.to));
      // The end of the set, or the same slide: nowhere to go.
      if (!presenting || samePresenting(current.presenting ?? null, presenting)) return unchanged(current);
      return changed({ ...current, rev: current.rev + 1, presenting, presentingRev: (current.presentingRev ?? 0) + 1 });
    }
    case "hold": {
      if (!current) return refuse("forbidden", "Nobody's leading this set yet");
      if (!mayPresent(current, actor)) return refuse("forbidden", lockedBy ? `${lockedBy} runs the screens` : "Take the screens first");
      const { auto } = current;
      // Nothing moves by itself, or it's so already.
      if (!auto || !!auto.held === op.on) return unchanged(current);
      // The time goes on from where it stood once the server works it out again (autoTiming).
      const next = { ...auto, at: null, pausedAt: auto.pausedAt ?? now };
      if (op.on) next.held = true;
      else delete next.held;
      return changed({ ...current, rev: current.rev + 1, auto: next });
    }
    case "presenter": {
      // Whoever moves the screens lets others move them too (issue #561): a singer stepping through the lines.
      if (!current || !mayPresent(current, actor)) return refuse("forbidden", "Only someone who moves the screens lets others move them");
      const presenters = (current.presenters ?? []).filter((one) => one.id !== op.userId);
      if (op.allow) {
        // Named: someone in the set now, as the server found them there.
        if (op.name === undefined) return refuse("bad-request", "They're not in the set");
        if (presenters.length >= LIVE_PRESENTERS_MAX) return refuse("bad-request", `Hand presenting to ${LIVE_PRESENTERS_MAX} people at most`);
        presenters.push({ id: op.userId, name: op.name });
      }
      return changed({ ...current, rev: current.rev + 1, presenters });
    }
    case "offer": {
      if (!current) return refuse("forbidden", "Nobody's leading this set yet");
      if (op.userId === null) {
        // Taken back by the leader, or turned down by whoever it was offered to.
        if (current.leader.device !== actor.device && current.leadOffer?.id !== actor.userId) return refuse("forbidden", "Only the leader, or who it's offered to, takes an offer back");
        if (!current.leadOffer) return unchanged(current);
        const next: LiveSessionState = { ...current, rev: current.rev + 1 };
        delete next.leadOffer;
        return changed(next);
      }
      if (current.leader.device !== actor.device) return refuse("forbidden", "Only the leader hands the lead");
      // Named: someone in the set now who can edit it, as the server found them there.
      if (op.name === undefined) return refuse("bad-request", "They're not in the set, or can't lead it");
      if (op.userId === current.leader.id && current.leadOffer === undefined) return unchanged(current);
      return changed({ ...current, rev: current.rev + 1, leadOffer: { id: op.userId, name: op.name } });
    }
    case "leave":
      // The operator gone: the screens wait for them a while (LIVE_SCREENS_GRACE_MS), then are the leader's again (issue #275).
      if (!current?.screens || current.screens.device !== actor.device) return unchanged(current);
      return changed({ ...current, rev: current.rev + 1, screens: op.dropped ? { ...current.screens, leftAt: now } : null });
    case "back": {
      // Within the lease (LIVE_SCREENS_GRACE_MS) the same device takes the screens back by itself, locked or not.
      const screens = current?.screens;
      if (!current || !screens || screens.leftAt === undefined || screens.device !== actor.device) return unchanged(current);
      return changed({ ...current, rev: current.rev + 1, screens: { id: screens.id, name: screens.name, device: screens.device, exclusive: screens.exclusive } });
    }
    case "end":
      if (!actor.canLead) return refuse("forbidden", "Only someone who can edit the set ends it");
      return changed(null);
  }
}
export * from "./auto.js";
export * from "./commands.js";
export * from "./cue.js";
