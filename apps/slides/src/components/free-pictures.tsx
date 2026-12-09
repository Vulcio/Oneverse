import type { DeckFreePictureAdded, FreePicture, FreePictureProvider, FreePictureProviders } from "@oneverse/core";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { cn } from "@oneverse/ui/lib/utils";
import { apiClient } from "#/lib/api-client";

const NAMES: Record<FreePictureProvider, string> = { pexels: "Pexels", pixabay: "Pixabay" };

/**
 * Free pictures (issue #648): Pexels and Pixabay searched, whichever the
 * server has a key for. A picture chosen is kept with the deck and put on
 * the slide with who took it - or, with "Fill the slide", behind everything,
 * covering it.
 */
export function FreePicturesDialog({ deckId, providers, open, onOpenChange, onPick }: { deckId: string; providers: FreePictureProviders; open: boolean; onOpenChange: (open: boolean) => void; onPick: (added: DeckFreePictureAdded, picture: FreePicture, fill: boolean) => void }) {
  const { t } = useTranslation();
  const offered = (Object.keys(NAMES) as FreePictureProvider[]).filter((one) => providers[one]);
  const [provider, setProvider] = useState<FreePictureProvider>(offered[0] ?? "pexels");
  const [query, setQuery] = useState("");
  const [orientation, setOrientation] = useState<"" | "landscape" | "portrait" | "square">("landscape");
  const [fill, setFill] = useState(false);
  const [results, setResults] = useState<{ pictures: FreePicture[]; more: boolean; page: number; asked: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asking = useRef(0);

  const search = async (page = 1) => {
    const q = query.trim();
    if (!q) return;
    const ask = ++asking.current;
    setBusy(true);
    setError(null);
    try {
      const found = await apiClient.searchFreePictures({ q, provider, page, ...(orientation ? { orientation } : {}) });
      if (ask !== asking.current) return;
      setResults((current) => ({ pictures: page > 1 && current ? [...current.pictures, ...found.pictures] : found.pictures, more: found.more, page, asked: q }));
    } catch (err) {
      if (ask === asking.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (ask === asking.current) setBusy(false);
    }
  };

  // Another provider or shape: the same words asked again.
  useEffect(() => {
    if (results) void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, orientation]);

  const pick = async (picture: FreePicture) => {
    setAdding(picture.id);
    setError(null);
    try {
      onPick(await apiClient.addDeckFreePicture(deckId, picture.provider, picture.id), picture, fill);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-4xl" data-testid="free-pictures">
        <DialogHeader>
          <DialogTitle>{t("slidesApp.freePictures")}</DialogTitle>
          <DialogDescription>{t("slidesApp.freePicturesHint")}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("slidesApp.freePicturesSearch")} aria-label={t("slidesApp.freePicturesSearch")} className="pl-8" maxLength={100} data-testid="free-pictures-query" />
          </div>
          {offered.length > 1 ? (
            <div className="flex rounded-md border p-0.5" role="radiogroup" aria-label={t("slidesApp.freePicturesFrom")}>
              {offered.map((one) => (
                <button
                  key={one}
                  type="button"
                  role="radio"
                  aria-checked={provider === one}
                  className={cn("rounded px-2.5 py-1 text-sm", provider === one ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                  onClick={() => setProvider(one)}
                  data-testid={`free-pictures-provider-${one}`}
                >
                  {NAMES[one]}
                </button>
              ))}
            </div>
          ) : null}
          <NativeSelect compact value={orientation} onChange={(event) => setOrientation(event.target.value as typeof orientation)} aria-label={t("slidesApp.freePicturesShape")} data-testid="free-pictures-orientation">
            <option value="">{t("slidesApp.shapeAny")}</option>
            <option value="landscape">{t("slidesApp.shapeLandscape")}</option>
            <option value="portrait">{t("slidesApp.shapePortrait")}</option>
            {provider === "pexels" ? <option value="square">{t("slidesApp.shapeSquare")}</option> : null}
          </NativeSelect>
          <Button type="submit" size="sm" disabled={busy || !query.trim()} data-testid="free-pictures-search">
            {t("slidesApp.freePicturesGo")}
          </Button>
        </form>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={fill} onChange={(event) => setFill(event.target.checked)} data-testid="free-pictures-fill" />
          {t("slidesApp.freePicturesFill")}
        </label>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="min-h-48 flex-1 overflow-y-auto">
          {results && !results.pictures.length && !busy ? <p className="py-10 text-center text-sm text-muted-foreground">{t("slidesApp.freePicturesNone", { query: results.asked })}</p> : null}
          {!results && !busy ? <p className="py-10 text-center text-sm text-muted-foreground">{t("slidesApp.freePicturesStart")}</p> : null}
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {results?.pictures.map((picture) => (
              <li key={`${picture.provider}-${picture.id}`}>
                <button
                  type="button"
                  className="group relative block aspect-[4/3] w-full overflow-hidden rounded-md bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
                  disabled={!!adding}
                  onClick={() => void pick(picture)}
                  title={picture.alt || picture.author}
                  data-testid="free-picture"
                  data-picture-id={picture.id}
                >
                  <img src={picture.thumbUrl} alt={picture.alt} loading="lazy" className="size-full object-cover transition-transform group-hover:scale-105" />
                  <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2 pt-4 pb-1 text-left text-xs text-white">{picture.author}</span>
                  {adding === picture.id ? (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                      <Spinner />
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          {busy ? (
            <div className="flex justify-center py-6">
              <Spinner label={t("common.loading")} />
            </div>
          ) : null}
          {results?.more && !busy ? (
            <div className="flex justify-center py-4">
              <Button variant="outline" size="sm" onClick={() => void search(results.page + 1)} data-testid="free-pictures-more">
                {t("slidesApp.freePicturesMore")}
              </Button>
            </div>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">{t("slidesApp.freePicturesCredit", { name: NAMES[provider] })}</p>
      </DialogContent>
    </Dialog>
  );
}
