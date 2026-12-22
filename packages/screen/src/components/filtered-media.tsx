import { adaptShaderDrawing, initialShaderDrawing, type DeckFileView, type DeckFilter } from "@oneverse/core";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { drawFilter, loadPicture, useFilterSource, type FilterDrawing } from "../lib/picture-filter";
import { frameMeter } from "../lib/screen-draw-stats";

/** How big a slide is drawn: pixels to a canvas unit, for what's drawn in pixels rather than laid out. */
export const DeckScale = createContext(1);

/**
 * A picture or a video as its filter changes it (issue #327), filling its
 * parent. `children` draws it plain, and shows until the filter is drawn -
 * and for good when it can't be: a device without WebGL 2, a shader that
 * doesn't compile, a picture that can't be read. A picture is drawn once; a
 * video each time it shows a new frame, less finely, then smaller, on a
 * device that can't keep up.
 */
export function FilteredMedia({ url, video, filter, files, box, fit, crop, children }: { url: string; video: boolean; filter: DeckFilter; files: Pick<DeckFileView, "id" | "url">[]; box: { w: number; h: number }; fit: FilterDrawing["fit"]; crop?: FilterDrawing["crop"]; /** The plain picture, or the video with `readable` when its frames are to be read. */ children: (readable: boolean) => ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useFilterSource(filter, files);
  const scale = useContext(DeckScale);
  const [state, setState] = useState<"waiting" | "drawn" | "failed">("waiting");
  const [why, setWhy] = useState<string | null>(null);
  // Read by each frame: a slider moved doesn't load the picture again.
  const settings = { source, values: filter.values, box, fit, crop, scale: scale * (typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2)) };
  const latest = useRef(settings);
  latest.current = settings;
  const redraw = useRef<(() => void) | null>(null);
  useEffect(() => {
    redraw.current?.();
  }, [JSON.stringify(settings)]);

  const ready = typeof source === "string";
  useEffect(() => {
    setState(source === null ? "failed" : "waiting");
    setWhy(null);
    if (!ready) return;
    let gone = false;
    const failed = (error: string) => {
      setState("failed");
      setWhy(error);
    };
    const draw = (picture: CanvasImageSource, natural: { width: number; height: number }, more: Partial<FilterDrawing> = {}): boolean => {
      const now = latest.current;
      if (gone || !canvas.current || typeof now.source !== "string" || !natural.width) return false;
      const problem = drawFilter(canvas.current, { ...now, source: now.source, picture, natural, ...more, scale: now.scale * (more.scale ?? 1) });
      if (problem) failed(problem.error);
      else setState("drawn");
      return !problem;
    };
    let frame = 0;
    if (!video) {
      void loadPicture(url).then((image) => {
        if (gone) return;
        if (!image) return failed("The picture can't be read");
        const once = () => draw(image, { width: image.naturalWidth, height: image.naturalHeight });
        once();
        redraw.current = () => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(once);
        };
      });
      return () => {
        gone = true;
        redraw.current = null;
        cancelAnimationFrame(frame);
      };
    }
    const element = root.current?.querySelector("video");
    if (!element) return;
    let drawing = initialShaderDrawing({ cores: navigator.hardwareConcurrency || null, memoryGb: (navigator as { deviceMemory?: number }).deviceMemory ?? null });
    const meter = frameMeter();
    let last = 0;
    let shown = -1;
    const once = () => element.readyState >= 2 && draw(element, { width: element.videoWidth, height: element.videoHeight }, { time: element.currentTime, quality: drawing.quality, scale: drawing.scale });
    const next = (now: number) => {
      if (gone) return;
      if (element.currentTime !== shown && element.readyState >= 2) {
        shown = element.currentTime;
        if (!once()) return;
      }
      // Measured only while it plays, the page's own frames: a video has fewer than a screen draws.
      const measured = last && !element.paused && now - last < 1000 ? meter.frame(now - last) : null;
      last = now;
      if (measured) drawing = adaptShaderDrawing(drawing, measured.fps);
      frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
    redraw.current = once;
    const onError = () => failed("The video can't be read");
    element.addEventListener("error", onError);
    return () => {
      gone = true;
      redraw.current = null;
      cancelAnimationFrame(frame);
      element.removeEventListener("error", onError);
    };
  }, [url, video, source]);

  return (
    <div ref={root} style={{ position: "absolute", inset: 0 }} data-testid="picture-filter" data-filter={filter.builtIn ?? "file"} data-state={state} title={why ?? undefined}>
      {/* Clear rather than hidden once the filter is drawn over it: a browser stops a video it takes for hidden. */}
      <div style={{ position: "absolute", inset: 0, opacity: state === "drawn" ? 0 : undefined }}>{children(state !== "failed")}</div>
      <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", maxWidth: "none", visibility: state === "drawn" ? undefined : "hidden" }} aria-hidden />
    </div>
  );
}
