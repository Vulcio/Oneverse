import { deckColor, type DeckDocument, type DeckElement, type DeckFileView, type DeckParagraph, type DeckSlide } from "@oneverse/core";
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** What a deck's slides are drawn with (issue #646): its files' addresses, and the brand its colours and fonts may name. */
export interface DeckLook {
  files: Pick<DeckFileView, "id" | "url" | "kind">[];
  /** A brand's colours by id (`brand:<id>`); one it doesn't have draws as the default. */
  brandColors?: Record<string, string>;
  /** A brand's fonts by role (`brand:heading`), as CSS families. */
  brandFonts?: Record<string, string>;
}

const FALLBACK_FONT = '"Inter Variable", Inter, system-ui, sans-serif';

/**
 * A deck's slide (Oneverse Slides, issue #646), as every screen draws it:
 * laid out in the deck's own canvas units and scaled to fit its box, black
 * around it when the shapes differ - the same on a TV, Pulse, a preview or
 * the editor. Plain DOM: text stays sharp at any size, and a video plays.
 */
export function DeckSlideView({ deck, slide, look, className, phase, children }: { deck: Pick<DeckDocument, "size">; slide: DeckSlide; look: DeckLook; className?: string; /** On a stage: coming in, going out, or still. */ phase?: "in" | "out" | "still"; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const { width, height } = deck.size;
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => setScale(Math.min(element.clientWidth / width, element.clientHeight / height) || 0);
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width, height]);
  const file = (id: string | undefined) => (id ? look.files.find((one) => one.id === id) : undefined);
  const background = file(slide.background.file);
  const color = (value: string | undefined, fallback: string | null = null) => deckColor(value, look.brandColors) ?? fallback;
  return (
    <div ref={box} className={className} style={{ position: "absolute", inset: 0, overflow: "hidden" }} data-testid="deck-slide" data-slide-id={slide.id} data-phase={phase}>
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width,
          height,
          transform: `translate(-50%, -50%) scale(${scale})`,
          transformOrigin: "center",
          background: color(slide.background.color, "#000000")!,
          overflow: "hidden",
          visibility: scale > 0 ? "visible" : "hidden",
        }}
      >
        {background ? <Media url={background.url} video={slide.background.kind === "video" || background.kind === "video"} fit={slide.background.fit} loop muted style={{ position: "absolute", inset: 0 }} /> : null}
        {slide.elements.map((element) => (
          <Element key={element.id} element={element} look={look} file={file} />
        ))}
        {children}
      </div>
    </div>
  );
}

function Element({ element, look, file }: { element: DeckElement; look: DeckLook; file: (id: string | undefined) => DeckLook["files"][number] | undefined }) {
  const place: CSSProperties = {
    position: "absolute",
    left: element.x,
    top: element.y,
    width: element.w,
    height: element.h,
    opacity: element.opacity,
    transform: element.rotate ? `rotate(${element.rotate}deg)` : undefined,
  };
  const color = (value: string | undefined) => deckColor(value, look.brandColors) ?? undefined;
  if (element.kind === "text") {
    return (
      <div
        style={{
          ...place,
          display: "flex",
          flexDirection: "column",
          justifyContent: element.valign === "middle" ? "center" : element.valign === "bottom" ? "flex-end" : "flex-start",
          fontFamily: fontOf(element.font, look),
          fontSize: element.size,
          color: color(element.color),
          lineHeight: element.lineHeight ?? 1.2,
          background: color(element.fill),
          overflowWrap: "break-word",
        }}
        data-element="text"
      >
        <Paragraphs paragraphs={element.paragraphs} look={look} />
      </div>
    );
  }
  if (element.kind === "picture" || element.kind === "video") {
    const media = file(element.file);
    return media ? (
      <Media url={media.url} video={element.kind === "video"} fit={element.fit} loop={element.kind === "video" && element.loop} muted={element.kind !== "video" || element.muted} style={place} />
    ) : null;
  }
  if (element.shape === "line") {
    return (
      <svg style={{ ...place, overflow: "visible" }} viewBox={`0 0 ${Math.max(element.w, 1)} ${Math.max(element.h, 1)}`} preserveAspectRatio="none" aria-hidden>
        <line x1={0} y1={0} x2={element.w} y2={element.h} stroke={color(element.stroke) ?? "#ffffff"} strokeWidth={element.strokeWidth ?? 4} vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  return (
    <div
      style={{
        ...place,
        background: color(element.fill),
        border: element.stroke ? `${element.strokeWidth ?? 4}px solid ${color(element.stroke)}` : undefined,
        borderRadius: element.shape === "ellipse" ? "50%" : element.radius,
        boxSizing: "border-box",
      }}
      aria-hidden
    />
  );
}

/** A text box's paragraphs: a list's items numbered within their run of the same list and level. */
function Paragraphs({ paragraphs, look }: { paragraphs: DeckParagraph[]; look: DeckLook }) {
  const numbers: number[] = [];
  return (
    <>
      {paragraphs.map((paragraph, index) => {
        const level = paragraph.level ?? 0;
        const previous = paragraphs[index - 1];
        numbers[index] = paragraph.list === "number" ? (previous?.list === "number" && (previous.level ?? 0) === level ? numbers[index - 1]! + 1 : 1) : 0;
        const marker = paragraph.list === "bullet" ? "•" : paragraph.list === "number" ? `${numbers[index]}.` : null;
        return (
          <p key={index} style={{ margin: 0, textAlign: paragraph.align ?? "left", paddingLeft: marker ? `${1.2 + level * 1.2}em` : undefined, textIndent: marker ? "-1.2em" : undefined, minHeight: "1em", whiteSpace: "pre-wrap" }}>
            {marker ? <span style={{ display: "inline-block", width: "1.2em", textIndent: 0 }}>{marker}</span> : null}
            {paragraph.runs.map((run, at) => (
              <span
                key={at}
                style={{
                  fontWeight: run.bold ? 700 : undefined,
                  fontStyle: run.italic ? "italic" : undefined,
                  textDecoration: run.underline || run.link ? "underline" : undefined,
                  color: deckColor(run.color, look.brandColors) ?? undefined,
                  fontSize: run.size,
                  fontFamily: run.font ? fontOf(run.font, look) : undefined,
                }}
              >
                {run.text}
              </span>
            ))}
          </p>
        );
      })}
    </>
  );
}

function Media({ url, video, fit, loop, muted, style }: { url: string; video: boolean; fit: "cover" | "contain" | "fill"; loop: boolean; muted: boolean; style: CSSProperties }) {
  const css: CSSProperties = { ...style, objectFit: fit, display: "block" };
  return video ? <video src={url} style={css} autoPlay loop={loop} muted={muted} playsInline /> : <img src={url} style={{ ...css, width: style.width ?? "100%", height: style.height ?? "100%" }} alt="" draggable={false} />;
}

/** A font as CSS: a brand's by its role, else the family named, Inter behind either. */
function fontOf(font: string | undefined, look: DeckLook): string {
  if (!font) return FALLBACK_FONT;
  if (font.startsWith("brand:")) return look.brandFonts?.[font.slice(6)] ? `${look.brandFonts[font.slice(6)]}, ${FALLBACK_FONT}` : FALLBACK_FONT;
  return `"${font.replace(/"/g, "")}", ${FALLBACK_FONT}`;
}
