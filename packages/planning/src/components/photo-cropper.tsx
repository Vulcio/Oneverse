import { cropToShape, moveCrop, resizeCrop, type CropHandle, type MediaCrop, type MediaPhotoUse } from "@oneverse/core";
import { Crosshair } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";

/** The shapes a crop can keep, wide for high. */
const SHAPES = { "16:9": 16 / 9, "4:3": 4 / 3, "3:2": 3 / 2, "1:1": 1, "9:16": 9 / 16 } as const;
type Shape = keyof typeof SHAPES;
const HANDLES: Record<CropHandle, string> = {
  nw: "left-0 top-0 cursor-nwse-resize",
  n: "left-1/2 top-0 cursor-ns-resize",
  ne: "left-full top-0 cursor-nesw-resize",
  e: "left-full top-1/2 cursor-ew-resize",
  se: "left-full top-full cursor-nwse-resize",
  s: "left-1/2 top-full cursor-ns-resize",
  sw: "left-0 top-full cursor-nesw-resize",
  w: "left-0 top-1/2 cursor-ew-resize",
};
const WHOLE: MediaCrop = { l: 0, t: 0, r: 0, b: 0 };
const share = (value: number) => Math.min(1, Math.max(0, Math.round(value * 10_000) / 10_000));
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] };

/**
 * What of a photo is shown (issue #909): the part kept, dragged by its sides
 * and corners or moved whole, freely or in a shape; and its point of
 * interest. The photo itself isn't changed, so all of it comes back.
 */
export function PhotoCropper({ url, name, use, onChange, onDone }: { url: string; name: string; use: MediaPhotoUse; onChange: (use: MediaPhotoUse) => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [shape, setShape] = useState<Shape | "">("");
  const area = useRef<HTMLDivElement>(null);
  const crop = use.crop ?? WHOLE;
  const focus = use.focus ?? { x: (crop.l + 1 - crop.r) / 2, y: (crop.t + 1 - crop.b) / 2 };
  const setCrop = (next: MediaCrop) => onChange({ ...use, crop: next.l + next.t + next.r + next.b > 0 ? next : undefined });
  const setFocus = (x: number, y: number) => onChange({ ...use, focus: { x: share(x), y: share(y) } });

  /** Follows the pointer from where it's pressed, in shares of the photo. */
  const drag = (event: PointerEvent<HTMLElement>, moved: (dx: number, dy: number) => void) => {
    if (event.button !== 0 || !area.current) return;
    event.preventDefault();
    event.stopPropagation();
    const [target, { width, height }, x, y] = [event.currentTarget, area.current.getBoundingClientRect(), event.clientX, event.clientY];
    target.focus();
    target.setPointerCapture(event.pointerId);
    const onMove = (at: globalThis.PointerEvent) => moved((at.clientX - x) / width, (at.clientY - y) / height);
    const onEnd = () => {
      target.removeEventListener("pointermove", onMove);
      for (const end of ["pointerup", "pointercancel"]) target.removeEventListener(end, onEnd);
    };
    target.addEventListener("pointermove", onMove);
    for (const end of ["pointerup", "pointercancel"]) target.addEventListener(end, onEnd);
  };
  const arrows = (event: KeyboardEvent, moved: (dx: number, dy: number) => void) => {
    const by = ARROWS[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    moved(...by);
  };

  return (
    <div className="flex flex-col gap-3" data-testid="photo-cropper">
      <p className="truncate text-sm font-medium">{name}</p>
      <div className="flex justify-center overflow-hidden rounded-md bg-neutral-900 p-4 select-none">
        <div ref={area} className="relative" style={{ width: size ? `min(100%, calc(45vh * ${size.width / size.height}))` : undefined }} data-testid="photo-cropper-area">
          <img src={url} alt={name} draggable={false} className={cn("block max-w-full", size ? "w-full" : "max-h-[45vh]")} onLoad={({ currentTarget }) => setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })} />
          {size ? (
            <>
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute shadow-[0_0_0_9999px_rgba(0,0,0,0.6)]" style={box(crop)} />
              </div>
              <div className="absolute border border-white" style={box(crop)}>
                <button
                  type="button"
                  className="absolute inset-0 cursor-move touch-none focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label={t("sets.media.cropPart")}
                  onPointerDown={(event) => drag(event, (dx, dy) => setCrop(moveCrop(crop, dx, dy)))}
                  onKeyDown={(event) => arrows(event, (dx, dy) => setCrop(event.shiftKey ? resizeCrop(size, crop, "se", dx, dy, shape ? SHAPES[shape] : null) : moveCrop(crop, dx, dy)))}
                  data-testid="photo-crop-part"
                />
                {(Object.keys(HANDLES) as CropHandle[]).map((handle) => (
                  // Bigger to a finger than it looks.
                  <span
                    key={handle}
                    className={cn("absolute flex size-8 -translate-1/2 touch-none items-center justify-center", HANDLES[handle])}
                    onPointerDown={(event) => drag(event, (dx, dy) => setCrop(resizeCrop(size, crop, handle, dx, dy, shape ? SHAPES[shape] : null)))}
                    data-testid={`photo-crop-${handle}`}
                  >
                    <span className="size-3 rounded-full border-2 border-white bg-primary" />
                  </span>
                ))}
              </div>
              <button
                type="button"
                className={cn("absolute flex size-10 -translate-1/2 cursor-grab touch-none items-center justify-center rounded-full border-2 border-white bg-black/40 text-white focus-visible:outline-2 focus-visible:outline-primary", !use.focus && "opacity-70")}
                style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }}
                aria-label={t("sets.media.focus")}
                title={t("sets.media.focus")}
                onPointerDown={(event) => drag(event, (dx, dy) => setFocus(focus.x + dx, focus.y + dy))}
                onKeyDown={(event) => arrows(event, (dx, dy) => setFocus(focus.x + dx, focus.y + dy))}
                data-testid="photo-focus"
              >
                <Crosshair className="size-5" />
              </button>
            </>
          ) : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("sets.media.cropHint")}</p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("sets.media.shape")}
          <NativeSelect
            value={shape}
            // Its size says what a shape cuts: not before the photo is loaded.
            disabled={!size}
            onChange={(event) => {
              const next = event.target.value as Shape | "";
              setShape(next);
              if (next && size) setCrop(cropToShape(size, SHAPES[next], { focus: use.focus }) ?? WHOLE);
            }}
            data-testid="photo-shape"
          >
            <option value="">{t("sets.media.shapeFree")}</option>
            {(Object.keys(SHAPES) as Shape[]).map((one) => (
              <option key={one} value={one}>
                {one}
              </option>
            ))}
          </NativeSelect>
        </label>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!use.crop && !use.focus}
            onClick={() => {
              setShape("");
              onChange({});
            }}
            data-testid="photo-whole"
          >
            {t("sets.media.wholePhoto")}
          </Button>
          <Button type="button" onClick={onDone} data-testid="photo-crop-done">
            {t("sets.media.cropDone")}
          </Button>
        </div>
      </div>
    </div>
  );
}

const box = (crop: MediaCrop) => ({ left: `${crop.l * 100}%`, top: `${crop.t * 100}%`, right: `${crop.r * 100}%`, bottom: `${crop.b * 100}%` });
