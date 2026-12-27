import { readSyncLayers, slidesInOrder, stepSlide, type ScreenSwitchableLayer, type SyncPresenting, type SyncStageCommand } from "@oneverse/core";
import { useEffect, useRef, useState } from "react";
import { nextSlide, type OperatorItem } from "../components/operator-rundown";
import { useLive, useOperatorHost } from "../host";
import { useDeckAdvance } from "./deck-advance";

/** A slide of the set: its item, and its number from 0. */
export interface OperatorPlace {
  itemId: string;
  slide: number;
}

/** What the big button does: puts up what's next, sends the slide looked at first, or goes back to the set where it was left. */
export type OperatorForward = { kind: "next" | "send" | "back"; item: OperatorItem; slide: number };

export type OperatorMoves = ReturnType<typeof useOperatorMoves>;

/**
 * Every way the console moves the screens (issues #277, #1025), said once for
 * its bar, its keys, the phone and the tablet: on and back through the whole
 * set, a slide pressed, black, the words off, stopped. `checking`: a slide
 * pressed is looked at first, then sent; on a phone (`careful`), only one of
 * another item than the one on the screens.
 */
export function useOperatorMoves({ items, itemId, onLook, careful = false }: { items: OperatorItem[]; itemId: string | null; onLook: (itemId: string) => void; careful?: boolean }) {
  const { session, stage, canPresent, canOperate, ready } = useLive();
  const { present: presentScreens, sendStage, takeScreens } = useOperatorHost();
  const [checking, setChecking] = useState(false);
  const [picked, setPicked] = useState<OperatorPlace | null>(null);
  // What was last sent, until the server's answer comes back: a press again before it goes on from there, not from
  // a state the screens have already left (Black twice quickly: black, then back).
  const sent = useRef<{ presenting?: SyncPresenting | null; layers?: { hidden: ScreenSwitchableLayer[]; title: boolean } }>({});
  const waiting = useRef<SyncPresenting | null>(null);
  useEffect(() => {
    sent.current.presenting = undefined;
  }, [session?.presenting]);
  useEffect(() => {
    sent.current.layers = undefined;
  }, [stage?.layers]);

  const presenting = session?.presenting ?? null;
  const itemOf = (id: string | null | undefined) => items.find((one) => one.itemId === id);
  /** Where the screens are, this device's last press counted. */
  const now = () => (sent.current.presenting !== undefined ? sent.current.presenting : presenting);
  const show = (shown: SyncPresenting | null) => {
    if (!canPresent) return;
    // With what its slides say (issue #247).
    const next = shown && { ...shown, slideKey: itemOf(shown.itemId)?.key };
    sent.current.presenting = next;
    // Nobody runs the set yet: the first slide takes the screens, then goes up once they're this device's.
    if (session) return presentScreens(next);
    if (!next) return;
    waiting.current = next;
    takeScreens("shared");
  };
  useEffect(() => {
    const first = waiting.current;
    if (!session || !first) return;
    waiting.current = null;
    presentScreens(first);
  }, [session, presentScreens]);
  const put = (place: OperatorPlace) => {
    if (!canPresent) return;
    setPicked(null);
    show({ ...from(place), ...place, black: false });
    if (place.itemId !== itemId) onLook(place.itemId);
  };
  /** An unplanned item goes back to where the set was left (issue #1025): said with it, and kept from one to the next. */
  const from = (place: OperatorPlace): Pick<SyncPresenting, "from"> => {
    if (!itemOf(place.itemId)?.unplanned) return {};
    const at = now();
    if (!at) return {};
    return itemOf(at.itemId)?.unplanned ? (at.from ? { from: at.from } : {}) : { from: { itemId: at.itemId, slide: at.slide } };
  };
  /** Where the set was left for the unplanned item that's up, if it's still there. */
  const leftAt = (at: SyncPresenting | null): OperatorForward | null => {
    const item = at?.from && itemOf(at.itemId)?.unplanned ? itemOf(at.from.itemId) : undefined;
    return item?.slides.length ? { kind: "back", item, slide: Math.min(at!.from!.slide, item.slides.length - 1) } : null;
  };
  const after = (at: SyncPresenting | null): OperatorForward | null => {
    const here = at ? itemOf(at.itemId) : undefined;
    if (here?.unplanned && stepSlide(here.slides, at!.slide, 1) === null) return leftAt(at);
    const next = nextSlide(items, at, itemId);
    return next && { kind: "next", ...next };
  };
  const sending = picked ? itemOf(picked.itemId) : undefined;
  const forward: OperatorForward | null = picked && sending?.slides[picked.slide] ? { kind: "send", item: sending, slide: picked.slide } : after(presenting);

  const on = () => {
    const to = picked && sending ? { itemId: picked.itemId, slide: picked.slide } : null;
    const next = after(now());
    if (to) put(to);
    else if (next) put({ itemId: next.item.itemId, slide: next.slide });
  };
  const back = () => {
    if (picked) return setPicked(null);
    const at = now();
    const place = items.findIndex((one) => one.itemId === at?.itemId);
    if (!at || place < 0) return;
    const slide = stepSlide(items[place]!.slides, at.slide, -1);
    if (slide !== null) return put({ itemId: at.itemId, slide });
    const left = leftAt(at);
    if (left) return put({ itemId: left.item.itemId, slide: left.slide });
    const before = items.slice(0, place).reverse().find((one) => one.slides.length > 0 && !one.unplanned);
    if (before) put({ itemId: before.itemId, slide: Math.max(0, slidesInOrder(before.slides) - 1) });
  };
  const press = (place: OperatorPlace) => {
    if (!canPresent) return;
    if (checking || (careful && presenting && presenting.itemId !== place.itemId)) setPicked(place);
    else put(place);
  };

  // A deck's slide that moves on by itself (PowerPoint's "After"): to its next slide, never into the next item.
  const shownItem = itemOf(presenting?.itemId);
  // The server counts it (issue #895); an older one, or a room on its own, leaves it to the devices.
  useDeckAdvance(presenting && shownItem ? shownItem.slides[presenting.slide] : undefined, ready && canOperate && canPresent && session?.auto === undefined && !!presenting && !presenting.black, () => {
    const to = presenting && shownItem ? stepSlide(shownItem.slides, presenting.slide, 1) : null;
    if (presenting && to !== null) show({ ...presenting, slide: to, line: undefined });
  });

  // The words (issue #1025): off until the next slide, or switched off as a layer; back either way.
  const layers = readSyncLayers(stage?.layers);
  const cleared = !!layers.cleared?.layers.includes("content") && layers.cleared.itemId === (presenting?.itemId ?? null) && layers.cleared.slide === (presenting?.slide ?? 0);
  const wordsOff = cleared || layers.hidden.includes("content");

  return {
    items,
    presenting,
    canPresent,
    /** The item on the screens. */
    item: shownItem ?? null,
    forward,
    /** The way back to the set, while something unplanned is up. */
    left: leftAt(presenting),
    canGoBack: !!picked || (!!presenting && !!shownItem && (presenting.slide > 0 || items[0]?.itemId !== presenting.itemId)),
    on,
    back,
    put,
    press,
    /** A slide looked at before it's sent. */
    picked,
    drop: () => setPicked(null),
    checking,
    setChecking: (checked: boolean) => {
      setChecking(checked);
      if (!checked) setPicked(null);
    },
    now,
    black: () => {
      const at = now();
      if (at) show({ ...at, black: !at.black });
    },
    stop: () => {
      if (now()) show(null);
    },
    wordsOff,
    words: () => sendStage({ layers: wordsOff ? { show: { content: true } } : { clear: ["content"] } }),
    /** A layer switched on every screen (issue #280), or cleared until the next slide. */
    toggleLayer: (layer: ScreenSwitchableLayer) => {
      const state = sent.current.layers ?? layers;
      const shown = state.hidden.includes(layer);
      sent.current.layers = { ...state, hidden: shown ? state.hidden.filter((one) => one !== layer) : [...state.hidden, layer] };
      sendStage({ layers: { show: { [layer]: shown } } });
    },
    toggleTitle: () => {
      const state = sent.current.layers ?? layers;
      sent.current.layers = { ...state, title: !state.title };
      sendStage({ layers: { title: !state.title } });
    },
    resetLayers: () => {
      sent.current.layers = { hidden: [], title: false };
      sendStage({ layers: { reset: true } });
    },
    send: (command: SyncStageCommand) => sendStage(command),
  };
}
