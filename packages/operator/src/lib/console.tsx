import { type QuizRunView, type ScreenSummary, type SetlistOfflineCopy, type SetlistSongView, type SetScreenLooks, type SyncMember, type SyncStageCommand, type TeamMember, type TeamPosition } from "@oneverse/core";
import { usePointing } from "@oneverse/screen/lib/use-pointing";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useOperatorItems, type OperatorItem } from "../components/operator-rundown";
import { useLive, useOperatorHost } from "../host";
import { useOperatorDisplay } from "./display-options";
import { useOperatorMoves, type OperatorMoves } from "./moves";
import { setShowsQuizzes, useOperatorQuizRuns } from "./quiz-runs";
import { useUnplanned, type Unplanned } from "./unplanned";

/** A screen of the set: connected now (a member of its session), or set to show it and not connected. */
export interface SetScreen {
  id: string;
  name: string;
  connected: boolean;
  lastSeenAt: string | null;
  /** Borrowed for this set (issue #480): until when, and by whom. */
  borrowed: { until: string; by: string } | null;
}

/** What every part of the console reads (issue #1025): the set, where it is, its screens, and the ways to move them. */
export interface ConsoleState {
  copy: SetlistOfflineCopy;
  members: TeamMember[];
  positions: TeamPosition[];
  items: OperatorItem[];
  /** The item looked at. */
  itemId: string | null;
  onLook: (itemId: string) => void;
  moves: OperatorMoves;
  looks: SetScreenLooks | null;
  screens: SetScreen[];
  onScreensChanged: () => void;
  quizRuns: Record<string, QuizRunView>;
  send: (command: SyncStageCommand) => void;
  /** Pointing at the slide on the screens (issue #890); null where this device can't. */
  pointing: ReturnType<typeof usePointing> | null;
  /** The slide on the screens shown large, to point at it. */
  pointOpen: boolean;
  setPointOpen: (open: boolean) => void;
  unplanned: Unplanned;
  /** Advanced, on a device with room for it: a phone is always Simple. */
  advanced: boolean;
  /** Shows the HTML presentation on the screens as large as this device, as a tablet does by itself; left out on a phone. */
  onFull?: () => void;
}

const ConsoleContext = createContext<ConsoleState | null>(null);

export function useConsole(): ConsoleState {
  const state = useContext(ConsoleContext);
  if (!state) throw new Error("The operator's parts need an OperatorConsole");
  return state;
}

/** The view of an item, as the set's copy has it. */
export const viewOf = (copy: SetlistOfflineCopy, itemId: string | null | undefined): SetlistSongView | null => copy.songs.find((one) => one.item.id === itemId) ?? null;

export function ConsoleProvider({ copy, members, positions, itemId, onLook, phone, onFull, children }: { copy: SetlistOfflineCopy; members: TeamMember[]; positions: TeamPosition[]; itemId: string | null; onLook: (itemId: string) => void; phone: boolean; onFull?: () => void; children: ReactNode }) {
  const { canPresent } = useLive();
  const advanced = useOperatorDisplay().mode === "advanced" && !phone;
  const { sendStage, point } = useOperatorHost();
  const items = useOperatorItems(copy);
  const moves = useOperatorMoves({ items, itemId, onLook, careful: phone });
  const [changed, setChanged] = useState(0);
  const expected = useExpectedScreens(changed);
  const screens = useSetScreens(expected);
  const looks = useScreenLooks(copy);
  const quizRuns = useOperatorQuizRuns(setShowsQuizzes(copy));
  const pointing = usePointing(point);
  const [pointOpen, setPointOpen] = useState(false);
  const unplanned = useUnplanned({ copy, items, moves, itemId, onLook });
  const state: ConsoleState = {
    copy,
    members,
    positions,
    items,
    itemId,
    onLook,
    moves,
    looks,
    screens,
    onScreensChanged: () => setChanged((n) => n + 1),
    quizRuns,
    send: sendStage,
    pointing: canPresent && point ? pointing : null,
    pointOpen,
    setPointOpen,
    unplanned,
    advanced,
    onFull,
  };
  return <ConsoleContext.Provider value={state}>{children}</ConsoleContext.Provider>;
}

/** The set's screens connected now, as one word: it changes as they come and go. */
function useConnected(): string {
  const { members } = useLive();
  return members
    .filter((member) => member.screen)
    .map((member) => member.id)
    .sort()
    .join(",");
}

/**
 * The screens set to show this set (issue #358), connected or not, from the
 * API through the host: those not connected are named as missing. Read again
 * when the set's screens come and go. Null where the host can't tell.
 */
function useExpectedScreens(changed: number): ScreenSummary[] | null {
  const { listScreens } = useOperatorHost();
  const connected = useConnected();
  const [screens, setScreens] = useState<ScreenSummary[] | null>(null);
  useEffect(() => {
    if (!listScreens) return;
    let live = true;
    listScreens()
      .then((list) => live && setScreens(list.filter((one) => one.kind !== "PULSE")))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [listScreens, connected, changed]);
  return screens;
}

function useSetScreens(expected: ScreenSummary[] | null): SetScreen[] {
  const { members } = useLive();
  return useMemo(() => {
    const connected = members.filter((member): member is SyncMember & { screen: true } => !!member.screen);
    // As the API lists them, so they don't change places as they come and go.
    const place = (id: string) => (expected ?? []).findIndex((screen) => screen.id === id);
    connected.sort((a, b) => place(a.id) - place(b.id));
    return [
      ...connected.map((member) => ({ id: member.id, name: member.name, connected: true, lastSeenAt: null, borrowed: expected?.find((screen) => screen.id === member.id)?.borrowed ?? null })),
      ...(expected ?? []).filter((screen) => !connected.some((member) => member.id === screen.id)).map((screen) => ({ id: screen.id, name: screen.name, connected: false, lastSeenAt: screen.lastSeenAt, borrowed: screen.borrowed ?? null })),
    ];
  }, [members, expected]);
}

/**
 * How the set's screens look (issue #358), from the API through the host:
 * read again when the set's screens come and go, and when the set is - a
 * template changed for it (issue #1025) says it changed. Null where the host
 * can't tell (offline): each screen is drawn in the default look.
 */
function useScreenLooks(copy: SetlistOfflineCopy): SetScreenLooks | null {
  const { screenLooks } = useOperatorHost();
  const connected = useConnected();
  const [looks, setLooks] = useState<SetScreenLooks | null>(null);
  useEffect(() => {
    if (!screenLooks) return;
    let live = true;
    screenLooks()
      .then((found) => live && setLooks(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [screenLooks, connected, copy]);
  return looks;
}
