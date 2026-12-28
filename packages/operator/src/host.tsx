import type { ApiClient, FeatureKey, HideQuizWordRequest, MoveQuizRunRequest, QuizClockRequest, QuizJoiningRequest, OperatorPresets, PhoneLink, OperatorPresetsRequest, ScreenPlayed, QuizRunView, ScreenSummary, ScreenTemplateChoices, SetlistDetail, SetScreenTemplateRequest, SetScreenLooks, SyncMember, SyncPointed, SyncPresenting, SyncSession, SyncStage, SyncStageCommand } from "@oneverse/core";
import { createContext, useContext, type ReactNode } from "react";

/**
 * The operator's console (issue #305) in an app: Songverse's
 * /sets/$id/operate, the screen app's /operate. The console only draws and
 * sends; the app gives it its live connection to the set - Songverse's sync
 * client (which also plays along), the screen app's presentation-only one
 * (lib/live-client.ts) - through this host.
 */
export interface OperatorLive {
  /** Connected and in the set. */
  ready: boolean;
  error: string | null;
  session: SyncSession | null;
  stage: SyncStage | null;
  members: SyncMember[];
  leading: boolean;
  /** May lead the set (can edit it): its tempo, and the whole lead. */
  canLead: boolean;
  /** May present now: control isn't locked to someone else. */
  canPresent: boolean;
  /** Runs screens: can edit the set, or has a role that runs screens. */
  canOperate: boolean;
  /** May route the screens now (issue #322): their layers and overlays, without presenting; left out by an older server. */
  canRoute?: boolean;
  /** This device runs the screens (session.screens). */
  screensMine: boolean;
  /** The server's clock less this device's (ms), once measured. */
  offset: number | null;
  /** A change this device made is on its way, not yet confirmed by the server (issue #247). */
  sending?: boolean;
  /** The set's Pulse's page with this person's pass (issue #247, core's PulseDoor): "Continue on Pulse" while the cloud's gone. */
  pulseLink?: string | null;
  /** Goes up each time one of the set's quizzes changes (issue #709): the console reads them again. Left out: never. */
  quizChanged?: number;
  /** Where a screen has its slide's video (issue #995), as it last said; null or left out: nothing said yet. */
  played?: ScreenPlayed | null;
}

export interface OperatorHost {
  /** The live state, fresh on each render (a hook of the app's). */
  useLive: () => OperatorLive;
  /** What the screens show, based on what they showed (the app's client adds the revision). */
  present: (presenting: SyncPresenting | null) => void;
  /** The set's own moves (issue #895) held where they are (true), or let go on; left out, the controls don't offer it. */
  hold?: (on: boolean) => void;
  /** Pointing at the slide on the screens (issue #890); left out, the console doesn't offer it. */
  point?: (pointed: SyncPointed) => void;
  /** Takes the screens - shared, or locked to this device - or (null) gives them back. */
  takeScreens: (control: "shared" | "exclusive" | null) => void;
  /** The stage's timer, message and layers. */
  sendStage: (command: SyncStageCommand) => void;
  /** Takes the whole lead (tempo too), where the app can play along; left out, the console doesn't offer it. */
  lead?: () => void;
  /** Tries the connection again at once, where the app can; it comes back by itself all the same. */
  reconnect?: () => void;
  /** The set's named timers and quick messages, read and changed through the API (issue #358); left out (offline), the built-in ones. */
  presets?: { load: () => Promise<OperatorPresets>; save: (data: OperatorPresetsRequest) => Promise<OperatorPresets> };
  /** The screens set to show this set, connected or not (issue #358): the console says which are missing. */
  listScreens?: () => Promise<ScreenSummary[]>;
  /** How those screens look (issue #358): the console draws each as it is; left out (offline), in the default look. */
  screenLooks?: () => Promise<SetScreenLooks>;
  /** The set's quizzes played from Live (issue #709): read, and moved or ended; left out (offline), the Quiz slides show none. */
  quizRuns?: OperatorHostQuizRuns;
  /** The set's public link (issue #818), turned on and off; left out, the console doesn't offer it. */
  phones?: PhoneSharing;
  /** Screens not on this set, borrowed for it for a while (issue #480); left out (offline), the console doesn't offer it. */
  borrowing?: ScreenBorrowing;
  /** Something to show that isn't in the set (issue #1025): found, added for now or for good; left out (offline, on Pulse), only what's in it. */
  finding?: OperatorFinding;
  /** A screen's template, changed for this set (issue #1025); left out, it's only named. */
  templates?: OperatorTemplates;
}

/** What the API takes as a new item of a set. */
export type NewSetItem = Parameters<ApiClient["addSetlistItem"]>[1];

/** Songs, passages and presentations found from the console (issue #1025). */
export interface OperatorFinding {
  /** What they're searched and read with. */
  api: ApiClient;
  /** The features turned on for this person: presentations aren't for everyone yet. */
  features?: readonly FeatureKey[];
  /** Adds it; the set with it. */
  add: (item: NewSetItem) => Promise<SetlistDetail>;
  /** One added only for now, in the set for good. */
  keep: (itemId: string) => Promise<unknown>;
}

/** The templates a screen offers, and one put on it (issue #1025). */
export interface OperatorTemplates {
  list: (screenId: string) => Promise<ScreenTemplateChoices>;
  set: (screenId: string, change: Omit<SetScreenTemplateRequest, "setlistId">) => Promise<unknown>;
}

/** A set's public link (issue #818). */
export interface PhoneSharing {
  load: () => Promise<{ link: PhoneLink | null }>;
  start: () => Promise<{ link: PhoneLink }>;
  /** Whether people read ahead of what's presented (issue #937). */
  setReadAhead: (readAhead: boolean) => Promise<{ link: PhoneLink }>;
  stop: () => Promise<void>;
}

/** Screens put on a set for a while (issues #480, #786), and given back. */
export interface ScreenBorrowing {
  list: () => Promise<ScreenSummary[]>;
  /** Refused with the code SCREEN_BUSY while someone else presents on it, unless `takeOver`. */
  borrow: (screenId: string, hours: number, takeOver: boolean) => Promise<unknown>;
  giveBack: (screenId: string) => Promise<unknown>;
}

const OperatorContext = createContext<OperatorHost | null>(null);

export function OperatorProvider({ host, children }: { host: OperatorHost; children: ReactNode }) {
  return <OperatorContext.Provider value={host}>{children}</OperatorContext.Provider>;
}

export function useOperatorHost(): OperatorHost {
  const host = useContext(OperatorContext);
  if (!host) throw new Error("The operator's console needs an OperatorProvider");
  return host;
}

/** The live state, from the app's connection. */
export function useLive(): OperatorLive {
  return useOperatorHost().useLive();
}

/** How the console runs the set's quizzes (issues #709, #713, #714). */
export interface OperatorHostQuizRuns {
  load: () => Promise<QuizRunView[]>;
  move: (runId: string, data: MoveQuizRunRequest) => Promise<QuizRunView>;
  /** A word given hidden from the screens and phones, or shown again (issue #713). */
  hide?: (runId: string, data: HideQuizWordRequest) => Promise<void>;
  /** The question asked paused, started again, given more time or closed (issue #714). */
  clock?: (runId: string, data: QuizClockRequest) => Promise<QuizRunView>;
  /** Joining closed to new people, or open again (issue #783). */
  joining?: (runId: string, data: QuizJoiningRequest) => Promise<QuizRunView>;
  /** Someone taken out of the run (issue #714). */
  removePlayer?: (runId: string, participantId: string) => Promise<void>;
}
