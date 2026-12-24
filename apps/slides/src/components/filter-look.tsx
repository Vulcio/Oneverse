import { PICTURE_FILTERS, readPictureFilter, type DeckFileView, type DeckFilter } from "@oneverse/core";
import { DeckScale, FilteredMedia } from "@oneverse/screen/components/filtered-media";
import { ShaderControls } from "@oneverse/screen/components/shader-controls";
import { useFilterSource } from "@oneverse/screen/lib/picture-filter";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { Upload } from "lucide-react";
import { createContext, useContext, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { groupText } from "@oneverse/ui/lib/texts";

/** The deck's files, and what adds a filter of one's own to them. */
export const FilterFiles = createContext<{ files: DeckFileView[]; onUpload: (file: File) => Promise<DeckFileView | null> }>({ files: [], onUpload: async () => null });

/** A tile's size, in its own units: a filter's pattern is sized against the box, so it shows as it will on the slide. */
const TILE = { w: 96, h: 60 };

/**
 * A picture's or a video's filter (issue #327): none, a built-in one or one
 * of the deck's own, each shown on the picture itself, and the chosen one's
 * controls.
 */
export function FilterLook({ filter, picture, video, onChange }: { filter: DeckFilter | undefined; /** The file of the picture chosen; a video's isn't played in each tile. */ picture: string | null; video: boolean; onChange: (filter: DeckFilter | undefined, field?: string) => void }) {
  const { t } = useTranslation();
  const { files, onUpload } = useContext(FilterFiles);
  const [adding, setAdding] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const source = useFilterSource(filter, files);
  const read = useMemo(() => (typeof source === "string" ? readPictureFilter(source) : null), [source]);
  // The halftone's ink prints nothing while the picture keeps its colours.
  const inputs = read && !("error" in read) ? read.inputs.filter((input) => !(filter?.builtIn === "halftone" && input.name === "ink" && filter.values.original !== false)) : null;
  const url = picture ? files.find((file) => file.id === picture)?.url : undefined;
  const choices: { key: string; name: string; filter: DeckFilter | undefined }[] = [
    { key: "none", name: t("slidesApp.filters.none"), filter: undefined },
    ...PICTURE_FILTERS.map(({ id }) => ({ key: id, name: groupText(t, "slidesApp.filters.names", id), filter: { builtIn: id, values: {} } })),
    ...files.filter((file) => file.kind === "shader").map((file) => ({ key: file.id, name: file.filename.replace(/\.[^.]+$/, ""), filter: { file: file.id, values: {} } })),
  ];
  const chosen = filter?.builtIn ?? filter?.file ?? "none";
  return (
    <section className="flex flex-col gap-2" data-testid="filter-look">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t("slidesApp.filters.title")}</h3>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t("slidesApp.filters.title")}>
        {choices.map((one) => (
          <button
            key={one.key}
            type="button"
            aria-pressed={chosen === one.key}
            onClick={() => chosen !== one.key && onChange(one.filter)}
            className={cn("flex min-w-0 flex-col gap-1 rounded-lg border p-1 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", chosen === one.key ? "border-primary bg-primary/10 ring-1 ring-primary" : "bg-background hover:border-primary/60")}
            data-testid="filter-choice"
            data-value={one.key}
          >
            {url ? (
              <span className="relative block overflow-hidden rounded-md bg-muted" style={{ aspectRatio: `${TILE.w} / ${TILE.h}` }} aria-hidden>
                <DeckScale.Provider value={2}>
                  {one.filter ? (
                    <FilteredMedia url={url} video={false} filter={one.filter} files={files} box={TILE} fit="cover">
                      {() => <img src={url} alt="" className="size-full object-cover" />}
                    </FilteredMedia>
                  ) : (
                    <img src={url} alt="" className="size-full object-cover" draggable={false} />
                  )}
                </DeckScale.Provider>
              </span>
            ) : null}
            <span className="truncate px-0.5 text-[11px] leading-tight font-medium" title={one.name}>
              {one.name}
            </span>
          </button>
        ))}
      </div>
      {filter && inputs ? (
        <div className="flex flex-col gap-2" data-testid="filter-controls">
          <ShaderControls inputs={inputs} values={filter.values} onChange={(values, changed) => onChange({ ...filter, values }, changed ? `filter-${changed}` : undefined)} ownLabel={(input) => (filter.builtIn ? t(`slidesApp.filters.inputs.${input.name}`, { defaultValue: input.label ?? input.name }) : (input.label ?? input.name))} testId="filter-control" />
        </div>
      ) : filter ? (
        <p className="text-xs text-muted-foreground" role="status">
          {source === undefined ? t("slidesApp.filters.loading") : read && "error" in read ? read.error : t("slidesApp.filters.gone")}
        </p>
      ) : null}
      {video && filter ? <p className="text-xs text-muted-foreground">{t("slidesApp.filters.video")}</p> : null}
      <Button size="sm" variant="ghost" className="justify-start" disabled={adding} title={t("slidesApp.filters.hint")} onClick={() => input.current?.click()} data-testid="filter-upload">
        <Upload />
        {t("slidesApp.filters.upload")}
      </Button>
      <input
        ref={input}
        type="file"
        accept=".fs,.frag,.glsl,.isf"
        className="hidden"
        data-testid="filter-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setAdding(true);
          void onUpload(file)
            .then((added) => added && onChange({ file: added.id, values: {} }))
            .finally(() => setAdding(false));
        }}
      />
    </section>
  );
}
