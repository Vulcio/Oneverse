import { SPEAKER_FILE_ACCEPT, type DeckLeftOut } from "@oneverse/core";
import type { SpeakerSlidesView } from "@oneverse/app/components/speaker-page";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Check, Upload } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { DeckPlaysOnline } from "./deck-slide.js";
import { DeckViewerPager, DeckViewerStage, useDeckViewing } from "./deck-viewer.js";

/**
 * The slides made from a speaker's file (issue #835), as the screens will
 * show them, for the speaker to go through on their upload page: nothing to
 * edit, what changed from their file listed, then right or corrected.
 */
export function SpeakerSlidesDialog({ file, slides, onRight, onCorrected, onClose }: SpeakerSlidesView) {
  const { t, i18n } = useTranslation();
  const { document } = slides;
  const viewing = useDeckViewing(document);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const look = useMemo(() => ({ files: slides.files }), [slides.files]);
  const { outside, ...left } = slides.leftOut;
  const things = (Object.entries(left) as [keyof DeckLeftOut, number][]).filter(([, count]) => count > 0).map(([kind, count]) => t(`slidesApp.summary.count.${kind}`, { count }));
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" });
  const changes = [slides.fonts.length ? t("speakerFiles.slides.fonts", { fonts: list.format(slides.fonts) }) : "", things.length ? t("speakerFiles.slides.leftOut", { things: list.format(things) }) : "", outside ? t("speakerFiles.slides.outside") : ""].filter(Boolean);
  const right = async () => {
    setSaving(true);
    setError(false);
    try {
      await onRight();
    } catch {
      setError(true);
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto p-4 sm:max-w-4xl sm:p-6"
        onKeyDown={(event: KeyboardEvent) => {
          if (viewing.move(event.key)) event.preventDefault();
        }}
        data-testid="speaker-slides"
        data-index={viewing.index}
      >
        <DialogHeader>
          <DialogTitle className="leading-snug break-words">{t("speakerFiles.slides.title", { name: file.filename })}</DialogTitle>
          <DialogDescription>{t(viewing.isHtml ? "speakerFiles.slides.htmlHint" : "speakerFiles.slides.hint")}</DialogDescription>
        </DialogHeader>
        {/* Never taller than leaves room for the buttons. */}
        <DeckPlaysOnline.Provider value={false}>
          <DeckViewerStage viewing={viewing} look={look} maxHeight="55dvh" testId="speaker-slides-stage" />
        </DeckPlaysOnline.Provider>
        <DeckViewerPager viewing={viewing} testId="speaker-slides" />
        {changes.length ? (
          <section className="rounded-md bg-muted p-3 text-sm" data-testid="speaker-slides-changes">
            <h3 className="mb-1 font-medium">{t("speakerFiles.slides.changed")}</h3>
            <ul className="list-disc space-y-1 pl-5">
              {changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="text-center text-sm text-muted-foreground">{t("speakerFiles.slides.same")}</p>
        )}
        {error ? <FieldError>{t("speakerFiles.slides.errorRight")}</FieldError> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <input
            ref={picker}
            type="file"
            accept={SPEAKER_FILE_ACCEPT}
            className="hidden"
            onChange={(event) => {
              const corrected = event.target.files?.[0];
              if (corrected) onCorrected(corrected);
            }}
            data-testid="speaker-corrected-input"
          />
          <Button variant="outline" disabled={saving} onClick={() => picker.current?.click()}>
            <Upload />
            {t("speakerFiles.slides.corrected")}
          </Button>
          <Button disabled={saving} onClick={() => void right()} data-testid="speaker-slides-right">
            <Check />
            {t("speakerFiles.slides.right")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
