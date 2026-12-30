import { sectionRange, validateSongbookSections, type SongbookSection } from "@oneverse/core";
import { ImagePlus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { FieldError } from "@oneverse/ui/components/field";
import { SectionImage } from "#/components/section-image";

const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/**
 * A numbered book's printed volumes: number ranges with a label ("JEM1":
 * 1-371...), on a songbook (docs/songbooks-and-catalog.md §4) or a
 * catalogue (issue #55); the last one may have no end yet (issue #1065). Saved as a whole list; `onSave` throws with the
 * API's message (overlapping ranges, say).
 */
export function SectionsEditor({
  sections,
  canEdit,
  onSave,
  onUploadImage,
  description,
  children,
}: {
  sections: SongbookSection[];
  canEdit: boolean;
  onSave: (next: SongbookSection[]) => Promise<void>;
  /** Sends a section's picture (issue #1075) and gives the key it's named by. */
  onUploadImage: (file: File) => Promise<string>;
  description?: string;
  /** Shown under the list: "Use the catalogue's volumes", say. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  /** The one being changed, by its place in the list. */
  const [editing, setEditing] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** `picture`: one picked for the section at `index`, sent first. */
  async function save(next: SongbookSection[], picture?: { index: number; file: File }) {
    setSaving(true);
    setError(null);
    try {
      // As the API stores it: a volume with no end stops where the next one starts.
      let valid = validateSongbookSections(next);
      if (picture) {
        const image = await onUploadImage(picture.file);
        valid = valid.map((section, i) => (i === picture.index ? { ...section, image } : section));
      }
      await onSave(valid);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-testid="sections-editor">
      <CardHeader>
        <CardTitle className="text-sm">{t("songbooks.sections")}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sections.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("songbooks.noSectionsYet")}</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {sections.map((section, index) => (
              <li key={`${section.label}-${index}`} className="flex items-center justify-between gap-4 text-sm">
                {editing === index ? (
                  <SectionFields
                    initial={section}
                    saving={saving}
                    submitLabel={t("songbooks.save")}
                    onSubmit={async (next, file) => {
                      const saved = await save(sections.map((one, i) => (i === index ? next : one)), file && { index, file });
                      if (saved) setEditing(null);
                      return saved;
                    }}
                    onCancel={() => {
                      setEditing(null);
                      setError(null);
                    }}
                  />
                ) : (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      <SectionImage image={section.image} />
                      <span className="font-medium">{section.label}</span> <span className="text-muted-foreground">({sectionRange(section)})</span>
                    </span>
                    {canEdit ? (
                      <span className="flex shrink-0 gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t("songbooks.editSection", { section: section.label })}
                          onClick={() => {
                            setEditing(index);
                            setError(null);
                          }}
                          disabled={saving}
                        >
                          {t("songbooks.edit")}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            // The others move up the list: what was being changed isn't at its place any more.
                            setEditing(null);
                            void save(sections.filter((_, i) => i !== index));
                          }}
                          disabled={saving}
                        >
                          {t("songbooks.remove")}
                        </Button>
                      </span>
                    ) : null}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {children}
        {canEdit ? (
          <div className="flex flex-col gap-2 border-t pt-4">
            <SectionFields saving={saving} submitLabel={t("songbooks.add")} onSubmit={(next, file) => save([...sections, next], file && { index: sections.length, file })} />
            <p className="text-xs text-muted-foreground">{t("songbooks.sectionNoEndHint")}</p>
          </div>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
    </Card>
  );
}

/** A section's label, start and end: a new one, or one being changed (issue #1075). `onSubmit` says whether it was saved. */
function SectionFields({
  initial,
  saving,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: SongbookSection;
  saving: boolean;
  submitLabel: string;
  onSubmit: (section: SongbookSection, file?: File) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState(initial?.label ?? "");
  const [start, setStart] = useState(initial ? String(initial.start) : "");
  const [end, setEnd] = useState(initial?.end ? String(initial.end) : "");

  const [image, setImage] = useState(initial?.image);
  /** One just picked, sent when the section is saved. */
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => {
    if (picked) URL.revokeObjectURL(picked.url);
  }, [picked]);

  function pick(file: File | undefined) {
    if (!file) return;
    setTooLarge(file.size > MAX_PICTURE_BYTES);
    if (file.size <= MAX_PICTURE_BYTES) setPicked({ file, url: URL.createObjectURL(file) });
  }

  async function submit() {
    const from = Number(start);
    const to = end.trim() ? Number(end) : null;
    if (!label.trim() || !start.trim() || !Number.isInteger(from) || (to !== null && !Number.isInteger(to))) return;
    const saved = await onSubmit({ label: label.trim(), start: from, end: to, ...(image && !picked && { image }) }, picked?.file);
    if (saved && !initial) {
      setLabel("");
      setStart("");
      setEnd("");
      setPicked(null);
    }
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onCancel) onCancel();
      }}
    >
      <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("songbooks.sectionLabelPlaceholder")} className="w-28" aria-label={t("songbooks.sectionLabelPlaceholder")} autoFocus={!!initial} />
      <Input type="number" value={start} onChange={(e) => setStart(e.target.value)} placeholder={t("songbooks.sectionStartPlaceholder")} className="w-24" aria-label={t("songbooks.sectionStartPlaceholder")} />
      <Input type="number" value={end} onChange={(e) => setEnd(e.target.value)} placeholder={t("songbooks.sectionEndPlaceholder")} className="w-24" aria-label={t("songbooks.sectionEndPlaceholder")} />
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        data-testid="section-image-input"
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {/* Together when there's no room for all in one line. */}
      <span className="flex items-center gap-2">
        {picked ? <img src={picked.url} alt="" className="size-10 shrink-0 object-contain" data-testid="section-image" /> : <SectionImage image={image} />}
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()} disabled={saving}>
          <ImagePlus />
          {image || picked ? t("appearance.changePicture") : t("appearance.addPicture")}
        </Button>
        {image || picked ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setPicked(null);
              setImage(undefined);
            }}
            disabled={saving}
          >
            {t("appearance.removePicture")}
          </Button>
        ) : null}
      </span>
      <span className="flex items-center gap-2">
        <Button type="submit" disabled={saving || !label.trim() || !start.trim()}>
          {saving ? t("songbooks.saving") : submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
            {t("songbooks.cancel")}
          </Button>
        ) : null}
      </span>
      {tooLarge ? <FieldError className="basis-full">{t("appearance.pictureTooLarge")}</FieldError> : null}
    </form>
  );
}
