import { DECK_PRESSES_MAX, HTML_DECK_FRAME_PATH, htmlActAgain, htmlActsSince, htmlDeckSource, type DeckElement, type DeckPress, type HtmlAct, type HtmlDeckCommand, type HtmlDeckMessage, type HtmlPart, type SyncPresenting } from "@oneverse/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { placeIn, usePressShown } from "./deck-pointing.js";

/**
 * How a slide's HTML presentation (issue #768) is held: on a screen, what the
 * presenter did on its page (`acts`) to do the same; under the presenter's
 * hand (`interactive`), told when they move to another of its pages, tap or
 * type something, or press a key it doesn't use (a clicker's).
 */
export interface DeckHtmlControl {
  acts?: readonly HtmlAct[];
  interactive?: boolean;
  onPage?: (page: number) => void;
  onAct?: (act: HtmlAct) => void;
  onKey?: (key: string) => void;
}

export const DeckHtmlHere = createContext<DeckHtmlControl>({});
/** What's been pressed on the deck's slides (issue #832), by slide, and pressing something on the one shown: null when it can't be pressed here. */
export interface DeckPressing {
  lists: Readonly<Record<string, readonly DeckPress[]>>;
  onPress: ((on: string, step: number, act?: HtmlAct) => void) | null;
}
export const UNPRESSED: DeckPressing = { lists: {}, onPress: null };
export const DeckPressHere = createContext<DeckPressing>(UNPRESSED);

export const NO_PRESSES: readonly DeckPress[] = [];

/**
 * What was pressed on the slide shown, for it and the one it replaces to be
 * drawn by: started afresh each time a slide comes. `heard` is what the
 * presenter pressed elsewhere; `press` adds one from here and says them all.
 */
export function useDeckPresses(slideId: string | undefined, heard?: { slide: string; list: readonly DeckPress[] }): { lists: DeckPressing["lists"]; press: (on: string, step: number, act?: HtmlAct) => readonly DeckPress[] | null } {
  const [, again] = useState(0);
  const kept = useRef<{ slideId?: string; lists: Record<string, readonly DeckPress[]>; heard: string; /** What was said from here, on this slide. */ sent: Set<string> }>({ lists: {}, heard: "", sent: new Set() });
  const now = kept.current;
  if (now.slideId !== slideId) {
    now.lists = { ...(now.slideId ? { [now.slideId]: now.lists[now.slideId] ?? NO_PRESSES } : {}), ...(slideId ? { [slideId]: NO_PRESSES } : {}) };
    now.slideId = slideId;
    now.heard = "";
    now.sent = new Set();
  }
  const key = heard && heard.slide === slideId ? JSON.stringify(heard.list) : "";
  if (slideId && key && key !== now.heard) {
    now.heard = key;
    // An answer to one of the presses made here, maybe not the last, says nothing new.
    if (!now.sent.has(key)) now.lists = { ...now.lists, [slideId]: heard!.list };
  }
  const press = useCallback((on: string, step: number, act?: HtmlAct) => {
    const { slideId, lists } = kept.current;
    if (!slideId) return null;
    const before = lists[slideId] ?? NO_PRESSES;
    const last = before.at(-1);
    // A field typed further, a slider slid on: its last value is what counts.
    const onward = !!act && last?.on === on && htmlActAgain(last.act, act);
    const list = [...(onward ? before.slice(0, -1) : before), { on, step, ...(act && { act }) }];
    if (list.length > DECK_PRESSES_MAX) return null;
    kept.current.sent.add(JSON.stringify(list));
    kept.current.lists = { ...lists, [slideId]: list };
    again((n) => n + 1);
    return list;
  }, []);
  return { lists: now.lists, press };
}

/** A screen's slides as the presenter pressed them (issue #832): what's presented says it, for the slide it's on. */
export function DeckPressesHeard({ slideId, presenting, children }: { slideId: string | undefined; presenting: Pick<SyncPresenting, "pressed"> | null | undefined; children: ReactNode }) {
  const { lists } = useDeckPresses(slideId, presenting?.pressed);
  const pressing = useMemo(() => ({ lists, onPress: null }), [lists]);
  return <DeckPressHere.Provider value={pressing}>{children}</DeckPressHere.Provider>;
}

/** Where a slide's elements that go to another slide (issue #768) are pressed: under the presenter's hand, told the slide's id. Not on screens or in the editor. */
export const DeckGoToHere = createContext<((slideId: string) => void) | null>(null);
/** The step its slide shows: an HTML presentation's page. */
export const DeckStepHere = createContext<number>(0);

/** How long after a tap in a box its page changing is that tap's doing, which the screens do themselves. */
const TAP_MS = 700;

const sources = new Map<string, Promise<string>>();
/** A presentation's file, read once per address (a screen's kept copy offline), made ready to show. */
export function htmlSourceOf(url: string, quiet: boolean, part: Pick<HtmlPart, "page" | "paths"> | null = null): Promise<string> {
  let source = sources.get(url);
  if (!source) {
    source = fetch(url).then((response) => (response.ok ? response.text() : Promise.reject(new Error(`${response.status}`))));
    source.catch(() => sources.delete(url));
    sources.set(url, source);
  }
  return source.then((html) => htmlDeckSource(html, "", quiet, part));
}

/**
 * An HTML presentation (issue #768), shown as it is in its walled-off page
 * (`HTML_DECK_FRAME_PATH`): on the step's page, doing what the presenter
 * did. Only the presenter's can be touched, and only where it `plays` is it
 * heard. One in a box (issue #832) is touched like anything pressed on its
 * slide, and keeps its pages to itself.
 */
export function DeckHtml({ element, url, place, slideId, plays }: { element: Extract<DeckElement, { kind: "html" }>; url: string | undefined; place: CSSProperties; slideId: string; plays: boolean }) {
  const whole = useContext(DeckHtmlHere);
  const slideStep = useContext(DeckStepHere);
  const { lists, onPress } = useContext(DeckPressHere);
  const done = lists[slideId];
  const lastTap = useRef(0);
  const showPress = usePressShown(slideId);
  const boxed = useMemo<DeckHtmlControl>(() => {
    const press = onPress;
    return {
      acts: (done ?? NO_PRESSES).flatMap((one) => (one.on === element.id && one.act ? [one.act] : [])),
      interactive: !!press,
      onAct: (act) => {
        lastTap.current = Date.now();
        press?.(element.id, slideStep, act);
      },
      onPage: (page) => {
        if (Date.now() - lastTap.current > TAP_MS) press?.(element.id, slideStep, { kind: "page", page });
      },
      onKey: whole.onKey,
    };
  }, [done, onPress, element.id, slideStep, whole.onKey]);
  const control = element.box ? boxed : whole;
  const step = element.box ? 0 : slideStep;
  const frame = useRef<HTMLIFrameElement>(null);
  const [generation, setGeneration] = useState(0);
  const ready = useRef(false);
  /** Its page asked for the presentation before its address was known (one just added). */
  const waiting = useRef(false);
  const applied = useRef<readonly HtmlAct[]>([]);
  const shownStep = useRef(step);
  const latest = useRef({ control, step, url, plays, box: element.box, showPress });
  latest.current = { control, step, url, plays, box: element.box, showPress };

  const send = (command: HtmlDeckCommand) => frame.current?.contentWindow?.postMessage({ ...command, oneverse: 1 }, "*");

  const load = () => {
    const { url, plays } = latest.current;
    waiting.current = !url;
    if (!url) return;
    htmlSourceOf(url, !plays)
      .then((html) => send({ type: "load", html }))
      .catch(() => undefined);
  };
  useEffect(() => {
    if (waiting.current) load();
  }, [url]);

  useEffect(() => {
    const heard = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const message = event.data as (HtmlDeckMessage & { oneverse?: number }) | null;
      if (!message || message.oneverse !== 1) return;
      const { control, step, box, showPress } = latest.current;
      if (message.type === "frame") load();
      else if (message.type === "ready") {
        ready.current = true;
        shownStep.current = step;
        send({ type: "listen", on: !!control.interactive });
        if (!box) send({ type: "go", page: step });
        const acts = control.acts ?? [];
        if (acts.length && (box || !control.interactive)) send({ type: "acts", acts: [...acts] });
        applied.current = acts;
      } else if (message.type === "page") {
        if (box ? control.interactive : message.page !== shownStep.current) control.onPage?.(message.page);
      } else if (message.type === "act") {
        control.onAct?.(message.act);
        const slide = frame.current.closest('[data-testid="deck-slide"]');
        if (showPress && control.interactive && Array.isArray(message.at) && message.at.every(Number.isFinite) && slide) {
          const box = frame.current.getBoundingClientRect();
          showPress(placeIn(slide.getBoundingClientRect(), box.left + box.width * message.at[0], box.top + box.height * message.at[1]));
        }
      } else if (message.type === "key") control.onKey?.(message.key);
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, []);

  // Another page: what's done there starts again from nothing.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    applied.current = [];
    if (ready.current) send({ type: "go", page: step });
  }, [step]);

  useEffect(() => {
    if (ready.current) send({ type: "listen", on: !!control.interactive });
  }, [control.interactive]);

  // What the presenter did: only the new, or (missed some) the page again from the start, then all of it.
  useEffect(() => {
    const acts = control.acts ?? [];
    if (!ready.current) return;
    if (control.interactive) {
      applied.current = acts;
      return;
    }
    const fresh = htmlActsSince(applied.current, acts);
    if (fresh) {
      if (fresh.length) send({ type: "acts", acts: [...fresh] });
      applied.current = acts;
    } else {
      ready.current = false;
      setGeneration((value) => value + 1);
    }
  }, [control.acts, control.interactive]);

  return (
    <iframe
      key={generation}
      ref={frame}
      src={HTML_DECK_FRAME_PATH}
      sandbox="allow-scripts"
      allow="autoplay"
      title={element.titles[step] || "HTML"}
      tabIndex={control.interactive ? 0 : -1}
      style={{ ...place, border: 0, background: element.box ? "transparent" : "#ffffff", pointerEvents: control.interactive ? "auto" : "none" }}
      data-element="html"
      data-page={step}
      data-interactive={control.interactive ? "" : undefined}
    />
  );
}
