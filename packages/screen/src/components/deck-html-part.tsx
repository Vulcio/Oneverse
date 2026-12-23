import { HTML_DECK_FRAME_PATH, htmlActsSince, type DeckElement, type HtmlAct, type HtmlDeckCommand, type HtmlDeckMessage, type HtmlPart } from "@oneverse/core";
import { MousePointerClick } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { DeckHtmlHere, DeckPressHere, DeckStepHere, htmlSourceOf, NO_PRESSES } from "./deck-html.js";
import { placeIn, usePressShown } from "./deck-pointing.js";

/** Told when a slide's working part (by its element's id) works, so what it's over isn't drawn under it any more. */
export const DeckPartsHere = createContext<((id: string) => void) | null>(null);

type Part = Extract<DeckElement, { kind: "html" }> & { part: HtmlPart };

/**
 * A working part of an HTML presentation's page (issue #897), on the slide
 * made from it: the page in a window as big as it was read in, all but the
 * part hidden, set so the part is in its box. It goes as the slide's steps
 * do, and does what whoever presents does in it. A window it opens covers
 * the slide.
 */
export function DeckHtmlPart({ element, url, place, slideId, plays, shown, size }: { element: Part; url: string | undefined; place: CSSProperties; slideId: string; plays: boolean; /** Not before it works, and what it's over has arrived. */ shown: boolean; size: { w: number; h: number } }) {
  const { part } = element;
  const step = useContext(DeckStepHere);
  const { onKey } = useContext(DeckHtmlHere);
  const { lists, onPress } = useContext(DeckPressHere);
  const onWorks = useContext(DeckPartsHere);
  const showPress = usePressShown(slideId);
  const done = lists[slideId];
  const acts = useMemo<readonly HtmlAct[]>(() => (done ?? NO_PRESSES).flatMap((one) => (one.on === element.id && one.act ? [one.act] : [])), [done, element.id]);
  const frame = useRef<HTMLIFrameElement>(null);
  const [generation, setGeneration] = useState(0);
  const [open, setOpen] = useState(false);
  const ready = useRef(false);
  const applied = useRef<readonly HtmlAct[]>([]);
  const now = { url, plays, step, acts, onPress, onKey, onWorks, showPress };
  const latest = useRef(now);
  latest.current = now;
  const send = (command: HtmlDeckCommand) => frame.current?.contentWindow?.postMessage({ ...command, oneverse: 1 }, "*");

  useEffect(() => {
    const heard = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const message = event.data as (HtmlDeckMessage & { oneverse?: number }) | null;
      if (!message || message.oneverse !== 1) return;
      const { url, plays, step, acts, onPress, onKey, onWorks, showPress } = latest.current;
      if (message.type === "frame") {
        if (url)
          htmlSourceOf(url, !plays, part)
            .then((html) => send({ type: "load", html }))
            .catch(() => undefined);
      } else if (message.type === "ready") {
        ready.current = true;
        send({ type: "listen", on: !!onPress });
        send({ type: "step", step, still: true });
        if (acts.length) send({ type: "acts", acts: [...acts] });
        applied.current = acts;
      } else if (message.type === "shown") {
        onWorks?.(element.id);
      } else if (message.type === "open") setOpen(message.on === true);
      else if (message.type === "act") {
        onPress?.(element.id, step, message.act);
        const slide = frame.current.closest('[data-testid="deck-slide"]');
        if (showPress && Array.isArray(message.at) && message.at.every(Number.isFinite) && slide) {
          const box = frame.current.getBoundingClientRect();
          showPress(placeIn(slide.getBoundingClientRect(), box.left + box.width * message.at[0], box.top + box.height * message.at[1]));
        }
      } else if (message.type === "key") onKey?.(message.key);
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, []);

  const interactive = !!onPress;
  useEffect(() => {
    if (ready.current) send({ type: "listen", on: interactive });
  }, [interactive]);

  useEffect(() => {
    if (ready.current) send({ type: "step", step });
  }, [step]);

  // What the presenter did in it: only the new, or (missed some) all of it again from the start.
  useEffect(() => {
    if (!ready.current) return;
    const fresh = interactive ? [] : htmlActsSince(applied.current, acts);
    applied.current = acts;
    if (fresh) {
      if (fresh.length) send({ type: "acts", acts: [...fresh] });
      return;
    }
    ready.current = false;
    setGeneration((value) => value + 1);
  }, [acts, interactive]);

  const across = element.w / part.at.w;
  const down = element.h / part.at.h;
  // Open over the whole slide, wherever its box is.
  const box: CSSProperties = open ? { position: "absolute", left: 0, top: 0, width: size.w, height: size.h } : place;
  const [left, top] = open ? [0, 0] : [-part.at.x * across, -part.at.y * down];
  const [wide, high] = open ? [size.w / part.view.w, size.h / part.view.h] : [across, down];
  return (
    <div style={{ ...box, overflow: "hidden", zIndex: open ? 1 : undefined, opacity: shown ? place.opacity : 0, pointerEvents: interactive && shown ? "auto" : "none" }} data-element="html-part" data-works={shown ? "" : undefined} data-open={open ? "" : undefined}>
      <iframe
        key={generation}
        ref={frame}
        src={HTML_DECK_FRAME_PATH}
        sandbox="allow-scripts"
        allow="autoplay"
        title="HTML"
        tabIndex={interactive ? 0 : -1}
        style={{ position: "absolute", left, top, width: part.view.w, height: part.view.h, transform: `scale(${wide}, ${high})`, transformOrigin: "0 0", border: 0, background: "transparent", colorScheme: "light", pointerEvents: "inherit" }}
      />
    </div>
  );
}

/** Where a slide's working part is, in the editor, where it doesn't run: what it's over is drawn there, to edit. */
export function DeckHtmlPartMark({ place }: { place: CSSProperties }) {
  return (
    <div style={{ ...place, border: "2px dashed rgba(128,128,128,0.6)", borderRadius: 12 }} data-element="html-part">
      <span style={{ position: "absolute", right: 8, top: 8, width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 22, background: "rgba(60,60,60,0.8)", color: "#ffffff" }}>
        <MousePointerClick style={{ width: 26, height: 26 }} aria-hidden />
      </span>
    </div>
  );
}
