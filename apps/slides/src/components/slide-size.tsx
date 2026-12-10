import { DECK_LIMITS, DECK_SIZE_RATIOS, DECK_SIZES, type DeckDocument, type DeckFitMode } from "@oneverse/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Field, FieldLabel } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { cn } from "@oneverse/ui/lib/utils";

type Size = DeckDocument["size"];
/** A size a deck can have. */
export const usableSize = (size: Size) => size.width >= 16 && size.height >= 16;
const same = (a: Size, b: Size) => a.width === b.width && a.height === b.height;
const kindOf = (size: Size) => (same(size, DECK_SIZES.wide) ? "wide" : same(size, DECK_SIZES.standard) ? "standard" : "custom");

/**
 * A deck's slide size (issue #680): wide (16:9, the default), standard (4:3),
 * or any width and height - an LED wall, a portrait screen - started from a
 * common ratio.
 */
export function SlideSizeFields({ value, onChange }: { value: Size; onChange: (size: Size) => void }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<"wide" | "standard" | "custom">(kindOf(value));
  const choose = (next: "wide" | "standard" | "custom") => {
    setKind(next);
    if (next !== "custom") onChange({ ...DECK_SIZES[next] });
  };
  // Kept as typed (a size under 16 can't be used yet): "1" on the way to "1080".
  const side = (text: string) => Math.min(DECK_LIMITS.canvas, Math.max(0, Math.round(Number(text) || 0)));
  return (
    <div className="flex flex-col gap-3" role="radiogroup" aria-label={t("slidesApp.size.title")}>
      {(["wide", "standard", "custom"] as const).map((one) => (
        <label key={one} className={cn("flex cursor-pointer items-start gap-3 rounded-md border p-3", kind === one && "border-primary bg-primary/5")}>
          <input type="radio" name="slide-size" className="mt-1" checked={kind === one} onChange={() => choose(one)} data-testid={`slide-size-${one}`} />
          <span className="flex flex-1 flex-col gap-0.5">
            <span className="text-sm font-medium">{t(`slidesApp.size.${one}`)}</span>
            <span className="text-xs text-muted-foreground">{one === "custom" ? t("slidesApp.size.customHint") : t(`slidesApp.size.${one}Hint`)}</span>
            {one === "custom" && kind === "custom" ? (
              <span className="mt-2 flex flex-col gap-2">
                <span className="flex items-end gap-2">
                  <Field className="w-28">
                    <FieldLabel htmlFor="slide-width">{t("slidesApp.size.width")}</FieldLabel>
                    <Input id="slide-width" type="number" min={16} max={DECK_LIMITS.canvas} value={value.width} onChange={(event) => onChange({ ...value, width: side(event.target.value) })} data-testid="slide-size-width" />
                  </Field>
                  <span className="pb-2 text-muted-foreground">×</span>
                  <Field className="w-28">
                    <FieldLabel htmlFor="slide-height">{t("slidesApp.size.height")}</FieldLabel>
                    <Input id="slide-height" type="number" min={16} max={DECK_LIMITS.canvas} value={value.height} onChange={(event) => onChange({ ...value, height: side(event.target.value) })} data-testid="slide-size-height" />
                  </Field>
                </span>
                <span className="flex flex-wrap gap-1">
                  {DECK_SIZE_RATIOS.map((ratio) => (
                    <Button key={ratio.label} type="button" size="sm" variant={same(value, ratio) ? "secondary" : "outline"} className="h-7 px-2 text-xs" onClick={() => onChange({ width: ratio.width, height: ratio.height })} data-testid={`slide-ratio-${ratio.label.replace(":", "-")}`}>
                      {ratio.label}
                    </Button>
                  ))}
                </span>
              </span>
            ) : null}
          </span>
        </label>
      ))}
    </div>
  );
}

/** Changing a deck's size: its slides laid out again for it, or each scaled to fit. */
export function SlideSizeDialog({ open, size, slides, onClose, onChange }: { open: boolean; size: Size; slides: number; onClose: () => void; onChange: (size: Size, mode: DeckFitMode) => void }) {
  const { t } = useTranslation();
  const [next, setNext] = useState<Size>(size);
  const [mode, setMode] = useState<DeckFitMode>("layout");
  return (
    <Dialog open={open} onOpenChange={(value) => (value ? null : onClose())}>
      <DialogContent data-testid="slide-size-dialog">
        <DialogHeader>
          <DialogTitle>{t("slidesApp.size.title")}</DialogTitle>
          <DialogDescription>{t("slidesApp.size.current", { width: size.width, height: size.height })}</DialogDescription>
        </DialogHeader>
        <SlideSizeFields value={next} onChange={setNext} />
        {slides > 0 ? (
          <div className="flex flex-col gap-2 border-t pt-3" role="radiogroup" aria-label={t("slidesApp.size.slides")}>
            <p className="text-sm font-medium">{t("slidesApp.size.slides")}</p>
            {(["layout", "scale"] as const).map((one) => (
              <label key={one} className="flex cursor-pointer items-start gap-2 text-sm">
                <input type="radio" name="slide-fit" className="mt-1" checked={mode === one} onChange={() => setMode(one)} data-testid={`slide-fit-${one}`} />
                <span>
                  <span className="font-medium">{t(`slidesApp.size.${one}`)}</span>
                  <span className="text-muted-foreground">: {t(`slidesApp.size.${one}Hint`)}</span>
                </span>
              </label>
            ))}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={same(next, size) || !usableSize(next)} onClick={() => onChange(next, mode)} data-testid="slide-size-apply">
            {t("slidesApp.size.apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
