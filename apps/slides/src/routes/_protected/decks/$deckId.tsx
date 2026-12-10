import { ApiError, deckFixContrast, deckTextContrast, deckAlign, deckArrange, deckColor, deckDistribute, deckGroup, deckPictureForCrop, deckUngroup, deckFillHolder, deckFitSlides, type DeckAlign, deckCopies, deckSlideName, deckPassageKey, generateId, ID_PREFIXES, newDeckSlide, type Brand, type DeckDetail, type DeckDocument, type DeckElement, type DeckFileView, type DeckFreePictureAdded, type DeckPassages, type DeckSlide, type FreePictureProviders } from "@oneverse/core";
import type { Editor } from "@tiptap/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, Video, Ratio, Check, Contrast, Play, Circle, Ellipsis, FileUp, ImagePlus, Images, Minus, MoveRight, Palette, Redo2, Square, Stamp, Trash2, Type, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useDeckLook } from "@oneverse/screen/lib/deck-brand";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Spinner } from "@oneverse/ui/components/spinner";
import { toast } from "@oneverse/ui/components/toast";
import { DeckTextEditor } from "#/components/deck-text-editor";
import { ElementPanel } from "#/components/element-panel";
import { FreePicturesDialog } from "#/components/free-pictures";
import { PassageDialog, type PassageInserted } from "#/components/passage-dialog";
import { DeckPlayer } from "#/components/deck-player";
import { ImportSummary } from "#/components/import-summary";
import { ContrastCheck, ContrastNotice, deckContrastIssues, usePictureSampler } from "#/components/contrast-check";
import { SlideCanvas } from "#/components/slide-canvas";
import { SlideList } from "#/components/slide-list";
import { SlideSizeDialog } from "#/components/slide-size";
import { TemplatePicker } from "#/components/template-picker";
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
/** Changes to the same field this close together are undone as one. */
const FIELD_PAUSE_MS = 1500;
/** How many changes can be undone. */
const HISTORY = 200;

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
  const [fontsOpen, setFontsOpen] = useState(false);
  const [contrastOpen, setContrastOpen] = useState(false);
  const [sizeOpen, setSizeOpen] = useState(false);
  /** What's chosen once another slide shows (a text gone to from Check contrast). */
  const chooseOnSlide = useRef<string[] | null>(null);
  // The document as last changed here, and whether it's changed since it was sent.
  const latest = useRef<DeckDocument | null>(null);
  const changedSince = useRef(false);
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const elementPicture = useRef<HTMLInputElement>(null);
  const holderInput = useRef<HTMLInputElement>(null);
  // The template's place a picture or video is being chosen for (issue #680).
  const filling = useRef<string | null>(null);
  const [freeFor, setFreeFor] = useState<string | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [deleting, setDeleting] = useState(false);
  // What can be undone and redone (issue #648): whole documents, a drag or a field's typing as one step.
  const past = useRef<DeckDocument[]>([]);
  const future = useRef<DeckDocument[]>([]);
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

  const opened = useCallback((next: DeckDetail) => {
    setDeck(next);
    if (next.passages) setPassages(next.passages);
    setDoc(next.document);
    latest.current = next.document;
    changedSince.current = false;
    setDirty(false);
    past.current = [];
    future.current = [];
    lastGesture.current = null;
    setHistory({ undo: false, redo: false });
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

  /** The document shown and saved a moment after the last change. */
  const commit = useCallback(
    (next: DeckDocument) => {
      latest.current = next;
      changedSince.current = true;
      setDoc(next);
      setDirty(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    [save],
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
        past.current = [...past.current.slice(1 - HISTORY), previous];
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
      const target = from.at(-1);
      if (!target || !latest.current) return;
      from.pop();
      to.push(latest.current);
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

  const addSlide = (slide: DeckSlide) => addSlides([slide]);
  /** Slides added after the chosen one (a template's, issue #680), the first of them chosen. */
  const addSlides = (added: DeckSlide[]) => {
    if (!added.length) return;
    change((document) => {
      const at = document.slides.findIndex((one) => one.id === selected);
      const slides = [...document.slides];
      slides.splice(at < 0 ? slides.length : at + 1, 0, ...added);
      return { ...document, slides };
    });
    setSelected(added[0]!.id);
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
  // What the slides are drawn with: the deck's files, and its brand kit worked out once for the stage and the text editor.
  const files = deck?.files;
  const brand = deck?.brand ?? null;
  const look = useDeckLook(useMemo(() => ({ files: files ?? [], brand, passages, placeholders: true }), [files, brand, passages]));
  const { sampler } = usePictureSampler(useMemo(() => files ?? [], [files]));
  const brandColors = useMemo(() => look.brandColors ?? {}, [look.brandColors]);
  const chosenText = slide && selection.length === 1 ? (slide.elements.find((element) => element.id === selection[0] && (element.kind === "text" || element.kind === "passage")) ?? null) : null;
  const chosenHolder = slide && selection.length === 1 ? slide.elements.find((element) => element.id === selection[0]) : undefined;
  const holder = chosenHolder?.kind === "shape" && chosenHolder.holds ? chosenHolder : null;
  const chosenContrast = slide && chosenText && doc ? deckTextContrast(slide, chosenText, doc.size, brandColors, sampler) : null;
  const contrastIssues = useMemo(() => (contrastOpen && doc ? deckContrastIssues(doc, brandColors, sampler) : []), [contrastOpen, doc, brandColors, sampler]);
  const slideId = selected;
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
    changeSlide(slideId, (current) => ({ ...current, elements: current.elements.filter((element) => !ids.has(element.id)) }));
    setSelection([]);
    setEditing(null);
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
      const font = deck?.brand?.fonts.body ? { font: "brand:body" } : {};
      addElements([{ id, kind: "text", x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h, paragraphs: [{ runs: [] }], size: Math.round(height * 0.05), color: ink, valign: "top", ...font }], true);
    } else if (kind === "line" || kind === "arrow") {
      const w = Math.round(width * 0.3);
      addElements([{ id, kind: "shape", shape: "line", x: Math.round((width - w) / 2), y: Math.round(height / 2), w, h: 0, stroke: ink, strokeWidth: Math.max(2, Math.round(height / 180)), ...(kind === "arrow" ? { end: { kind: "triangle", width: "medium", length: "medium" } } : {}) }]);
    } else {
      const side = Math.round(height * 0.3);
      addElements([{ id, kind: "shape", shape: kind, x: Math.round((width - side) / 2), y: Math.round((height - side) / 2), w: side, h: side, fill: SHAPE_FILL }]);
    }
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
  const insertPassage = (inserted: PassageInserted) => {
    if (!doc) return;
    const { width, height } = doc.size;
    const background = slide?.background ?? newDeckSlide().background;
    const ink = inkOn(background.color);
    const font = deck?.brand?.fonts.body ? { font: "brand:body" } : {};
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
    change((document) => {
      const at = document.slides.findIndex((one) => one.id === selected);
      const next = [...document.slides];
      next.splice(at < 0 ? next.length : at + 1, 0, ...slides);
      return { ...document, slides: next };
    });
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
    if (playing) return;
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
  const index = slide ? doc.slides.indexOf(slide) : -1;
  const editable = deck.canEdit;

  return (
    <main className="flex h-[calc(100dvh-3.5rem)] flex-col">
      {/* The deck's bar: back, its name, whether it's saved, what can be added. */}
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <Button variant="ghost" size="icon" render={<Link to="/decks" />} aria-label={t("slidesApp.allDecks")} title={t("slidesApp.allDecks")}>
          <ArrowLeft />
        </Button>
        <Input key={deck.name} defaultValue={deck.name} disabled={!editable} onBlur={(event) => void rename(event.target.value)} onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()} className="h-8 w-auto max-w-xs min-w-32 flex-1 basis-48 font-medium" aria-label={t("slidesApp.name")} data-testid="deck-name" />
        <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="deck-saved" data-state={saving || dirty ? "saving" : "saved"}>
          {editable ? (
            saving || dirty ? (
              t("slidesApp.saving")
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
        {editable && brands && (brands.length > 0 || deck.brand) ? (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Palette className="size-4" />
            <span className="sr-only">{t("slidesApp.brand")}</span>
            <NativeSelect compact className="max-w-40" value={deck.brand?.id ?? ""} onChange={(event) => void chooseBrand(event.target.value || null)} aria-label={t("slidesApp.brand")} data-testid="deck-brand">
              <option value="">{t("slidesApp.noBrand")}</option>
              {deck.brand && !brands.some((one) => one.id === deck.brand!.id) ? <option value={deck.brand.id}>{deck.brand.name}</option> : null}
              {brands.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name} · {one.owner.name}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : null}
        <span className="flex-1" />
        {editable && slide ? (
          // What can be put on the slide (issue #648).
          <div className="flex items-center gap-0.5 rounded-md border p-0.5" role="toolbar" aria-label={t("slidesApp.insert")} data-testid="insert-bar">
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
            <ToolButton label={t("slidesApp.kind.picture")} onClick={() => elementPicture.current?.click()} testId="insert-picture">
              <ImagePlus />
            </ToolButton>
            {freeProviders && (freeProviders.pexels || freeProviders.pixabay) ? (
              <ToolButton label={t("slidesApp.freePictures")} onClick={() => setFreePictures(true)} testId="insert-free-picture">
                <Images />
              </ToolButton>
            ) : null}
            <ToolButton label={t("slidesApp.passage")} onClick={() => setPassageDialog(true)} testId="insert-passage">
              <BookOpen />
            </ToolButton>
            {deck.brand?.logos.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-8" aria-label={t("slidesApp.logo")} title={t("slidesApp.logo")} data-testid="insert-logo" />}>
                  <Stamp />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {deck.brand.logos.map((logo) => (
                    <DropdownMenuItem key={logo.id} onClick={() => void insertLogo(logo.id)} data-testid="insert-logo-item">
                      <img src={logo.url} alt="" className="h-6 w-10 rounded bg-muted object-contain" />
                      {t(`brands.assetKinds.${logo.kind}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <input
              ref={elementPicture}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void insertPicture(file);
              }}
              data-testid="insert-picture-file"
            />
            <input
              ref={holderInput}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void uploadForHolder(file);
              }}
              data-testid="holder-file"
            />
          </div>
        ) : null}
        {doc.slides.some((one) => !one.hidden) ? (
          <Button size="sm" variant="outline" onClick={() => setPlaying(true)} title={t("slidesApp.playHint")} data-testid="deck-play">
            <Play />
            {t("slidesApp.play")}
          </Button>
        ) : null}
        {editable ? (
          <>
            <TemplatePicker
              size={doc.size}
              brand={deck.brand ?? null}
              onAdd={addSlides}
              onTitle={() => addSlide(newDeckSlide({ elements: [titleBox(doc.size, t("slidesApp.titlePlaceholder"), deck.brand?.fonts.heading ? { font: "brand:heading" } : {})] }))}
              onPicture={() => pictureInput.current?.click()}
            />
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
            <input
              ref={importInput}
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
            {/* What's done to the whole deck, less often: in a menu, so the bar fits on a laptop. */}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-8" aria-label={t("slidesApp.more")} title={t("slidesApp.more")} data-testid="deck-more" />}>
                {importing ? <Spinner /> : <Ellipsis />}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={importing || (!!deck.importing && deck.importing.state !== "failed" && deck.importing.state !== "done")} onClick={() => importInput.current?.click()} data-testid="deck-import">
                  <FileUp />
                  {t("slidesApp.importFile")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setSizeOpen(true)} data-testid="deck-size">
                  <Ratio />
                  {t("slidesApp.size.menu")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setContrastOpen(true)} data-testid="deck-contrast">
                  <Contrast />
                  {t("slidesApp.contrast.menu")}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!!deck.importing} onClick={() => setFontsOpen(true)} data-testid="deck-fonts">
                  <Type />
                  {t("slidesApp.summary.fontsMenu")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)} data-testid="deck-delete">
                  <Trash2 />
                  {t("slidesApp.deleteDeck")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Dialog open={deleting} onOpenChange={setDeleting}>
              <DialogContent className="sm:max-w-md" data-testid="deck-delete-dialog">
                <DialogHeader>
                  <DialogTitle>{t("slidesApp.deleteDeckTitle", { name: deck.name })}</DialogTitle>
                  <DialogDescription>{t("slidesApp.deleteDeckConfirm")}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setDeleting(false)}>
                    {t("common.cancel")}
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={async () => {
                      await apiClient.deleteDeck(deckId);
                      await navigate({ to: "/decks" });
                    }}
                    data-testid="deck-delete-confirm"
                  >
                    {t("slidesApp.delete")}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        ) : null}
      </div>
      {freeProviders && freePictures ? <FreePicturesDialog deckId={deckId} providers={freeProviders} open={freePictures} onOpenChange={(open) => {
            setFreePictures(open);
            if (!open) setFreeFor(null);
          }} onPick={(added, _picture, fill) => (freeFor ? fillHolder(freeFor, added.file, added.credit) : placeFreePicture(added, fill))} /> : null}
      {playing ? (
        <DeckPlayer
          document={doc}
          look={look}
          startSlideId={selected}
          onClose={(slideId) => {
            setPlaying(false);
            if (slideId && slideId !== selected) {
              setSelected(slideId);
              setSelection([]);
            }
          }}
        />
      ) : null}
      {passageDialog ? <PassageDialog deckId={deckId} open={passageDialog} onOpenChange={setPassageDialog} onInsert={insertPassage} /> : null}
      {sizeOpen ? (
        <SlideSizeDialog
          open
          size={doc.size}
          slides={doc.slides.length}
          onClose={() => setSizeOpen(false)}
          onChange={(size, mode) => {
            change((document) => ({ ...document, size, slides: deckFitSlides(document.slides, document.size, size, mode) }));
            setSizeOpen(false);
          }}
        />
      ) : null}
      {contrastOpen ? (
        <ContrastCheck
          issues={contrastIssues}
          onGoTo={(slideId, elementId) => {
            if (slideId === selected) setSelection([elementId]);
            else {
              chooseOnSlide.current = [elementId];
              setSelected(slideId);
            }
          }}
          onClose={() => setContrastOpen(false)}
        />
      ) : null}
      {deck.importing || fontsOpen ? (
        <ImportSummary
          importing={deck.importing}
          document={doc}
          onGoTo={setSelected}
          onChange={(edit) => change(edit)}
          onClose={() => {
            setFontsOpen(false);
            if (!deck.importing) return;
            setDeck((current) => (current ? { ...current, importing: null } : current));
            apiClient.closeDeckImport(deckId).catch(() => undefined);
          }}
        />
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-[9rem_1fr] md:grid-cols-[12rem_1fr] lg:grid-cols-[13rem_1fr_20rem]">
        <SlideList
          document={doc}
          files={deck.files}
          brand={deck.brand}
          passages={passages}
          selected={selected}
          editable={editable}
          onSelect={setSelected}
          onChange={change}
        />
        <section className="flex min-w-0 flex-col items-center justify-center gap-3 overflow-auto bg-muted/40 p-4 md:p-8">
          {slide ? (
            <>
              <SlideCanvas
                deck={doc}
                slide={slide}
                look={look}
                editable={editable}
                selection={selection}
                editing={editing}
                onSelect={setSelection}
                onEdit={edit}
                onChange={(edit, gesture) => changeSlide(slide.id, edit, gesture)}
                editor={(element) => <DeckTextEditor key={element.id} element={element} look={look} onReady={setTextEditor} onDone={() => setEditing(null)} onChange={(paragraphs) => changeElements(new Set([element.id]), (current) => (current.kind === "text" ? { ...current, paragraphs } : current), `text-${element.id}`)} />}
              />
              <p className="text-xs text-muted-foreground">
                {t("slidesApp.slide", { n: index + 1 })} · {deckSlideName(slide, t("slidesApp.slide", { n: index + 1 }))}
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">{t("slidesApp.noSlides")}</p>
          )}
        </section>
        {slide && selection.length && editable ? (
          <ElementPanel
            elements={slide.elements.filter((element) => selection.includes(element.id))}
            brand={deck.brand}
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
            fill={holder ? (
              <div className="flex flex-col gap-2" data-testid="holder-fill">
                <p className="text-xs text-muted-foreground">{t(holder.holds === "video" ? "slidesApp.templates.videoPlace" : "slidesApp.templates.picturePlace")}</p>
                <Button size="sm" variant="outline" onClick={() => chooseFor(holder.id)} data-testid="holder-choose">
                  {holder.holds === "video" ? <Video /> : <ImagePlus />}
                  {t(holder.holds === "video" ? "slidesApp.templates.chooseVideo" : "slidesApp.templates.choosePicture")}
                </Button>
                {holder.holds === "picture" && freeProviders && (freeProviders.pexels || freeProviders.pixabay) ? (
                  <Button size="sm" variant="outline" onClick={() => { setFreeFor(holder.id); setFreePictures(true); }} data-testid="holder-free">
                    <Images />
                    {t("slidesApp.freePictures")}
                  </Button>
                ) : null}
              </div>
            ) : null}
            notice={<ContrastNotice result={chosenContrast} brand={deck.brand} brandColors={brandColors} onFix={(color, result) => changeElements(new Set(selection), (element) => deckFixContrast(element, color, result.under, result.needs, brandColors))} />}
            className="col-span-2 border-t lg:col-span-1 lg:border-t-0 lg:border-l"
          />
        ) : slide ? (
          <SlidePanel
            key={slide.id}
            slide={slide}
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
