import { taskStarted } from "@oneverse/app/background-tasks";
import { ApiError, HTML_DECK_LIMITS, deckFixContrast, deckHtmlElement, deckTextContrast, deckAlign, deckArrange, deckColor, deckDistribute, deckGroup, deckPictureForCrop, deckUngroup, deckElementFromMedia, deckFillHolder, deckFitSlides, deckAddSection, deckInsertSlides, deckJoinTopic, deckMarkLeftOut, deckReplaceFont, deckSlideSection, type DeckAlign, mergeDeckDocuments, type MergedIn, deckCopies, deckSlideName, deckPassageKey, deckTidyAnimations, deckQuizSlide, deckTemplateLook, type DeckQuizzes, type QuizDetail, type DeckTransition, type DeckWidgetKind, generateId, ID_PREFIXES, isCodeNotLoaded, newDeckSlide, type Brand, type DeckDetail, type DeckDocument, type DeckElement, type DeckFileView, type DeckLeftOutPlace, type DeckFreePictureAdded, type DeckPassages, type DeckSlide, type FreePictureProviders, type MediaItem } from "@oneverse/core";
import type { Editor } from "@tiptap/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, CodeXml, ListChecks, Video, SquarePlay, Ratio, Check, Contrast, Download, FileDown, Printer, Play, Circle, Ellipsis, FileUp, GalleryVerticalEnd, History as HistoryIcon, ImagePlus, Images, Layers, LayoutGrid, LayoutTemplate, Library, Map as MapIcon, Minus, MoveRight, NotebookText, Palette, Plus, RectangleHorizontal, Redo2, Share2, Square, Stamp, Timer, Trash2, Type, Undo2, Volume2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useDeckLook } from "@oneverse/screen/lib/deck-brand";
import { Button } from "@oneverse/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Textarea } from "@oneverse/ui/components/textarea";
import { cn } from "@oneverse/ui/lib/utils";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { DeckPrint } from "#/components/deck-print";
import { downloadDeckAsPptx } from "#/lib/export-pptx";
import { DeleteDecksDialog } from "#/components/deck-actions";
import { DeckShareDialog } from "#/components/deck-share-dialog";
import { DeckTextEditor } from "#/components/deck-text-editor";
import { ElementPanel } from "#/components/element-panel";
import { FreePicturesDialog } from "#/components/free-pictures";
import { MediaDialog } from "#/components/media-dialog";
import { PassageDialog, type PassageInserted } from "#/components/passage-dialog";
import { newWidget, WIDGET_ICONS } from "#/lib/widgets";
import { YouTubeDialog, type YouTubeChosen } from "#/components/youtube-dialog";
import { DeckHistoryDialog } from "#/components/deck-history";
import { DeckPlayer } from "#/components/deck-player";
import { HtmlToSlides } from "#/components/html-to-slides";
import { CheckPanel, trialName, withFontTrial, type FontTrial } from "#/components/check-panel";
import { ImportNotice } from "#/components/import-summary";
import { deckChecks, settleChecks, unsettleChecks, useSettledChecks } from "#/lib/deck-check";
import { ContrastCheck, ContrastNotice, deckContrastIssues, usePictureSampler } from "#/components/contrast-check";
import { SlideCanvas } from "#/components/slide-canvas";
import { AnimatePanel, AnimationPreview, animationBadges, type DeckPreview } from "#/components/animate-panel";
import { CalendarsContext } from "@oneverse/planning/calendars";
import { useDeckCalendars } from "#/lib/calendars";
import { SlideList } from "#/components/slide-list";
import { CanvasEditor, newOverview } from "#/components/canvas-editor";
import { SlideGrid } from "#/components/slide-grid";
import { BrandPanel, EditorPanel, LayersPanel, MediaPanel, PanelModeSwitch, usePanelMode } from "#/components/editor-panels";
import type { RailItem } from "@oneverse/app/components/app-rail";
import { Rail } from "#/components/rail";
import { SlideSizeDialog } from "#/components/slide-size";
import { TemplateChooser, TemplatePicker } from "#/components/template-picker";
import { FilterFiles } from "#/components/filter-look";
import { SlidePanel, titleBox } from "#/components/slide-panel";
import { QuizDialog } from "#/components/quiz-dialog";
import { NotSaved, SaveDialogs } from "#/components/save-dialogs";
import { apiClient } from "#/lib/api-client";
import { IMPORT_ACCEPT } from "#/lib/import-file";
import { useDocumentSaver, type DocumentSaving } from "#/lib/use-document-saver";

/** A deck (issue #646): its slides down the side, the one chosen big, what's on it beside. */
export const Route = createFileRoute("/_protected/decks/$deckId")({
  component: DeckPage,
});

/** How a deck's document is saved. */
const DECK_SAVING: DocumentSaving<DeckDocument, DeckDetail> = {
  send: (id, document) => apiClient.updateDeck(id, { document }),
  read: (id) => apiClient.getDeck(id),
  merge: mergeDeckDocuments,
  changedCode: "DECK_CHANGED",
};
/** How often a deck being imported is read again. */
const IMPORT_POLL_MS = 1500;
/** Changes to the same field this close together are undone as one. */
const FIELD_PAUSE_MS = 1500;
/** How many changes can be undone. */
const HISTORY = 200;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A document to go back or forward to, and how many of others' changes it already had (`mergedIn`). */
interface Undoable {
  document: DeckDocument;
  merges: number;
}

/** The editor's left panels (issue #690), each one a rail item. */
type EditorPanelKind = "slides" | "layers" | "layouts" | "media" | "brand";

function DeckPage() {
  const { deckId } = Route.useParams();
  const { session } = Route.useRouteContext();
  // The left panel shown (none: the stage wider), one slide or the whole deck, and the right panel's mode.
  const [panel, setPanel] = useState<EditorPanelKind | null>("slides");
  const [view, setView] = useState<"single" | "grid" | "canvas">("single");
  // The right panel's tab (issue #652): Design, or Animate; and what Animate plays on the stage.
  const [tab, setTab] = useState<"design" | "animate">("design");
  const [preview, setPreview] = useState<DeckPreview | null>(null);
  const mode = usePanelMode();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [deck, setDeck] = useState<DeckDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<DeckDocument | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  /** What to check (issue #685): its panel in the right one's place, a font being tried on the slides, the import's line put away. */
  const [checking, setChecking] = useState(false);
  const [trial, setTrial] = useState<FontTrial | null>(null);
  const [noticeClosed, setNoticeClosed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [contrastOpen, setContrastOpen] = useState(false);
  const [sizeOpen, setSizeOpen] = useState(false);
  /** What's chosen once another slide shows (a text gone to from Check contrast). */
  const chooseOnSlide = useRef<string[] | null>(null);
  // The document as last changed here.
  const latest = useRef<DeckDocument | null>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const elementPicture = useRef<HTMLInputElement>(null);
  const elementSound = useRef<HTMLInputElement>(null);
  const elementHtml = useRef<HTMLInputElement>(null);
  const holderInput = useRef<HTMLInputElement>(null);
  // The template's place a picture or video is being chosen for (issue #680).
  const filling = useRef<string | null>(null);
  const [freeFor, setFreeFor] = useState<string | null>(null);
  // A YouTube video being chosen (issue #688): for the slide (true), or for a template's video place (its id).
  /** Media open (issue #910): for a holder, or to put something on the slide. */
  const [mediaFor, setMediaFor] = useState<string | true | null>(null);
  const [youtubeFor, setYouTubeFor] = useState<string | true | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [deleting, setDeleting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [removing, setRemoving] = useState(false);
  /** Its saves (issue #1049). */
  const [historyOpen, setHistoryOpen] = useState(false);
  // What can be undone and redone (issue #648): whole documents, a drag or a field's typing as one step.
  const past = useRef<Undoable[]>([]);
  const future = useRef<Undoable[]>([]);
  // What others saved meanwhile (issue #776), put in a step made before it when it's gone back to.
  const mergedIn = useRef<MergedIn<DeckDocument>[]>([]);
  const lastGesture = useRef<{ key: string; at: number } | null>(null);
  const [history, setHistory] = useState({ undo: false, redo: false });
  // What's chosen on the slide, the text box being typed into and its editor.
  const [selection, setSelection] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [textEditor, setTextEditor] = useState<Editor | null>(null);
  const clipboard = useRef<{ slideId: string; elements: DeckElement[] } | null>(null);
  // The brand kits they can give the deck (their teams' and organisations').
  const [brands, setBrands] = useState<Brand[] | null>(null);
  // The free picture providers this server can search (issue #648), and whether their dialog is open.
  const [freeProviders, setFreeProviders] = useState<FreePictureProviders | null>(null);
  const [freePictures, setFreePictures] = useState(false);
  // Its Bible passages' verses (issue #648), as it was opened and as passages are put in; and whether their dialog is open.
  const [passages, setPassages] = useState<DeckPassages>({});
  const [passageDialog, setPassageDialog] = useState(false);
  // Its Quiz slides' quizzes (issue #649), as it was opened and as they're put in; and whether their dialog is open (for a new slide, or the chosen one's).
  const [quizzes, setQuizzes] = useState<DeckQuizzes>({});
  const [quizDialog, setQuizDialog] = useState<"new" | "change" | null>(null);
  // The deck played full screen (issue #679).
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    apiClient
      .freePictureProviders()
      .then(setFreeProviders)
      .catch(() => setFreeProviders(null));
  }, []);
  useEffect(() => {
    apiClient
      .listBrands()
      .then(setBrands)
      .catch(() => setBrands([]));
  }, []);

  // Its calendars' events (issue #650), read as each is set up.
  const { calendars, here: calendarsHere, opened: calendarsOpened, startWith: startCalendar } = useDeckCalendars(doc, !!deck?.canEdit);

  const forgetHistory = useCallback(() => {
    past.current = [];
    future.current = [];
    mergedIn.current = [];
    lastGesture.current = null;
    setHistory({ undo: false, redo: false });
  }, []);
  const show = useCallback((document: DeckDocument, next: DeckDetail) => {
    setDeck({ ...next, document });
    if (next.passages) setPassages(next.passages);
    if (next.quizzes) setQuizzes(next.quizzes);
    calendarsOpened(next.calendars);
    setDoc(document);
    latest.current = document;
    setSelected((current) => (current && document.slides.some((slide) => slide.id === current) ? current : (document.slides[0]?.id ?? null)));
  }, [calendarsOpened]);

  const saves = useDocumentSaver(deckId, DECK_SAVING, (document, saved, merged) => {
    if (!merged) {
      setDeck({ ...saved, document });
      setDoc(document);
      latest.current = document;
      return;
    }
    show(document, saved);
    // Going back over what was asked could undo theirs: the steps start again from here.
    if (merged.asked) forgetHistory();
    else mergedIn.current.push(merged);
  });
  const { saver } = saves;

  const opened = useCallback(
    (next: DeckDetail) => {
      saver.current?.open(next.document);
      forgetHistory();
      show(next.document, next);
    },
    [forgetHistory, saver, show],
  );

  useEffect(() => {
    apiClient
      .getDeck(deckId)
      .then(opened)
      .catch((err: unknown) => setError(err instanceof ApiError && err.status === 404 ? t("slidesApp.notFound") : message(err)));
  }, [deckId, opened, t]);

  /** The document shown and saved a moment after the last change. */
  const commit = useCallback(
    (next: DeckDocument) => {
      latest.current = next;
      setDoc(next);
      saver.current?.change(next);
    },
    [saver],
  );

  /**
   * A change to the document: shown at once, saved a moment after the last
   * one, and kept to be undone - a `gesture` (a drag, typing in a field or a
   * text box) as one step.
   */
  const change = useCallback(
    (edit: (document: DeckDocument) => DeckDocument, gesture?: string) => {
      const previous = latest.current;
      if (!previous) return;
      const next = edit(previous);
      if (next === previous) return;
      const now = Date.now();
      const last = lastGesture.current;
      const same = !!gesture && last?.key === gesture && (gesture.startsWith("drag-") || now - last.at < FIELD_PAUSE_MS);
      if (!same) {
        past.current = [...past.current.slice(1 - HISTORY), { document: previous, merges: mergedIn.current.length }];
        future.current = [];
        setHistory({ undo: true, redo: false });
      }
      lastGesture.current = gesture ? { key: gesture, at: now } : null;
      commit(next);
    },
    [commit],
  );
  const changeSlide = useCallback((slideId: string, edit: (slide: DeckSlide) => DeckSlide, gesture?: string) => change((document) => ({ ...document, slides: document.slides.map((slide) => (slide.id === slideId ? edit(slide) : slide)) }), gesture), [change]);

  /** Back a step, or forward again; the revision saved last is kept, so the next save goes from it. */
  const step = useCallback(
    (back: boolean) => {
      const from = back ? past.current : future.current;
      const to = back ? future.current : past.current;
      const undoable = from.at(-1);
      if (!undoable || !latest.current) return;
      from.pop();
      to.push({ document: latest.current, merges: mergedIn.current.length });
      // What others changed since stays: only what was done here is undone.
      const target = mergedIn.current.slice(undoable.merges).reduce((document, { base, theirs }) => mergeDeckDocuments({ base, mine: document, theirs }, "theirs").document, undoable.document);
      lastGesture.current = null;
      setHistory({ undo: past.current.length > 0, redo: future.current.length > 0 });
      setEditing(null);
      // The slide changed shows, if it's still there.
      // By what it holds: a save's answer gives the same slides as new objects.
      const now = new Map(latest.current.slides.map((one) => [one.id, one]));
      const changed = target.slides.find((one) => {
        const was = now.get(one.id);
        return was !== one && JSON.stringify(was) !== JSON.stringify(one);
      });
      commit({ ...target, revision: latest.current.revision });
      if (changed) setSelected(changed.id);
    },
    [commit],
  );

  // Another slide: nothing on it chosen yet, unless it was gone to for one of its elements.
  useEffect(() => {
    setSelection(chooseOnSlide.current ?? []);
    chooseOnSlide.current = null;
    setEditing(null);
  }, [selected]);

  // A PDF being made into slides: read again until it's done, then shown (unless changed here meanwhile).
  const importState = deck?.importing?.state;
  useEffect(() => {
    if (!importState || importState === "failed" || importState === "done") return;
    const poll = setInterval(() => {
      apiClient
        .getDeck(deckId)
        .then((next) => {
          if (next.importing?.state === importState && next.importing.done === deck?.importing?.done) return;
          if (!saver.current?.isSaved) setDeck((current) => (current ? { ...current, importing: next.importing } : next));
          else opened(next);
        })
        .catch(() => undefined);
    }, IMPORT_POLL_MS);
    return () => clearInterval(poll);
  }, [deckId, importState, deck?.importing?.done, opened, saver]);

  const addSlide = (slide: DeckSlide) => addSlides([slide]);
  /** Slides added after the chosen one (a template's, issue #680), the first of them chosen. */
  const addSlides = (added: DeckSlide[]) => {
    if (!added.length) return;
    // In the chosen one's section (issue #690), on its light when that's a topic (issue #859).
    change((document) => deckInsertSlides(document, selected, deckJoinTopic(document, selected, added, look.brandColors)));
    setSelected(added[0]!.id);
  };
  const addTitleSlide = () => {
    if (doc) addSlide(newDeckSlide({ elements: [titleBox(doc.size, t("slidesApp.titlePlaceholder"), deck?.brand?.fonts.heading ? { font: "brand:heading" } : doc.theme?.fonts.heading ? { font: doc.theme.fonts.heading } : {})] }));
  };

  /** A picture stored with the deck, on no slide yet: its id, or null when it can't be. */
  const storePicture = async (file: File) => {
    try {
      const picture = await apiClient.uploadDeckFile(deckId, "picture", file, file.name);
      setDeck((current) => (current ? { ...current, files: [...current.files, picture] } : current));
      return picture.id;
    } catch (err) {
      toast.error(message(err));
      return null;
    }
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

  // What's on the chosen slide: changed, added, copied, stacked.
  const slide = doc?.slides.find((one) => one.id === selected) ?? null;
  // What's chosen on this slide: going to another one, the last one's choice is still there for a moment.
  const chosenHere = slide?.elements.filter((element) => selection.includes(element.id)) ?? [];
  // What the slides are drawn with: the deck's files, and its brand kit worked out once for the stage and the text editor.
  const files = deck?.files;
  const brand = deck?.brand ?? null;
  const look = useDeckLook(useMemo(() => ({ files: files ?? [], brand, passages, calendars, quizzes, placeholders: true }), [files, brand, passages, calendars, quizzes]));
  const printLook = useMemo(() => ({ ...look, placeholders: false }), [look]);
  const exportPptx = async () => {
    if (!deck || !doc) return;
    setExporting(true);
    try {
      const { leftOut } = await downloadDeckAsPptx({ name: deck.name, language: i18n.language, document: doc, files: files ?? [], brand, passages, calendars });
      if (leftOut) toast(t("slidesApp.export.leftOut", { count: leftOut }));
    } catch (err) {
      toast.error(isCodeNotLoaded(err) ? t("common.codeNotLoaded") : message(err));
    } finally {
      setExporting(false);
    }
  };
  const downloadOneverse = async () => {
    setDownloading(true);
    try {
      // Written by the server, from what's saved.
      if (saver.current && !(await saver.current.flush())) return void (saves.clash ? null : toast.error(t("slidesApp.saves.failedHint")));
      const { url } = await apiClient.downloadDeck(deckId);
      const link = document.createElement("a");
      link.href = url;
      link.click();
    } catch (err) {
      toast.error(message(err));
    } finally {
      setDownloading(false);
    }
  };
  const { sampler } = usePictureSampler(useMemo(() => files ?? [], [files]));
  const brandColors = useMemo(() => look.brandColors ?? {}, [look.brandColors]);
  const chosenText = slide && selection.length === 1 ? (slide.elements.find((element) => element.id === selection[0] && (element.kind === "text" || element.kind === "passage")) ?? null) : null;
  const chosenHolder = slide && selection.length === 1 ? slide.elements.find((element) => element.id === selection[0]) : undefined;
  const holder = chosenHolder?.kind === "shape" && chosenHolder.holds ? chosenHolder : null;
  const chosenContrast = slide && chosenText && doc ? deckTextContrast(slide, chosenText, doc.size, brandColors, sampler) : null;
  const contrastIssues = useMemo(() => (contrastOpen && doc ? deckContrastIssues(doc, brandColors, sampler) : []), [contrastOpen, doc, brandColors, sampler]);
  const settled = useSettledChecks(deckId);
  const checks = useMemo(() => (doc && deck?.canEdit ? deckChecks(doc, deck.importing, new Set(settled)) : []), [doc, deck?.canEdit, deck?.importing, settled]);
  const toCheck = useMemo(() => new Set(deck?.importing ? checks.flatMap((check) => check.slideIds) : []), [checks, deck?.importing]);
  // What's drawn: the deck, with the font being tried.
  const drawn = useMemo(() => doc && withFontTrial(doc, trial), [doc, trial]);
  const slideNumbers = useMemo(() => new Map(doc?.slides.map((one, at) => [one.id, at + 1])), [doc]);
  const slideId = selected;
  // A preview is of the slide it was started on.
  useEffect(() => setPreview(null), [selected]);
  const changeElements = (ids: ReadonlySet<string>, edit: (element: DeckElement) => DeckElement, gesture?: string) => {
    if (!slideId) return;
    changeSlide(slideId, (current) => ({ ...current, elements: current.elements.map((element) => (ids.has(element.id) ? edit(element) : element)) }), gesture);
  };
  const addElements = (elements: DeckElement[], type = false) => {
    if (!slideId || !elements.length) return;
    changeSlide(slideId, (current) => ({ ...current, elements: [...current.elements, ...elements] }));
    setSelection(elements.map((element) => element.id));
    setEditing(type && elements[0]?.kind === "text" ? elements[0].id : null);
  };
  const removeElements = (ids: ReadonlySet<string>) => {
    if (!slideId || !ids.size) return;
    // Their animations go with them (issue #652).
    changeSlide(slideId, (current) => deckTidyAnimations({ ...current, elements: current.elements.filter((element) => !ids.has(element.id)) }));
    setSelection([]);
    setEditing(null);
  };
  /** Every slide comes in as this one does (issue #652). */
  const allSlidesTransition = (transition: DeckTransition | undefined) => {
    change((document) => ({
      ...document,
      slides: document.slides.map((one) => {
        const next = { ...one };
        if (transition) next.transition = { ...transition };
        else delete next.transition;
        return next;
      }),
    }));
    toast.success(t("slidesApp.animate.transition.allDone"));
  };
  const chosenElements = () => {
    const current = latest.current?.slides.find((one) => one.id === slideId);
    return current ? current.elements.filter((element) => selection.includes(element.id)) : [];
  };
  const arrange = (to: "front" | "back" | "forward" | "backward") => {
    if (slideId) changeSlide(slideId, (current) => ({ ...current, elements: deckArrange(current.elements, new Set(selection), to) }));
  };
  const align = (to: DeckAlign) => {
    if (slideId && doc) changeSlide(slideId, (current) => ({ ...current, elements: deckAlign(current.elements, new Set(selection), to, doc.size) }));
  };
  const distribute = (axis: "x" | "y") => {
    if (slideId) changeSlide(slideId, (current) => ({ ...current, elements: deckDistribute(current.elements, new Set(selection), axis) }));
  };
  const group = (together: boolean) => {
    if (slideId) changeSlide(slideId, (current) => ({ ...current, elements: (together ? deckGroup : deckUngroup)(current.elements, new Set(selection)) }));
  };
  /** Typing into a text box, or cropping a picture: shown whole and stretched to its part first, looking the same. */
  const edit = (id: string | null) => {
    const element = id ? chosenOn(id) : undefined;
    // A template's place for a picture or a video: one chosen for it.
    if (element?.kind === "shape" && element.holds) return chooseFor(element.id);
    if (element?.kind === "picture" && element.fit !== "fill") {
      const file = deck?.files.find((one) => one.id === element.file);
      changeElements(new Set([element.id]), (current) => (current.kind === "picture" ? deckPictureForCrop(current, { width: file?.width ?? 0, height: file?.height ?? 0 }) : current), `crop-${element.id}`);
    }
    setEditing(id);
  };
  /** A picture or a video put in a template's place for one (issue #680), in its place and outline. */
  const fillHolder = (id: string, file: DeckFileView, credit?: string) => {
    setDeck((current) => (current ? { ...current, files: [...current.files, file] } : current));
    changeElements(new Set([id]), (element) => (element.kind === "shape" && element.holds ? { ...deckFillHolder(element, { id: file.id, kind: element.holds }), ...(credit && element.holds === "picture" ? { credit } : {}) } : element));
  };
  /** A YouTube video (issue #688): in a template's video place, or in the middle of the slide at 16:9, half its width. */
  const placeYouTube = (chosen: YouTubeChosen, holderId: string | null) => {
    if (holderId) {
      changeElements(new Set([holderId]), (element) => (element.kind === "shape" && element.holds === "video" ? deckFillHolder(element, { youtube: chosen.video, start: chosen.start }) : element));
      return;
    }
    if (!doc) return;
    const { width, height } = doc.size;
    const w = Math.round(Math.min(width * 0.6, ((height * 0.6) * 16) / 9));
    const h = Math.round((w * 9) / 16);
    addElements([{ id: generateId(ID_PREFIXES.slideElement), kind: "youtube", x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h, video: chosen.video, ...(chosen.start ? { start: chosen.start } : {}), loop: false, muted: false }]);
  };
  const chooseFor = (id: string) => {
    const element = chosenOn(id);
    const input = holderInput.current;
    if (!input || element?.kind !== "shape" || !element.holds) return;
    filling.current = id;
    input.accept = element.holds === "video" ? "video/*" : "image/*";
    input.click();
  };
  const uploadForHolder = async (file: File) => {
    const id = filling.current;
    const element = id ? chosenOn(id) : undefined;
    if (!id || element?.kind !== "shape" || !element.holds) return;
    try {
      fillHolder(id, await apiClient.uploadDeckFile(deckId, element.holds, file, file.name));
    } catch (err) {
      toast.error(message(err));
    }
  };
  const chosenOn = (id: string) => latest.current?.slides.find((one) => one.id === slideId)?.elements.find((element) => element.id === id);
  /** What a template's place takes. */
  const heldBy = (id: string) => {
    const element = chosenOn(id);
    return element?.kind === "shape" ? element.holds : undefined;
  };
  const duplicate = () => addElements(deckCopies(chosenElements(), 20));
  const copy = () => {
    const elements = chosenElements();
    if (slideId && elements.length) clipboard.current = { slideId, elements: structuredClone(elements) };
  };
  const paste = () => {
    const held = clipboard.current;
    // On the slide it came from, beside what it copies; on another, where it was.
    if (held) addElements(deckCopies(held.elements, held.slideId === slideId ? 20 : 0));
  };

  const insert = (kind: "text" | "rect" | "ellipse" | "line" | "arrow") => {
    if (!doc || !slide) return;
    const { width, height } = doc.size;
    const ink = inkOn(slide.background.color);
    const id = generateId(ID_PREFIXES.slideElement);
    if (kind === "text") {
      const w = Math.round(width * 0.5);
      const h = Math.round(height * 0.14);
      // In the brand's body font, when it has one.
      const font = deck?.brand?.fonts.body ? { font: "brand:body" } : doc?.theme?.fonts.body ? { font: doc.theme.fonts.body } : {};
      addElements([{ id, kind: "text", x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h, paragraphs: [{ runs: [] }], size: Math.round(height * 0.05), color: ink, valign: "top", ...font }], true);
    } else if (kind === "line" || kind === "arrow") {
      const w = Math.round(width * 0.3);
      addElements([{ id, kind: "shape", shape: "line", x: Math.round((width - w) / 2), y: Math.round(height / 2), w, h: 0, stroke: ink, strokeWidth: Math.max(2, Math.round(height / 180)), ...(kind === "arrow" ? { end: { kind: "triangle", width: "medium", length: "medium" } } : {}) }]);
    } else {
      const side = Math.round(height * 0.3);
      addElements([{ id, kind: "shape", shape: kind, x: Math.round((width - side) / 2), y: Math.round((height - side) / 2), w: side, h: side, fill: SHAPE_FILL }]);
    }
  };

  /** A widget put on the slide (issue #911), in ink that reads on it and the brand's heading font. */
  const insertWidget = async (kind: DeckWidgetKind) => {
    if (!doc || !slide || !deck) return;
    const font = deck?.brand?.fonts.heading ? "brand:heading" : doc.theme?.fonts.heading;
    const widget = newWidget(kind, doc.size, { color: inkOn(slide.background.color), ...(font ? { font } : {}) });
    // A calendar starts with the presentation's own team or organisation (issue #650).
    addElements([kind === "calendar" ? { ...widget, align: "left", options: { calendar: await startCalendar(deck) } } : widget]);
  };

  /** A picture of the deck's put on the slide: `share` of its width at most, its own shape kept. */
  const placePicture = (picture: DeckFileView, share: number, fit: "cover" | "contain", credit?: string) => {
    if (!doc) return;
    setDeck((current) => (current ? { ...current, files: [...current.files, picture] } : current));
    const { width, height } = doc.size;
    const ratio = picture.width && picture.height ? picture.width / picture.height : 4 / 3;
    let w = width * share;
    let h = w / ratio;
    if (h > height * 0.6) {
      h = height * 0.6;
      w = h * ratio;
    }
    addElements([{ id: generateId(ID_PREFIXES.slideElement), kind: "picture", file: picture.id, x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w: Math.round(w), h: Math.round(h), fit, ...(credit ? { credit } : {}) }]);
  };

  /** A free picture found (issue #648): on the slide with its credit, or filling it behind everything. */
  const placeFreePicture = (added: DeckFreePictureAdded, fill: boolean) => {
    if (!doc || !slideId) return;
    if (!fill) return placePicture(added.file, 0.5, "cover", added.credit);
    setDeck((current) => (current ? { ...current, files: [...current.files, added.file] } : current));
    const id = generateId(ID_PREFIXES.slideElement);
    changeSlide(slideId, (current) => ({ ...current, elements: [{ id, kind: "picture", file: added.file.id, x: 0, y: 0, w: doc.size.width, h: doc.size.height, fit: "cover", credit: added.credit }, ...current.elements] }));
    setSelection([id]);
    setEditing(null);
  };

  /**
   * A Bible passage put in the deck (issue #648): a slide for each piece it
   * was cut into, after the chosen one and with its background, its verses
   * filling the slide and their reference under them.
   */
  /** Something of Media (issue #910): in a template's place, on the slide as it's usually shown, or filling it behind everything. A sound is only heard: it never fills. */
  const placeMedia = async (item: MediaItem, holderId: string | null, fill: boolean) => {
    try {
      const file = item.kind === "youtube" ? null : await apiClient.addDeckFileFromMedia(deckId, item.id);
      if (file) setDeck((current) => (current ? { ...current, files: [...current.files.filter((one) => one.id !== file.id), file] } : current));
      if (!latest.current) return;
      const { size } = latest.current;
      if (holderId) return changeElements(new Set([holderId]), (element) => (element.kind === "shape" && element.holds ? (deckElementFromMedia(item, file?.id ?? null, size, element) ?? element) : element));
      const behind = fill && item.kind !== "sound";
      const element = deckElementFromMedia(item, file?.id ?? null, size, behind ? "fill" : "middle");
      if (!element || !slideId) return;
      if (!behind) return addElements([element]);
      changeSlide(slideId, (current) => ({ ...current, elements: [element, ...current.elements] }));
      setSelection([element.id]);
      setEditing(null);
    } catch (err) {
      toast.error(message(err));
    }
  };

  /** A quiz put in (issue #649): a new Quiz slide after the chosen one, laid out in the deck's look, or the chosen Quiz slide showing it instead. */
  const placeQuiz = (quiz: QuizDetail) => {
    if (!doc) return;
    setQuizzes((current) => ({ ...current, [quiz.id]: { name: quiz.name, document: quiz.document, files: quiz.files } }));
    if (quizDialog === "change" && slide?.quiz) changeSlide(slide.id, (current) => ({ ...current, quiz: { quizId: quiz.id } }));
    else addSlides([deckQuizSlide(quiz.id, { size: doc.size, look: deckTemplateLook(deck?.brand ?? null) })]);
  };

  const insertPassage = (inserted: PassageInserted) => {
    if (!doc) return;
    const { width, height } = doc.size;
    const background = slide?.background ?? newDeckSlide().background;
    const ink = inkOn(background.color);
    const font = deck?.brand?.fonts.body ? { font: "brand:body" } : doc?.theme?.fonts.body ? { font: doc.theme.fonts.body } : {};
    const slides = inserted.pieces.map((piece) => {
      const verses: DeckElement = {
        id: generateId(ID_PREFIXES.slideElement),
        kind: "passage",
        bible: inserted.bible,
        reference: piece.reference,
        part: piece.part,
        lines: inserted.lines,
        lineLength: 44,
        sentences: true,
        numbers: inserted.numbers,
        x: Math.round(width * 0.08),
        y: Math.round(height * 0.1),
        w: Math.round(width * 0.84),
        h: Math.round(height * (inserted.label ? 0.68 : 0.8)),
        size: Math.round(height * 0.055),
        color: ink,
        align: "center",
        valign: "middle",
        ...font,
      };
      const label: DeckElement[] = inserted.label
        ? [{ id: generateId(ID_PREFIXES.slideElement), kind: "text", x: Math.round(width * 0.08), y: Math.round(height * 0.82), w: Math.round(width * 0.84), h: Math.round(height * 0.08), paragraphs: [{ runs: [{ text: piece.reference }], align: "center" }], size: Math.round(height * 0.035), color: ink, valign: "top", ...font }]
        : [];
      return newDeckSlide({ background: { ...background }, elements: [verses, ...label] });
    });
    setPassages((current) => ({ ...current, ...Object.fromEntries(inserted.pieces.map((piece) => [deckPassageKey({ bible: inserted.bible, reference: piece.reference }), piece.passage])) }));
    change((document) => deckInsertSlides(document, selected, slides));
    setSelected(slides[0]?.id ?? selected);
    setSelection([]);
    setEditing(null);
  };

  const insertPicture = async (file: File) => {
    try {
      placePicture(await apiClient.uploadDeckFile(deckId, "picture", file, file.name), 0.5, "cover");
    } catch (err) {
      toast.error(message(err));
    }
  };

  /** A filter of one's own (issue #327), added to the deck's files. */
  const addFilter = async (file: File) => {
    try {
      const added = await apiClient.uploadDeckFile(deckId, "shader", file, file.name);
      setDeck((current) => (current ? { ...current, files: [...current.files, added] } : current));
      return added;
    } catch (err) {
      toast.error(message(err));
      return null;
    }
  };

  /** A sound (issue #722): heard while the slide shows, shown in the editor as a speaker in the slide's corner. */
  const insertSound = async (file: File) => {
    if (!doc) return;
    try {
      const sound = await apiClient.uploadDeckFile(deckId, "sound", file, file.name);
      const side = Math.round(Math.min(doc.size.width, doc.size.height) / 8);
      addElements([{ id: generateId(ID_PREFIXES.slideElement), kind: "sound", file: sound.id, loop: false, x: doc.size.width - side - Math.round(side / 2), y: doc.size.height - side - Math.round(side / 2), w: side, h: side }]);
      setDeck((current) => (current ? { ...current, files: [...current.files, sound] } : current));
    } catch (err) {
      toast.error(message(err));
    }
  };

  /** An HTML piece (issue #832): in a box in the middle of the slide, touched live by whoever presents. */
  const insertHtml = async (file: File) => {
    if (!doc) return;
    try {
      const added = await apiClient.uploadDeckFile(deckId, "html", file, file.name);
      const [w, h] = [Math.round(doc.size.width * 0.6), Math.round(doc.size.height * 0.6)];
      const title = file.name.replace(/\.html?$/i, "").slice(0, HTML_DECK_LIMITS.title);
      addElements([{ id: generateId(ID_PREFIXES.slideElement), kind: "html", box: true, file: added.id, pages: 1, titles: [title], x: Math.round((doc.size.width - w) / 2), y: Math.round((doc.size.height - h) / 2), w, h }]);
      setDeck((current) => (current ? { ...current, files: [...current.files, added] } : current));
    } catch (err) {
      toast.error(message(err));
    }
  };

  /** One of the brand's logos: kept with the deck, put on the slide whole (issue #648). */
  const insertLogo = async (assetId: string) => {
    try {
      placePicture(await apiClient.addDeckBrandLogo(deckId, assetId), 0.25, "contain");
    } catch (err) {
      toast.error(message(err));
    }
  };

  /** The deck's brand kit changed: its slides are drawn with the new one's colours and fonts. */
  const chooseBrand = async (brandId: string | null) => {
    try {
      const saved = await apiClient.updateDeck(deckId, { brandId });
      setDeck((current) => (current ? { ...current, brand: saved.brand } : saved));
    } catch (err) {
      toast.error(message(err));
    }
  };

  // The editor's keys (issue #648), unless something else is being typed in.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    if (playing || historyOpen || saves.clash) return;
    const target = event.target as HTMLElement | null;
    const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "z" && !typing) {
      event.preventDefault();
      step(!event.shiftKey);
      return;
    }
    if (mod && key === "y" && !typing) {
      event.preventDefault();
      step(false);
      return;
    }
    if (typing || !deck?.canEdit || !slide) return;
    const ids = new Set(selection);
    const nudge = event.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = { arrowleft: [-nudge, 0], arrowright: [nudge, 0], arrowup: [0, -nudge], arrowdown: [0, nudge] };
    const chosenText = selection.length === 1 && slide.elements.find((element) => element.id === selection[0])?.kind === "text";
    // Each key: whether it applies now, and what it does.
    const cropping = !!editing && slide.elements.find((element) => element.id === editing)?.kind === "picture";
    const actions: [boolean, () => void][] = [
      [(key === "escape" || key === "enter") && cropping, () => setEditing(null)],
      [key === "escape" && selection.length > 0, () => setSelection([])],
      [(key === "delete" || key === "backspace") && selection.length > 0, () => removeElements(ids)],
      [!mod && !!arrows[key] && selection.length > 0, () => changeElements(ids, (element) => ({ ...element, x: element.x + arrows[key]![0], y: element.y + arrows[key]![1] }), "nudge")],
      [key === "enter" && chosenText, () => setEditing(selection[0]!)],
      [mod && key === "a", () => setSelection(slide.elements.map((element) => element.id))],
      [mod && key === "d" && selection.length > 0, duplicate],
      [mod && key === "g" && selection.length > 1, () => group(!event.shiftKey)],
      [mod && key === "c" && selection.length > 0, copy],
      [
        mod && key === "x" && selection.length > 0,
        () => {
          copy();
          removeElements(ids);
        },
      ],
      [mod && key === "v" && !!clipboard.current, paste],
      [mod && event.code === "BracketRight" && selection.length > 0, () => arrange(event.shiftKey ? "front" : "forward")],
      [mod && event.code === "BracketLeft" && selection.length > 0, () => arrange(event.shiftKey ? "back" : "backward")],
    ];
    const action = actions.find(([applies]) => applies);
    if (!action) return;
    event.preventDefault();
    action[1]();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const importFile = async (file: File) => {
    // Its slides go at the end, on the server: what's changed here is saved first.
    if (!(await saver.current?.flush())) {
      if (!saves.clash) toast.error(t("slidesApp.saves.failedHint"));
      return;
    }
    setImporting(true);
    setNoticeClosed(false);
    unsettleChecks(deckId, "leftOut");
    try {
      const next = await apiClient.importIntoDeck(deckId, file, file.name);
      taskStarted();
      // An HTML presentation is in at once (issue #768), a PDF or PowerPoint once it's read (below).
      if (next.importing?.state === "done" && saver.current?.isSaved) opened(next);
      else setDeck(next);
    } catch (err) {
      toast.error(message(err));
    } finally {
      setImporting(false);
    }
  };

  /** The import put away for good: what it left out goes with it. */
  const closeImport = () => {
    if (!deck?.importing) return;
    setDeck((current) => (current ? { ...current, importing: null } : current));
    unsettleChecks(deckId, "leftOut");
    apiClient.closeDeckImport(deckId).catch(() => undefined);
  };
  const openChecks = () => {
    setView("single");
    setSelection([]);
    setEditing(null);
    setNoticeClosed(true);
    setChecking(true);
  };
  const closeChecks = () => {
    setTrial(null);
    setChecking(false);
    if (!checks.length && deck?.importing?.state === "done") closeImport();
  };
  /** A picture in the place of something the import left out (issue #685), filling the box it had. */
  const fillLeftOut = async (place: DeckLeftOutPlace, file: File): Promise<boolean> => {
    try {
      const picture = await apiClient.uploadDeckFile(deckId, "picture", file, file.name);
      setDeck((current) => (current ? { ...current, files: [...current.files, picture] } : current));
      changeSlide(place.slideId, (current) => ({ ...current, elements: [...current.elements, { id: generateId(ID_PREFIXES.slideElement), kind: "picture", file: picture.id, x: place.x ?? 0, y: place.y ?? 0, w: place.w!, h: place.h!, fit: "contain" }] }));
      return true;
    } catch (err) {
      toast.error(message(err));
      return false;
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

  /** A slide by its number and what it says. */
  const slideTitle = (document: DeckDocument, id: string) => {
    const index = document.slides.findIndex((one) => one.id === id);
    const number = t("slidesApp.slide", { n: index + 1 });
    const name = document.slides[index] ? deckSlideName(document.slides[index], "") : "";
    return name ? `${number} (${name})` : number;
  };

  // The rail's items while a deck is open (issue #690): its panels, the Bible, back to the decks.
  const railItems = (open: EditorPanelKind | null): RailItem[] => {
    const item = (id: EditorPanelKind, icon: ReactNode): RailItem => ({
      id,
      label: t(`slidesApp.rail.${id}`),
      icon,
      active: open === id,
      element: <button type="button" onClick={() => setPanel((current) => (current === id ? null : id))} data-testid={`rail-${id}`} />,
    });
    const editable = !!deck?.canEdit;
    return [
      item("slides", <GalleryVerticalEnd />),
      item("layers", <Layers />),
      ...(editable ? [item("layouts", <LayoutTemplate />), item("media", <Images />)] : []),
      ...(editable ? [{ id: "bible", label: t("slidesApp.rail.bible"), icon: <BookOpen />, element: <button type="button" disabled={!slide} onClick={() => setPassageDialog(true)} data-testid="rail-bible" /> }] : []),
      ...(editable ? [item("brand", <Palette />)] : []),
      { id: "decks", label: t("slidesApp.rail.decks"), icon: <ArrowLeft />, apart: true, element: <Link to="/decks" data-testid="rail-decks" /> },
    ];
  };

  if (error || !deck || !doc) {
    return (
      <div className="flex h-dvh">
        <Rail session={session} items={[{ id: "decks", label: t("slidesApp.rail.decks"), icon: <ArrowLeft />, element: <Link to="/decks" data-testid="rail-decks" /> }]} />
        <main className="flex flex-1 flex-col items-center px-4 py-10">
          {error ? (
            <>
              <FieldError>{error}</FieldError>
              <Link to="/decks" className="mt-4 inline-block text-sm text-primary hover:underline">
                {t("slidesApp.allDecks")}
              </Link>
            </>
          ) : (
            <Spinner label={t("common.loading")} />
          )}
        </main>
      </div>
    );
  }
  const index = slide ? doc.slides.indexOf(slide) : -1;
  const editable = deck.canEdit;
  // An HTML presentation (issue #768), made into slides to edit from its slide's panel or its own.
  const html = slide ? deckHtmlElement(slide) : null;
  const htmlToSlides =
    editable && doc && slide && html ? (
      <HtmlToSlides
        key={slide.id}
        deckId={deckId}
        size={doc.size}
        slide={slide}
        element={html}
        file={files?.find((file) => file.id === html.file)}
        onFiles={(added) => setDeck((current) => (current ? { ...current, files: [...current.files, ...added] } : current))}
        onChange={(edit) => change(edit)}
        onDone={(first) => {
          setSelection([]);
          setSelected(first);
        }}
      />
    ) : null;
  const advanced = mode === "advanced";
  const section = slide ? deckSlideSection(doc, slide) : null;
  const freeOn = !!freeProviders && (freeProviders.pexels || freeProviders.pixabay);

  // What can be put on the slide, and a new slide (issues #648, #690): floating at the foot of the stage, as in Figma Slides.
  const toolbar = editable ? (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-2">
      <div className="pointer-events-auto flex items-center gap-0.5 rounded-xl border bg-background p-1 shadow-lg" role="toolbar" aria-label={t("slidesApp.insert")} data-testid="insert-bar">
        {view === "single" && slide ? (
          <>
            <ToolButton label={t("slidesApp.kind.text")} onClick={() => insert("text")} testId="insert-text">
              <Type />
            </ToolButton>
            <ToolButton label={t("slidesApp.kind.rect")} onClick={() => insert("rect")} testId="insert-rect">
              <Square />
            </ToolButton>
            <ToolButton label={t("slidesApp.kind.ellipse")} onClick={() => insert("ellipse")} testId="insert-ellipse">
              <Circle />
            </ToolButton>
            <ToolButton label={t("slidesApp.kind.line")} onClick={() => insert("line")} testId="insert-line">
              <Minus />
            </ToolButton>
            <ToolButton label={t("slidesApp.kind.arrow")} onClick={() => insert("arrow")} testId="insert-arrow">
              <MoveRight />
            </ToolButton>
            <span className="mx-1 h-6 w-px bg-border" />
            <ToolButton label={t("slidesApp.kind.picture")} onClick={() => elementPicture.current?.click()} testId="insert-picture">
              <ImagePlus />
            </ToolButton>
            <ToolButton label={t("media.picker.button")} onClick={() => setMediaFor(true)} testId="insert-from-media">
              <Library />
            </ToolButton>
            {freeOn ? (
              <ToolButton label={t("slidesApp.freePictures")} onClick={() => setFreePictures(true)} testId="insert-free-picture">
                <Images />
              </ToolButton>
            ) : null}
            <ToolButton label={t("slidesApp.kind.youtube")} onClick={() => setYouTubeFor(true)} testId="insert-youtube">
              <SquarePlay />
            </ToolButton>
            <ToolButton label={t("slidesApp.kind.sound")} onClick={() => elementSound.current?.click()} testId="insert-sound">
              <Volume2 />
            </ToolButton>
            <ToolButton label={t("slidesApp.htmlPiece.name")} onClick={() => elementHtml.current?.click()} testId="insert-html">
              <CodeXml />
            </ToolButton>
            <ToolButton label={t("slidesApp.passage")} onClick={() => setPassageDialog(true)} testId="insert-passage">
              <BookOpen />
            </ToolButton>
            {/* Widgets (issue #911), in groups: those that keep themselves up to date first. */}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-8" aria-label={t("slidesApp.widgets.title")} title={t("slidesApp.widgets.title")} data-testid="insert-widgets" />}>
                <Timer />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="center" className="w-56">
                <DropdownMenuLabel className="text-xs text-muted-foreground">{t("slidesApp.widgets.live")}</DropdownMenuLabel>
                {(Object.keys(WIDGET_ICONS) as DeckWidgetKind[]).map((kind) => {
                  const Icon = WIDGET_ICONS[kind];
                  return (
                    <DropdownMenuItem key={kind} onClick={() => void insertWidget(kind)} data-testid={`insert-widget-${kind}`}>
                      <Icon />
                      {t(`screens.widgetKinds.${kind}.name`)}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            {deck.brand?.logos.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-8" aria-label={t("slidesApp.logo")} title={t("slidesApp.logo")} data-testid="insert-logo" />}>
                  <Stamp />
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="center">
                  {deck.brand.logos.map((logo) => (
                    <DropdownMenuItem key={logo.id} onClick={() => void insertLogo(logo.id)} data-testid="insert-logo-item">
                      <img src={logo.url} alt="" className="h-6 w-10 rounded bg-muted object-contain" />
                      {t(`brands.assetKinds.${logo.kind}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <span className="mx-1 h-6 w-px bg-border" />
          </>
        ) : null}
        {/* A Quiz slide (issue #649), a new slide like a layout's; not for everyone yet: Admin > Features opens quizzes. */}
        {session.features?.includes("quizzes") ? (
          <ToolButton label={t("slidesApp.quizzes.insert")} onClick={() => setQuizDialog("new")} testId="insert-quiz">
            <ListChecks />
          </ToolButton>
        ) : null}
        <TemplatePicker size={doc.size} brand={deck.brand ?? null} layouts={doc.layouts ?? []} files={deck.files} onAdd={addSlides} onTitle={addTitleSlide} onOverview={() => addSlide(newOverview(doc, t("slidesApp.canvas.overviewSlide")))} onPicture={() => pictureInput.current?.click()} />
      </div>
    </div>
  ) : null;

  return (
    <div className="flex h-dvh">
      <Rail session={session} items={railItems(panel)} />
      {panel === "slides" ? (
        <EditorPanel
          title={t("slidesApp.rail.slides")}
          testId="panel-slides"
          action={
            editable && slide ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => change((document) => deckAddSection(document, slide.id, t("slidesApp.sections.untitled")).document)}
                title={t("slidesApp.sections.startHere")}
                data-testid="add-section"
              >
                <Plus />
                {t("slidesApp.sections.section")}
              </Button>
            ) : null
          }
        >
          <SlideList document={drawn ?? doc} toCheck={toCheck} files={deck.files} brand={deck.brand} passages={passages} calendars={calendars} quizzes={quizzes} selected={selected} editable={editable} onSelect={setSelected} onChange={change} />
        </EditorPanel>
      ) : panel === "layers" ? (
        <EditorPanel title={t("slidesApp.rail.layers")} testId="panel-layers">
          {slide ? <LayersPanel slide={slide} selection={selection} editable={editable} onSelect={(ids) => { setSelection(ids); setEditing(null); }} onChange={(elements) => changeSlide(slide.id, (current) => ({ ...current, elements }))} /> : null}
        </EditorPanel>
      ) : panel === "layouts" && editable ? (
        <EditorPanel title={t("slidesApp.rail.layouts")} testId="panel-layouts">
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
            <TemplateChooser panel size={doc.size} brand={deck.brand ?? null} layouts={doc.layouts ?? []} files={deck.files} onAdd={addSlides} onTitle={addTitleSlide} onOverview={() => addSlide(newOverview(doc, t("slidesApp.canvas.overviewSlide")))} onPicture={() => pictureInput.current?.click()} />
          </div>
        </EditorPanel>
      ) : panel === "media" && editable ? (
        <EditorPanel title={t("slidesApp.rail.media")} testId="panel-media">
          <MediaPanel files={deck.files} onPlace={(file) => placePicture(file, 0.5, "cover")} onUpload={() => elementPicture.current?.click()} onMedia={() => setMediaFor(true)} onFree={freeOn ? () => setFreePictures(true) : null} />
        </EditorPanel>
      ) : panel === "brand" && editable ? (
        <EditorPanel title={t("slidesApp.rail.brand")} testId="panel-brand">
          <BrandPanel brand={deck.brand} brands={brands} editable={editable} onChoose={(id) => void chooseBrand(id)} onLogo={(id) => void insertLogo(id)} />
        </EditorPanel>
      ) : null}

      <main className="flex min-w-0 flex-1 flex-col">
        {/* The deck's bar: its name, whose it is, whether it's saved; one slide or all of them; undo, Play, the rest. */}
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <Input key={deck.name} defaultValue={deck.name} disabled={!editable} onBlur={(event) => void rename(event.target.value)} onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()} className="h-8 w-auto max-w-xs min-w-24 flex-1 basis-40 border-transparent font-medium shadow-none hover:border-input focus-visible:border-input" aria-label={t("slidesApp.name")} data-testid="deck-name" />
          {deck.ownerName ? <span className="truncate rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground max-lg:hidden">{deck.ownerName}</span> : null}
          {deck.sharedWithYou ? <span className="truncate rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground max-lg:hidden" data-testid="deck-shared">{t("slidesApp.share.withYou")}</span> : editable && deck.canManage === false && deck.ownerScope === "USER" ? <span className="truncate rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground max-lg:hidden" title={t("slidesApp.sharedForSetHint")} data-testid="deck-shared">{t("slidesApp.sharedForSet")}</span> : null}
          <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="deck-saved" data-state={saves.state}>
            {editable ? (
              saves.state === "saving" ? (
                t("slidesApp.saving")
              ) : saves.state !== "saved" ? (
                <NotSaved />
              ) : (
                <>
                  <Check className="size-3.5" />
                  <span className="max-xl:sr-only">{t("slidesApp.saved")}</span>
                </>
              )
            ) : (
              t("slidesApp.readOnly")
            )}
          </span>
          <div className="ml-1 flex rounded-lg bg-muted p-0.5" role="group" aria-label={t("slidesApp.view.label")}>
            {(
              [
                ["single", RectangleHorizontal],
                ["grid", LayoutGrid],
                ["canvas", MapIcon],
              ] as const
            ).map(([one, Icon]) => (
              <button key={one} type="button" aria-pressed={view === one} onClick={() => setView(one)} className={cn("flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4", view === one && "bg-background text-foreground shadow-sm")} aria-label={t(`slidesApp.view.${one}`)} title={t(`slidesApp.view.${one}`)} data-testid={`view-${one}`}>
                <Icon />
              </button>
            ))}
          </div>
          <span className="flex-1" />
          {deck.importing?.state === "done" && checks.length && noticeClosed && !checking ? (
            <Button size="sm" variant="outline" className="border-amber-500/60" onClick={openChecks} data-testid="deck-to-check">
              <span className="size-2 rounded-full bg-amber-600" aria-hidden />
              {t("slidesApp.check.title", { count: checks.length })}
            </Button>
          ) : null}
          {editable ? (
            <div className="flex items-center gap-0.5">
              <ToolButton label={t("slidesApp.undo")} disabled={!history.undo} onClick={() => step(true)} testId="undo">
                <Undo2 />
              </ToolButton>
              <ToolButton label={t("slidesApp.redo")} disabled={!history.redo} onClick={() => step(false)} testId="redo">
                <Redo2 />
              </ToolButton>
            </div>
          ) : null}
          {doc.slides.some((one) => !one.hidden) ? (
            <Button size="sm" variant="outline" onClick={() => setPlaying(true)} title={t("slidesApp.playHint")} data-testid="deck-play">
              <Play />
              {t("slidesApp.play")}
            </Button>
          ) : null}
          {deck.canEdit ? null : (
            <ToolButton label={t("history.title")} onClick={() => setHistoryOpen(true)} testId="deck-history-open">
              <HistoryIcon />
            </ToolButton>
          )}
          {deck.canEdit ? null : (
            <Button variant="ghost" size="icon" className="size-8" disabled={downloading} aria-label={t("slidesApp.export.oneverse")} title={t("slidesApp.export.oneverse")} onClick={() => void downloadOneverse()} data-testid="deck-download">
              {downloading ? <Spinner /> : <Download />}
            </Button>
          )}
          {editable ? (
            <>
              {/* What's done to the whole deck, less often. */}
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-8" aria-label={t("slidesApp.more")} title={t("slidesApp.more")} data-testid="deck-more" />}>
                  {importing ? <Spinner /> : <Ellipsis />}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem disabled={importing || (!!deck.importing && deck.importing.state !== "failed" && deck.importing.state !== "done")} onClick={() => importInput.current?.click()} data-testid="deck-import">
                    <FileUp />
                    {t("slidesApp.importFile")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setHistoryOpen(true)} data-testid="deck-history-open">
                    <HistoryIcon />
                    {t("history.title")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setSizeOpen(true)} data-testid="deck-size">
                    <Ratio />
                    {t("slidesApp.size.menu")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setContrastOpen(true)} data-testid="deck-contrast">
                    <Contrast />
                    {t("slidesApp.contrast.menu")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      // Asked for: the fonts kept before are listed again.
                      unsettleChecks(deckId, "fonts");
                      openChecks();
                    }}
                    data-testid="deck-fonts"
                  >
                    <Type />
                    {t("slidesApp.summary.fontsMenu")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={downloading} onClick={() => void downloadOneverse()} data-testid="deck-export-oneverse">
                    {downloading ? <Spinner /> : <Download />}
                    {t("slidesApp.export.oneverse")}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={exporting} onClick={() => void exportPptx()} data-testid="deck-export-pptx">
                    {exporting ? <Spinner /> : <FileDown />}
                    {t("slidesApp.export.pptx")}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={printing} onClick={() => setPrinting(true)} data-testid="deck-print-pdf">
                    <Printer />
                    {t("slidesApp.export.pdf")}
                  </DropdownMenuItem>
                  {deck.canManage === false ? null : (
                    <DropdownMenuItem onClick={() => setSharing(true)} data-testid="deck-share">
                      <Share2 />
                      {t("slidesApp.share.menu")}
                    </DropdownMenuItem>
                  )}
                  {/* Someone else's, shared with them (issue #921) or in a set (issue #898): theirs to delete. */}
                  {deck.canManage === false ? null : (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)} data-testid="deck-delete">
                        <Trash2 />
                        {t("slidesApp.deleteDeck")}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              {sharing ? <DeckShareDialog deck={deck} onClose={() => setSharing(false)} /> : null}
              <DeleteDecksDialog
                decks={deleting ? [deck] : null}
                busy={removing}
                onClose={() => setDeleting(false)}
                onDelete={async () => {
                  setRemoving(true);
                  try {
                    await apiClient.deleteDeck(deckId);
                    saver.current?.stop();
                    await navigate({ to: "/decks" });
                  } catch (err) {
                    toast.error(message(err));
                    setRemoving(false);
                  }
                }}
              />
              {/* The file inputs the toolbar, the panels and the menu open: outside menus, which close as they open them. */}
              <input ref={pictureInput} type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void addPicture(file); }} data-testid="add-picture-slide-file" />
              <input ref={importInput} type="file" accept={IMPORT_ACCEPT} className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} data-testid="deck-import-file" />
              <input ref={elementPicture} type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void insertPicture(file); }} data-testid="insert-picture-file" />
              <input ref={elementSound} type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/webm,audio/flac,.mp3,.m4a,.wav,.ogg,.flac" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void insertSound(file); }} data-testid="insert-sound-file" />
              <input ref={elementHtml} type="file" accept=".html,.htm,text/html" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void insertHtml(file); }} data-testid="insert-html-file" />
              <input ref={holderInput} type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void uploadForHolder(file); }} data-testid="holder-file" />
            </>
          ) : null}
        </div>

        {/* What to check: the import's summary, the deck's contrast; under the bar, over the slides. */}
          {contrastOpen ? (
            <ContrastCheck
              issues={contrastIssues}
              onGoTo={(slideId, elementId) => {
                setView("single");
                if (slideId === selected) setSelection([elementId]);
                else {
                  chooseOnSlide.current = [elementId];
                  setSelected(slideId);
                }
              }}
              onClose={() => setContrastOpen(false)}
            />
          ) : null}
          {deck.importing && !noticeClosed ? <ImportNotice importing={deck.importing} toCheck={checks.length} onReview={openChecks} onClose={() => (checks.length && deck.importing?.state === "done" ? setNoticeClosed(true) : closeImport())} /> : null}
        {view === "grid" ? (
          <div className="relative flex min-h-0 flex-1 flex-col">
          <SlideGrid
            document={doc}
            files={deck.files}
            brand={deck.brand}
            passages={passages} calendars={calendars}
            quizzes={quizzes}
            selected={selected}
            editable={editable}
            onOpen={(id) => {
              setSelected(id);
              setView("single");
            }}
            onAdd={(after) => {
              setSelected(after);
              setPanel("layouts");
            }}
            onChange={change}
          />
          {toolbar}
          </div>
        ) : view === "canvas" ? (
          <CanvasEditor
            document={doc}
            look={look}
            selected={selected}
            editable={editable}
            onSelect={setSelected}
            onOpen={(id) => {
              setSelected(id);
              setView("single");
            }}
            onChange={change}
            onPicture={storePicture}
          />
        ) : (
          <>
            <section className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto bg-muted/40 px-4 pt-4 pb-20 md:px-8">
              {slide ? (
                <>
                  {trial ? (
                    <p className="absolute top-3 z-20 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background shadow" role="status" data-testid="check-trying">
                      {t("slidesApp.check.trying", { font: trialName(trial.to, look) })}
                    </p>
                  ) : null}
                  <SlideCanvas
                    deck={doc}
                    slide={(trial && drawn?.slides.find((one) => one.id === slide.id)) || slide}
                    look={look}
                    editable={editable && !trial}
                    selection={selection}
                    editing={editing}
                    onSelect={setSelection}
                    onEdit={edit}
                    onChange={(edit, gesture) => changeSlide(slide.id, edit, gesture)}
                    badges={tab === "animate" ? animationBadges(slide) : undefined}
                    overlay={preview ? <AnimationPreview deck={doc} preview={preview} before={doc.slides[doc.slides.findIndex((one) => one.id === slide.id) - 1] ?? null} look={look} onDone={() => setPreview(null)} /> : null}
                    editor={(element) => <DeckTextEditor key={element.id} element={element} look={look} onReady={setTextEditor} onDone={() => setEditing(null)} onChange={(paragraphs) => changeElements(new Set([element.id]), (current) => (current.kind === "text" ? { ...current, paragraphs } : current), `text-${element.id}`)} />}
                  />
                  <p className="text-xs text-muted-foreground" data-testid="stage-caption">
                    {[section?.name, `${t("slidesApp.slide", { n: index + 1 })} · ${deckSlideName(slide, t("slidesApp.slide", { n: index + 1 }))}`].filter(Boolean).join(" · ")}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">{t("slidesApp.noSlides")}</p>
              )}
              {toolbar}
            </section>
            {/* The slide's notes (issue #690), under it as in Figma Slides: for the presenter and the stage screen. */}
            {slide ? (
              <div className="shrink-0 border-t bg-background px-4 py-2">
                <label htmlFor="slide-notes" className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <NotebookText className="size-3.5" />
                  {t("slidesApp.notes")}
                  <span className="font-normal max-md:hidden">· {t("slidesApp.notesHint")}</span>
                </label>
                <Textarea id="slide-notes" value={slide.notes} disabled={!editable} rows={2} maxLength={10000} onChange={(event) => changeSlide(slide.id, (current) => ({ ...current, notes: event.target.value }), `notes-${slide.id}`)} className="mt-1 min-h-0 resize-none border-0 bg-transparent px-0 py-0.5 shadow-none focus-visible:ring-0" placeholder={t("slidesApp.notesPlaceholder")} data-testid="slide-notes" />
              </div>
            ) : null}
          </>
        )}
      </main>

      {/* What's chosen, or the slide (issue #690): Simple, the brand's styles and a few choices; Advanced, every value. */}
      {checking ? (
        <CheckPanel
          checks={checks}
          look={look}
          slideNumbers={slideNumbers}
          slideId={selected}
          trial={trial}
          onTrial={setTrial}
          onGoTo={(id) => {
            setView("single");
            setSelected(id);
          }}
          onUseFont={({ from, to }) => {
            change((document) => deckReplaceFont(document, from, to));
            setTrial(null);
          }}
          onSettle={(keys) => {
            setTrial(null);
            settleChecks(deckId, keys);
          }}
          onMark={(places) => change((document) => deckMarkLeftOut(document, places, (what) => t(`slidesApp.summary.mark.${what}`)))}
          onPicture={fillLeftOut}
          onClose={closeChecks}
        />
      ) : slide && view === "single" ? (
        <FilterFiles.Provider value={{ files: files ?? [], onUpload: addFilter }}>
        <aside className="flex w-80 shrink-0 flex-col border-l bg-background max-lg:w-64" data-testid="design-panel">
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3">
            <div className="flex gap-0.5" role="tablist">
              {(["design", "animate"] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  role="tab"
                  aria-selected={tab === one}
                  onClick={() => {
                    setTab(one);
                    setPreview(null);
                  }}
                  className={cn("rounded-md px-2 py-1 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", tab === one && "bg-muted text-foreground")}
                  data-testid={`panel-tab-${one}`}
                >
                  {t(one === "design" ? "slidesApp.panel.design" : "slidesApp.animate.tab")}
                </button>
              ))}
            </div>
            {editable ? <PanelModeSwitch /> : null}
          </div>
          {tab === "animate" ? (
            <AnimatePanel
              key={slide.id}
              deck={doc}
              slide={slide}
              selection={selection}
              advanced={advanced}
              editable={editable}
              onChange={(edit, gesture) => changeSlide(slide.id, edit, gesture)}
              onAllSlides={(transition) => allSlidesTransition(transition)}
              onSelect={setSelection}
              onPreview={setPreview}
              onCanvas={() => setView("canvas")}
              className="flex-1"
            />
          ) : editable && chosenHere.length ? (
            <CalendarsContext.Provider value={calendarsHere}>
              <ElementPanel
                elements={chosenHere}
                brand={deck.brand}
                theme={doc.theme ?? null}
                advanced={advanced}
                slideSize={doc.size}
                editor={editing && slide.elements.find((element) => element.id === editing)?.kind === "text" ? textEditor : null}
                cropping={editing}
                onCrop={(id) => edit(editing === id ? null : id)}
                onAlign={align}
                onDistribute={distribute}
                onGroup={group}
                onChange={(edit, field) => changeElements(new Set(selection), edit, field ? `field-${field}-${selection.join()}` : undefined)}
                onArrange={arrange}
                onDuplicate={duplicate}
                onDelete={() => removeElements(new Set(selection))}
                fill={
                  holder ? (
                    <div className="flex flex-col gap-2" data-testid="holder-fill">
                      <p className="text-xs text-muted-foreground">{t(holder.holds === "video" ? "slidesApp.templates.videoPlace" : "slidesApp.templates.picturePlace")}</p>
                      <Button size="sm" variant="outline" onClick={() => chooseFor(holder.id)} data-testid="holder-choose">
                        {holder.holds === "video" ? <Video /> : <ImagePlus />}
                        {t(holder.holds === "video" ? "slidesApp.templates.chooseVideo" : "slidesApp.templates.choosePicture")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setMediaFor(holder.id)} data-testid="holder-from-media">
                        <Library />
                        {t("media.picker.button")}
                      </Button>
                      {holder.holds === "video" ? (
                        <Button size="sm" variant="outline" onClick={() => setYouTubeFor(holder.id)} data-testid="holder-youtube">
                          <SquarePlay />
                          {t("slidesApp.kind.youtube")}
                        </Button>
                      ) : null}
                      {holder.holds === "picture" && freeOn ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setFreeFor(holder.id);
                            setFreePictures(true);
                          }}
                          data-testid="holder-free"
                        >
                          <Images />
                          {t("slidesApp.freePictures")}
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    htmlToSlides
                  )
                }
                slides={doc.slides.filter((one) => one.id !== slide.id).map((one) => ({ id: one.id, name: `${doc.slides.indexOf(one) + 1}. ${deckSlideName(one, t("slidesApp.slide", { n: doc.slides.indexOf(one) + 1 }))}`, hidden: one.hidden }))}
                notice={<ContrastNotice result={chosenContrast} brand={deck.brand} brandColors={brandColors} onFix={(color, result) => changeElements(new Set(selection), (element) => deckFixContrast(element, color, result.under, result.needs, brandColors))} />}
                className="flex-1"
              />
            </CalendarsContext.Provider>
          ) : (
            <SlidePanel key={slide.id} html={htmlToSlides} slide={slide} editable={editable} advanced={advanced} layoutName={slide.layout ? t(`slidesApp.templates.names.${slide.layout}`, { defaultValue: "" }) : null} onLayouts={editable ? () => setPanel("layouts") : null} quizName={slide.quiz ? (quizzes[slide.quiz.quizId]?.name ?? null) : undefined} onQuiz={editable && session.features?.includes("quizzes") ? () => setQuizDialog("change") : null} onChange={(edit, gesture) => changeSlide(slide.id, edit, gesture)} onPicture={(file) => void addPicture(file, slide.id)} className="flex-1" />
          )}
        </aside>
        </FilterFiles.Provider>
      ) : null}

      {freeProviders && freePictures ? (
        <FreePicturesDialog
          deckId={deckId}
          providers={freeProviders}
          open={freePictures}
          onOpenChange={(open) => {
            setFreePictures(open);
            if (!open) setFreeFor(null);
          }}
          onPick={(added, _picture, fill) => (freeFor ? fillHolder(freeFor, added.file, added.credit) : placeFreePicture(added, fill))}
        />
      ) : null}
      {playing ? (
        <DeckPlayer
          document={doc}
          look={look}
          startSlideId={selected}
          deckId={deckId}
          onClose={(slideId) => {
            setPlaying(false);
            if (slideId && slideId !== selected) {
              setSelected(slideId);
              setSelection([]);
            }
          }}
        />
      ) : null}
      {historyOpen ? (
        <DeckHistoryDialog
          deckId={deckId}
          canEdit={editable}
          saved={async () => (await saver.current?.flush()) ?? true}
          onRestored={(next) => {
            setSelection([]);
            setEditing(null);
            opened(next);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      ) : null}
      {printing ? <DeckPrint document={doc} look={printLook} onDone={() => setPrinting(false)} /> : null}
      {mediaFor ? <MediaDialog kind={mediaFor === true ? undefined : heldBy(mediaFor)} teamId={deck.ownerTeamId} organizationId={deck.ownerOrganizationId} canFill={mediaFor === true} onPick={(item, fill) => void placeMedia(item, mediaFor === true ? null : mediaFor, fill)} onClose={() => setMediaFor(null)} /> : null}
      {youtubeFor ? <YouTubeDialog open onOpenChange={(open) => !open && setYouTubeFor(null)} onChoose={(chosen) => placeYouTube(chosen, youtubeFor === true ? null : youtubeFor)} /> : null}
      {quizDialog ? <QuizDialog open onOpenChange={(open) => !open && setQuizDialog(null)} onChoose={placeQuiz} /> : null}
      {passageDialog ? <PassageDialog deckId={deckId} open={passageDialog} onOpenChange={setPassageDialog} onInsert={insertPassage} /> : null}
      {sizeOpen ? (
        <SlideSizeDialog
          open
          size={doc.size}
          slides={doc.slides.length}
          onClose={() => setSizeOpen(false)}
          onChange={(size, fit) => {
            change((document) => ({ ...document, size, slides: deckFitSlides(document.slides, document.size, size, fit) }));
            setSizeOpen(false);
          }}
        />
      ) : null}
      <SaveDialogs
        of="deck"
        clash={saves.clash ? { whole: saves.clash.whole, names: saves.clash.clashes.map((id) => slideTitle(saves.clash!.document, id)) } : null}
        onResolve={saves.resolve}
        leaving={saves.leaving}
        onStay={saves.stay}
        onLeave={saves.leave}
      />
    </div>
  );
}

/** What new shapes are filled with: a calm blue that reads on dark and light slides. */
const SHAPE_FILL = "#3b82f6";

/** Words and lines that show on a slide's background: black on a light one, white otherwise. */
function inkOn(background: string) {
  const hex = deckColor(background, undefined) ?? "#000000";
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!match) return "#ffffff";
  const [r, g, b] = match.slice(1).map((part) => parseInt(part, 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#000000" : "#ffffff";
}

function ToolButton({ label, disabled, onClick, testId, children }: { label: string; disabled?: boolean; onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <Button variant="ghost" size="icon" className="size-8" disabled={disabled} onClick={onClick} aria-label={label} title={label} data-testid={testId}>
      {children}
    </Button>
  );
}
