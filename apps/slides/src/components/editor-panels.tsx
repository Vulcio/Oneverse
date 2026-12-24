import { textBoxText, type Brand, type DeckBrandView, type DeckElement, type DeckFileView, type DeckSlide } from "@oneverse/core";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { BookOpen, ChevronDown, ChevronRight, Circle, Film, GripVertical, ImagePlus, Images, Library, Minus, Shapes, Square, Timer, Type } from "lucide-react";
import type { TFunction } from "i18next";
import { useState, type DragEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import { groupText } from "@oneverse/ui/lib/texts";

/** The right panel's two modes (issue #690): the brand's styles and a few choices, or every value. Kept per person, on the device. */
export type PanelMode = "simple" | "advanced";
const panelMode = createDeviceStore<PanelMode>("slides.panelMode", {
  fallback: "simple",
  parse: (raw) => (raw === "advanced" ? "advanced" : "simple"),
  format: (value) => (value === "simple" ? null : value),
});
export const usePanelMode = panelMode.use;
export const setPanelMode = panelMode.set;

/** The editor's left panel: a heading and what's in it, beside the rail. */
export function EditorPanel({ title, action, children, testId }: { title: string; action?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r bg-background max-md:w-48" data-testid={testId}>
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </aside>
  );
}

/** Simple or Advanced, at the top of the right panel. */
export function PanelModeSwitch() {
  const { t } = useTranslation();
  const mode = usePanelMode();
  return (
    <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label={t("slidesApp.panel.mode")}>
      {(["simple", "advanced"] as const).map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={mode === one}
          onClick={() => setPanelMode(one)}
          className={cn("rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring", mode === one && "bg-background text-foreground shadow-sm")}
          data-testid={`panel-${one}`}
        >
          {t(`slidesApp.panel.${one}`)}
        </button>
      ))}
    </div>
  );
}

const KIND_ICONS: Record<string, ReactNode> = { text: <Type />, rect: <Square />, ellipse: <Circle />, line: <Minus />, path: <Shapes />, picture: <ImagePlus />, video: <Film />, passage: <BookOpen />, widget: <Timer /> };

/** A layer's name: a text's first words, else what it is. */
export function layerName(element: DeckElement, t: TFunction): string {
  const kind = (key: string) => groupText(t, "slidesApp.kind", key);
  if (element.kind === "text") return textBoxText(element.paragraphs).split("\n").find((line) => line.trim())?.slice(0, 40) || element.placeholder || kind("text");
  if (element.kind === "passage") return element.reference;
  if (element.kind === "widget") return element.options.label || t(`screens.widgetKinds.${element.widget}.name`);
  return kind(element.kind === "shape" ? (element.holds ?? element.shape) : element.kind);
}

/**
 * What's on the slide (issue #690), the top of the stack first: chosen from
 * here as on the slide, a group unfolding to its own; dragged to restack.
 */
export function LayersPanel({ slide, selection, editable, onSelect, onChange }: { slide: DeckSlide; selection: string[]; editable: boolean; onSelect: (ids: string[]) => void; onChange: (elements: DeckElement[]) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [over, setOver] = useState<string | null>(null);
  // The stack, top first: an element on its own, or a group's elements together where its top one is.
  const rows: { key: string; group?: string; elements: DeckElement[] }[] = [];
  for (const element of [...slide.elements].reverse()) {
    if (element.group) {
      const row = rows.find((one) => one.group === element.group);
      if (row) row.elements.push(element);
      else rows.push({ key: element.group, group: element.group, elements: [element] });
    } else rows.push({ key: element.id, elements: [element] });
  }
  const choose = (ids: string[], add: boolean) => onSelect(add ? [...new Set([...selection, ...ids])] : ids);
  /** A row put above another (its elements just over that row's), or at the bottom. */
  const restack = (moving: string, above: string | null) => {
    const row = rows.find((one) => one.key === moving);
    if (!row || moving === above) return;
    const ids = new Set(row.elements.map((element) => element.id));
    const rest = slide.elements.filter((element) => !ids.has(element.id));
    const kept = slide.elements.filter((element) => ids.has(element.id));
    const target = above ? rows.find((one) => one.key === above) : null;
    // Over the target's top element in the stack (the elements are bottom first).
    const at = target ? Math.max(...target.elements.map((element) => rest.indexOf(element))) + 1 : 0;
    onChange([...rest.slice(0, at), ...kept, ...rest.slice(at)]);
  };
  const dragProps = (key: string) =>
    editable
      ? {
          draggable: true,
          onDragStart: (event: DragEvent) => {
            event.dataTransfer.setData("application/x-oneverse-layer", key);
            event.dataTransfer.effectAllowed = "move";
          },
          onDragOver: (event: DragEvent) => {
            if (!event.dataTransfer.types.includes("application/x-oneverse-layer")) return;
            event.preventDefault();
            setOver(key);
          },
          onDragLeave: () => setOver((current) => (current === key ? null : current)),
          onDrop: (event: DragEvent) => {
            event.preventDefault();
            setOver(null);
            restack(event.dataTransfer.getData("application/x-oneverse-layer"), key);
          },
          onDragEnd: () => setOver(null),
        }
      : {};
  if (!slide.elements.length) return <p className="p-3 text-sm text-muted-foreground">{t("slidesApp.layers.empty")}</p>;
  const line = (element: DeckElement, depth: number) => (
    <button
      key={element.id}
      type="button"
      onClick={(event) => choose([element.id], event.shiftKey || event.metaKey || event.ctrlKey)}
      className={cn("flex h-8 w-full items-center gap-2 rounded-md pr-2 text-left text-sm hover:bg-muted [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground", selection.includes(element.id) && "bg-primary/10 font-medium")}
      style={{ paddingLeft: `${0.5 + depth * 1.25}rem` }}
      aria-pressed={selection.includes(element.id)}
      data-testid="layer"
      data-element-id={element.id}
    >
      {KIND_ICONS[element.kind === "shape" ? (element.holds ?? element.shape) : element.kind] ?? <Square />}
      <span className="min-w-0 flex-1 truncate">{layerName(element, t)}</span>
    </button>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2" data-testid="layers">
      <p className="px-1 pb-1 text-xs text-muted-foreground">{t("slidesApp.layers.hint")}</p>
      {rows.map((row) => {
        const ids = row.elements.map((element) => element.id);
        return (
          <div key={row.key} className={cn("flex items-start gap-0.5 rounded-md", over === row.key && "shadow-[0_-2px_0_0_var(--color-primary)]")} {...dragProps(row.key)} data-testid="layer-row">
            {editable ? <GripVertical className="mt-2 size-3.5 shrink-0 cursor-grab text-muted-foreground/60" aria-hidden /> : null}
            <div className="flex min-w-0 flex-1 flex-col">
              {row.group ? (
                <>
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => setOpen((current) => new Set(current.has(row.key) ? [...current].filter((one) => one !== row.key) : [...current, row.key]))}
                      className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted [&>svg]:size-3.5"
                      aria-expanded={open.has(row.key)}
                      aria-label={t("slidesApp.layers.unfold")}
                      data-testid="layer-group-fold"
                    >
                      {open.has(row.key) ? <ChevronDown /> : <ChevronRight />}
                    </button>
                    <button
                      type="button"
                      onClick={(event) => choose(ids, event.shiftKey || event.metaKey || event.ctrlKey)}
                      className={cn("flex h-8 min-w-0 flex-1 items-center rounded-md px-1 text-left text-sm hover:bg-muted", ids.every((id) => selection.includes(id)) && "bg-primary/10 font-medium")}
                      data-testid="layer-group"
                    >
                      <span className="truncate">{t("slidesApp.layers.group", { count: row.elements.length })}</span>
                    </button>
                  </div>
                  {open.has(row.key) ? row.elements.map((element) => line(element, 1)) : null}
                </>
              ) : (
                line(row.elements[0]!, 0)
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The deck's pictures and videos (issue #690), to put on the slide again;
 * a new one from a file, something of Media, or a free one found.
 */
export function MediaPanel({ files, onPlace, onUpload, onMedia, onFree }: { files: DeckFileView[]; onPlace: (file: DeckFileView) => void; onUpload: () => void; /** Opens Media (issue #910). */ onMedia: () => void; onFree: (() => void) | null }) {
  const { t } = useTranslation();
  const pictures = files.filter((file) => file.kind === "picture");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3" data-testid="media-panel">
      <div className="flex flex-col gap-1.5">
        <Button size="sm" variant="outline" onClick={onUpload} data-testid="media-upload">
          <ImagePlus />
          {t("slidesApp.media.upload")}
        </Button>
        <Button size="sm" variant="outline" onClick={onMedia} data-testid="media-from-library">
          <Library />
          {t("media.picker.button")}
        </Button>
        {onFree ? (
          <Button size="sm" variant="outline" onClick={onFree} data-testid="media-free">
            <Images />
            {t("slidesApp.freePictures")}
          </Button>
        ) : null}
      </div>
      <h3 className="text-xs font-semibold text-muted-foreground">{t("slidesApp.media.inDeck")}</h3>
      {pictures.length ? (
        <ul className="grid grid-cols-2 gap-2">
          {pictures.map((file) => (
            <li key={file.id}>
              <button type="button" onClick={() => onPlace(file)} className="block w-full overflow-hidden rounded-md border bg-muted outline-none hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-ring" title={file.filename} aria-label={t("slidesApp.media.place", { name: file.filename })} data-testid="media-file">
                <img src={file.url} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{t("slidesApp.media.none")}</p>
      )}
    </div>
  );
}

/** The deck's brand kit (issue #690): which one, its colours and fonts, its logos to put on the slide. */
export function BrandPanel({ brand, brands, editable, onChoose, onLogo }: { brand: DeckBrandView | null; brands: Brand[] | null; editable: boolean; onChoose: (brandId: string | null) => void; onLogo: (assetId: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3" data-testid="brand-panel">
      <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
        {t("slidesApp.brand")}
        <NativeSelect compact value={brand?.id ?? ""} disabled={!editable || !brands} onChange={(event) => onChoose(event.target.value || null)} data-testid="deck-brand">
          <option value="">{t("slidesApp.noBrand")}</option>
          {brand && !brands?.some((one) => one.id === brand.id) ? <option value={brand.id}>{brand.name}</option> : null}
          {(brands ?? []).map((one) => (
            <option key={one.id} value={one.id}>
              {one.name} · {one.owner.name}
            </option>
          ))}
        </NativeSelect>
      </label>
      {brand ? (
        <>
          {brand.colors.length ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold text-muted-foreground">{t("slidesApp.brandPanel.colors")}</h3>
              <ul className="flex flex-wrap gap-1.5">
                {brand.colors.map((color) => (
                  <li key={color.id} className="flex flex-col items-center gap-0.5 text-[0.625rem] text-muted-foreground">
                    <span className="size-7 rounded-full border" style={{ background: color.dark }} title={color.name} />
                    {color.name}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {Object.keys(brand.fonts).length ? (
            <section className="flex flex-col gap-1 text-sm">
              <h3 className="text-xs font-semibold text-muted-foreground">{t("slidesApp.brandPanel.fonts")}</h3>
              {(["heading", "body"] as const).map((role) => {
                const font = brand.fonts[role];
                return font ? (
                  <p key={role} className="flex justify-between gap-2">
                    <span className="text-muted-foreground">{t(`slidesApp.brandPanel.${role}`)}</span>
                    <span className="truncate">{"family" in font ? font.family : t("slidesApp.brandPanel.uploaded")}</span>
                  </p>
                ) : null;
              })}
            </section>
          ) : null}
          {brand.logos.length && editable ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold text-muted-foreground">{t("slidesApp.logo")}</h3>
              <ul className="grid grid-cols-2 gap-2">
                {brand.logos.map((logo) => (
                  <li key={logo.id}>
                    <button type="button" onClick={() => onLogo(logo.id)} className="flex h-16 w-full items-center justify-center rounded-md border bg-muted p-2 hover:ring-2 hover:ring-primary" aria-label={t(`brands.assetKinds.${logo.kind}`)} data-testid="brand-logo">
                      <img src={logo.url} alt="" className="max-h-full max-w-full object-contain" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">{t("slidesApp.brandPanel.none")}</p>
      )}
    </div>
  );
}
