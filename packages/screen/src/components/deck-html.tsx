import { HTML_DECK_FRAME_PATH, htmlActsFollow, htmlDeckSource, type DeckElement, type HtmlAct, type HtmlDeckCommand, type HtmlDeckMessage } from "@oneverse/core";
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from "react";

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
/** Where a slide's elements that go to another slide (issue #768) are pressed: under the presenter's hand, told the slide's id. Not on screens or in the editor. */
export const DeckGoToHere = createContext<((slideId: string) => void) | null>(null);
/** The step its slide shows: an HTML presentation's page. */
export const DeckStepHere = createContext<number>(0);

const sources = new Map<string, Promise<string>>();
/** A presentation's file, read once per address (a screen's kept copy offline), made ready to show. */
function sourceOf(url: string): Promise<string> {
  let source = sources.get(url);
  if (!source) {
    source = fetch(url).then((response) => (response.ok ? response.text() : Promise.reject(new Error(`${response.status}`))));
    source.catch(() => sources.delete(url));
    sources.set(url, source);
  }
  return source.then(htmlDeckSource);
}

/**
 * An HTML presentation (issue #768), shown as it is in its walled-off page
 * (`HTML_DECK_FRAME_PATH`): on the step's page, doing what the presenter
 * did. Only the presenter's can be touched.
 */
export function DeckHtml({ element, url, place }: { element: Extract<DeckElement, { kind: "html" }>; url: string | undefined; place: CSSProperties }) {
  const control = useContext(DeckHtmlHere);
  const step = useContext(DeckStepHere);
  const frame = useRef<HTMLIFrameElement>(null);
  const [generation, setGeneration] = useState(0);
  const ready = useRef(false);
  const applied = useRef<readonly HtmlAct[]>([]);
  const shownStep = useRef(step);
  const latest = useRef({ control, step, url });
  latest.current = { control, step, url };

  const send = (command: HtmlDeckCommand) => frame.current?.contentWindow?.postMessage({ ...command, oneverse: 1 }, "*");

  useEffect(() => {
    const heard = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const message = event.data as (HtmlDeckMessage & { oneverse?: number }) | null;
      if (!message || message.oneverse !== 1) return;
      const { control, step, url } = latest.current;
      if (message.type === "frame") {
        if (!url) return;
        sourceOf(url)
          .then((html) => send({ type: "load", html }))
          .catch(() => undefined);
      } else if (message.type === "ready") {
        ready.current = true;
        shownStep.current = step;
        send({ type: "listen", on: !!control.interactive });
        send({ type: "go", page: step });
        const acts = control.acts ?? [];
        if (acts.length && !control.interactive) send({ type: "acts", acts: [...acts] });
        applied.current = acts;
      } else if (message.type === "page") {
        if (message.page !== shownStep.current) control.onPage?.(message.page);
      } else if (message.type === "act") control.onAct?.(message.act);
      else if (message.type === "key") control.onKey?.(message.key);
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
    if (htmlActsFollow(applied.current, acts)) {
      const fresh = acts.slice(applied.current.length);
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
      title={element.titles[step] || "HTML"}
      tabIndex={control.interactive ? 0 : -1}
      style={{ ...place, border: 0, background: "#ffffff", pointerEvents: control.interactive ? "auto" : "none" }}
      data-element="html"
      data-page={step}
      data-interactive={control.interactive ? "" : undefined}
    />
  );
}
