import { ApiError, deckSlideName, newDeckSlide, type DeckDetail, type DeckDocument, type DeckLeftOut, type DeckSlide } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, FileUp, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { SlideList } from "#/components/slide-list";
import { SlidePanel, titleBox } from "#/components/slide-panel";
import { apiClient } from "#/lib/api-client";

/** A deck (issue #646): its slides down the side, the one chosen big, what's on it beside. */
export const Route = createFileRoute("/_protected/decks/$deckId")({
  component: DeckPage,
});

/** How long after the last change a save goes out. */
const SAVE_AFTER_MS = 600;
/** How often a deck being imported is read again. */
const IMPORT_POLL_MS = 1500;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function DeckPage() {
  const { deckId } = Route.useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [deck, setDeck] = useState<DeckDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<DeckDocument | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [importing, setImporting] = useState(false);
  // The document as last changed here, and whether it's changed since it was sent.
  const latest = useRef<DeckDocument | null>(null);
  const changedSince = useRef(false);
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pictureInput = useRef<HTMLInputElement>(null);

  const opened = useCallback((next: DeckDetail) => {
    setDeck(next);
    setDoc(next.document);
    latest.current = next.document;
    changedSince.current = false;
    setDirty(false);
    setSelected((current) => (current && next.document.slides.some((slide) => slide.id === current) ? current : (next.document.slides[0]?.id ?? null)));
  }, []);

  useEffect(() => {
    apiClient
      .getDeck(deckId)
      .then(opened)
      .catch((err: unknown) => setError(err instanceof ApiError && err.status === 404 ? t("slidesApp.notFound") : message(err)));
  }, [deckId, opened, t]);

  const save = useCallback(async () => {
    if (inFlight.current || !latest.current) return;
    inFlight.current = true;
    changedSince.current = false;
    setSaving(true);
    try {
      const saved = await apiClient.updateDeck(deckId, { document: latest.current });
      if (changedSince.current) {
        // Changed while it was saving: the next save goes from the revision just saved.
        latest.current = { ...latest.current, revision: saved.document.revision };
        setDeck({ ...saved, document: latest.current });
      } else {
        latest.current = saved.document;
        setDeck(saved);
        setDoc(saved.document);
        setDirty(false);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "DECK_CHANGED") {
        toast(t("slidesApp.changed"));
        opened(await apiClient.getDeck(deckId));
      } else {
        toast.error(message(err));
      }
    } finally {
      inFlight.current = false;
      setSaving(false);
      if (changedSince.current) void save();
    }
  }, [deckId, opened, t]);

  /** A change to the document: shown at once, saved a moment after the last one. */
  const change = useCallback(
    (edit: (document: DeckDocument) => DeckDocument) => {
      if (!latest.current) return;
      const next = edit(latest.current);
      latest.current = next;
      changedSince.current = true;
      setDoc(next);
      setDirty(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    [save],
  );
  const changeSlide = useCallback((slideId: string, edit: (slide: DeckSlide) => DeckSlide) => change((document) => ({ ...document, slides: document.slides.map((slide) => (slide.id === slideId ? edit(slide) : slide)) })), [change]);

  // Unsaved changes go out when the page is left.
  useEffect(
    () => () => {
      if (timer.current && changedSince.current) {
        clearTimeout(timer.current);
        void save();
      }
    },
    [save],
  );

  // A PDF being made into slides: read again until it's done, then shown (unless changed here meanwhile).
  const importState = deck?.importing?.state;
  useEffect(() => {
    if (!importState || importState === "failed" || importState === "done") return;
    const poll = setInterval(() => {
      apiClient
        .getDeck(deckId)
        .then((next) => {
          if (next.importing?.state === importState && next.importing.done === deck?.importing?.done) return;
          if (changedSince.current || inFlight.current) setDeck((current) => (current ? { ...current, importing: next.importing } : next));
          else opened(next);
        })
        .catch(() => undefined);
    }, IMPORT_POLL_MS);
    return () => clearInterval(poll);
  }, [deckId, importState, deck?.importing?.done, opened]);

  const addSlide = (slide: DeckSlide) => {
    change((document) => {
      const at = document.slides.findIndex((one) => one.id === selected);
      const slides = [...document.slides];
      slides.splice(at < 0 ? slides.length : at + 1, 0, slide);
      return { ...document, slides };
    });
    setSelected(slide.id);
  };

  const addPicture = async (file: File, slideId?: string) => {
    try {
      const picture = await apiClient.uploadDeckFile(deckId, "picture", file, file.name);
      setDeck((current) => (current ? { ...current, files: [...current.files, picture] } : current));
      const background = { color: "#000000", file: picture.id, kind: "picture" as const, fit: "cover" as const };
      if (slideId) changeSlide(slideId, (slide) => ({ ...slide, background: { ...slide.background, file: picture.id, kind: "picture" } }));
      else addSlide(newDeckSlide({ background }));
    } catch (err) {
      toast.error(message(err));
    }
  };

  const importFile = async (file: File) => {
    // Its slides go at the end, on the server: what's changed here is saved first.
    if (timer.current) clearTimeout(timer.current);
    if (changedSince.current) await save();
    setImporting(true);
    try {
      setDeck(await apiClient.importIntoDeck(deckId, file, file.name));
    } catch (err) {
      toast.error(message(err));
    } finally {
      setImporting(false);
    }
  };

  const rename = async (name: string) => {
    if (!deck || !name.trim() || name.trim() === deck.name) return;
    try {
      const saved = await apiClient.updateDeck(deckId, { name: name.trim() });
      setDeck((current) => (current ? { ...current, name: saved.name } : saved));
    } catch (err) {
      toast.error(message(err));
    }
  };

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <FieldError>{error}</FieldError>
        <Link to="/decks" className="mt-4 inline-block text-sm text-primary hover:underline">
          {t("slidesApp.allDecks")}
        </Link>
      </main>
    );
  }
  if (!deck || !doc) {
    return (
      <main className="flex justify-center py-10">
        <Spinner label={t("common.loading")} />
      </main>
    );
  }
  const slide = doc.slides.find((one) => one.id === selected) ?? null;
  const index = slide ? doc.slides.indexOf(slide) : -1;
  const editable = deck.canEdit;
  const look = { files: deck.files };

  return (
    <main className="flex h-[calc(100dvh-3.5rem)] flex-col">
      {/* The deck's bar: back, its name, whether it's saved, what can be added. */}
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <Button variant="ghost" size="icon" render={<Link to="/decks" />} aria-label={t("slidesApp.allDecks")} title={t("slidesApp.allDecks")}>
          <ArrowLeft />
        </Button>
        <Input key={deck.name} defaultValue={deck.name} disabled={!editable} onBlur={(event) => void rename(event.target.value)} onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()} className="h-8 max-w-xs font-medium" aria-label={t("slidesApp.name")} data-testid="deck-name" />
        <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="deck-saved" data-state={saving || dirty ? "saving" : "saved"}>
          {editable ? (
            saving || dirty ? (
              t("slidesApp.saving")
            ) : (
              <>
                <Check className="size-3.5" />
                {t("slidesApp.saved")}
              </>
            )
          ) : (
            t("slidesApp.readOnly")
          )}
        </span>
        <span className="flex-1" />
        {editable ? (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button size="sm" data-testid="add-slide" />}>
                <Plus />
                {t("slidesApp.addSlide")}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => addSlide(newDeckSlide())} data-testid="add-blank-slide">
                  {t("slidesApp.blankSlide")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => addSlide(newDeckSlide({ elements: [titleBox(doc.size, t("slidesApp.titlePlaceholder"))] }))} data-testid="add-title-slide">
                  {t("slidesApp.titleSlide")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => pictureInput.current?.click()} data-testid="add-picture-slide">
                  {t("slidesApp.pictureSlide")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {/* Outside the menu, which closes as it opens the picker. */}
            <input
              ref={pictureInput}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void addPicture(file);
              }}
              data-testid="add-picture-slide-file"
            />
            <Button size="sm" variant="outline" render={<label />} disabled={importing || (!!deck.importing && deck.importing.state !== "failed" && deck.importing.state !== "done")}>
              {importing ? <Spinner /> : <FileUp />}
              {t("slidesApp.importFile")}
              <input
                type="file"
                accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,.pptx,.ppsx,.potx"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void importFile(file);
                }}
                data-testid="deck-import-file"
              />
            </Button>
            <ConfirmButton
              label={t("slidesApp.deleteDeck")}
              confirmLabel={t("slidesApp.delete")}
              busyLabel={t("slidesApp.delete")}
              cancelLabel={t("common.cancel")}
              onConfirm={async () => {
                await apiClient.deleteDeck(deckId);
                await navigate({ to: "/decks" });
              }}
            />
          </>
        ) : null}
      </div>
      {deck.importing ? (
        <ImportLine
          importing={deck.importing}
          onClose={() => {
            setDeck((current) => (current ? { ...current, importing: null } : current));
            apiClient.closeDeckImport(deckId).catch(() => undefined);
          }}
        />
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-[9rem_1fr] md:grid-cols-[12rem_1fr] lg:grid-cols-[13rem_1fr_20rem]">
        <SlideList
          document={doc}
          files={deck.files}
          selected={selected}
          editable={editable}
          onSelect={setSelected}
          onChange={change}
        />
        <section className="flex min-w-0 flex-col items-center justify-center gap-3 overflow-auto bg-muted/40 p-4 md:p-8">
          {slide ? (
            <>
              <div className="relative w-full max-w-5xl overflow-hidden rounded-md bg-black shadow-lg" style={{ aspectRatio: `${doc.size.width} / ${doc.size.height}` }} data-testid="deck-stage">
                <DeckSlideView deck={doc} slide={slide} look={look} />
              </div>
              <p className="text-xs text-muted-foreground">
                {t("slidesApp.slide", { n: index + 1 })} · {deckSlideName(slide, t("slidesApp.slide", { n: index + 1 }))}
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">{t("slidesApp.noSlides")}</p>
          )}
        </section>
        {slide ? (
          <SlidePanel
            key={slide.id}
            slide={slide}
            size={doc.size}
            editable={editable}
            onChange={(edit) => changeSlide(slide.id, edit)}
            onPicture={(file) => void addPicture(file, slide.id)}
            className="col-span-2 border-t lg:col-span-1 lg:border-t-0 lg:border-l"
          />
        ) : null}
      </div>
    </main>
  );
}

/** How far a file got on its way into slides; then how many came in and what didn't, or why it failed. */
function ImportLine({ importing, onClose }: { importing: NonNullable<DeckDetail["importing"]>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { name, done, pages, state, error, leftOut } = importing;
  const finished = state === "done" || state === "failed";
  const missing = leftOutList(leftOut, t);
  return (
    <div className={state === "failed" ? "flex items-start gap-2 border-b bg-destructive/10 px-4 py-2 text-sm text-destructive" : "flex items-start gap-2 border-b bg-accent px-4 py-2 text-sm text-accent-foreground"} data-testid="deck-importing" data-state={state}>
      {finished ? null : <Spinner />}
      <div className="min-w-0 flex-1">
        <p>{state === "failed" ? t("slidesApp.importFailed", { name, error: error ?? "" }) : state === "done" ? t("slidesApp.importDone", { name, count: done }) : state === "waiting" ? t("slidesApp.importWaiting", { name }) : t("slidesApp.importWorking", { name, done, pages })}</p>
        {state === "done" && missing.left.length ? <p data-testid="deck-import-left-out">{t("slidesApp.importLeftOut", { list: new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(missing.left) })}</p> : null}
        {state === "done" && missing.boxes ? <p>{t("slidesApp.importBoxes", { count: missing.boxes })}</p> : null}
      </div>
      {finished ? (
        <Button size="icon" variant="ghost" className="-my-1.5 size-8" aria-label={t("slidesApp.closeImport")} onClick={onClose} data-testid="deck-import-close">
          <X />
        </Button>
      ) : null}
    </div>
  );
}

/** What an import left out, worded: each kind counted, and the shapes drawn as their box apart. */
function leftOutList(leftOut: DeckLeftOut | undefined, t: (key: string, options: { count: number }) => string) {
  const kinds = [
    ["charts", "slidesApp.leftOutCharts"],
    ["media", "slidesApp.leftOutMedia"],
    ["pictures", "slidesApp.leftOutPictures"],
    ["elements", "slidesApp.leftOutElements"],
    ["text", "slidesApp.leftOutText"],
  ] as const;
  return { left: kinds.filter(([kind]) => leftOut?.[kind]).map(([kind, key]) => t(key, { count: leftOut![kind]! })), boxes: leftOut?.shapes ?? 0 };
}
