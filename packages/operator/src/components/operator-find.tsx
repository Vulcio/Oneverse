import type { ScreenSlide, SetlistOfflineCopy, SetlistSongView } from "@oneverse/core";
import { BookOpen, ListPlus, Loader2, Music, Plus, Presentation, Search, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { CommandDialog } from "@oneverse/ui/components/command";
import { Input } from "@oneverse/ui/components/input";
import { Kbd } from "@oneverse/ui/components/kbd";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";
import { setItemView } from "@oneverse/screen/lib/set-items";
import type { OperatorFinding } from "../host";
import { useConsole } from "../lib/console";
import { FOUND_ITEM, readFound, useFinding, type Found, type FoundKind } from "../lib/find";
import { AccessQuestion } from "./operator-access";
import { StagePicture, useMainLook } from "./operator-program";
import { NoWords, useStepLabel } from "./operator-slides";

const ICONS: Record<FoundKind, LucideIcon> = { songs: Music, bible: BookOpen, decks: Presentation };
const ALL: FoundKind[] = ["songs", "bible", "decks"];

/** The Bible's version, for a passage: the ones the server has in the language, picked once for this device. */
function VersionPicker({ bible }: { bible: ReturnType<typeof useFinding>["bible"] }) {
  const { t } = useTranslation();
  if (bible.versions.length < 2) return null;
  return (
    <NativeSelect value={bible.version?.key ?? ""} onChange={(event) => bible.setVersion(bible.versions.find((one) => one.key === event.target.value)!)} aria-label={t("screens.operator.find.version")} compact data-testid="operator-find-version">
      {bible.versions.map((one) => (
        <option key={one.key} value={one.key}>
          {one.abbreviation ?? one.name}
        </option>
      ))}
    </NativeSelect>
  );
}

/**
 * The sidebar's Songs, Bible and Slides (issue #1025): something nobody
 * planned, found and pressed, goes after the item on the screens for now and
 * is looked at there - the screens change only once one of its slides is
 * pressed. Next then brings the set back where it was left.
 */
export function FindPanel({ kind, onAdded }: { kind: FoundKind; onAdded?: () => void }) {
  const { t } = useTranslation();
  const { unplanned } = useConsole();
  if (!unplanned.finding) return <p className="text-sm text-muted-foreground" data-testid="operator-find-off">{t("screens.operator.find.off")}</p>;
  return <FindList key={kind} kind={kind} finding={unplanned.finding} onAdded={onAdded} />;
}

function FindList({ kind, finding, onAdded }: { kind: FoundKind; finding: OperatorFinding; onAdded?: () => void }) {
  const { t } = useTranslation();
  const { copy, unplanned } = useConsole();
  const [query, setQuery] = useState("");
  const kinds = useMemo(() => [kind], [kind]);
  const { found, searching, bible, hasDecks } = useFinding(finding, copy.set.id, query, kinds);
  const input = useRef<HTMLInputElement>(null);
  const Icon = ICONS[kind];
  const pick = async (one: Found) => {
    if (one.types) {
      setQuery(one.types);
      input.current?.focus();
    } else if (one.item && (await unplanned.add(one.item, one.label, { slide: null }))) onAdded?.();
  };
  return (
    <div className="flex min-h-0 flex-col gap-2" data-testid="operator-find-panel" data-kind={kind}>
      <AccessQuestion />
      <div className="flex items-center gap-1.5">
        <Input ref={input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t(`screens.operator.find.placeholder.${kind}`)} aria-label={t(`screens.operator.find.placeholder.${kind}`)} type="search" data-testid="operator-find-field" />
        {kind === "bible" ? <VersionPicker bible={bible} /> : null}
      </div>
      <p className="text-xs text-muted-foreground">{t("screens.operator.find.hint")}</p>
      {unplanned.error ? <p role="alert" className="text-sm text-destructive">{unplanned.error}</p> : null}
      <ul className="flex flex-col gap-0.5">
        {found.map((one) => (
          <li key={one.key}>
            <button type="button" disabled={unplanned.busy} onClick={() => void pick(one)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-60" data-testid="operator-find-result">
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{one.label}</span>
                {one.detail ? <span className="block truncate text-xs text-muted-foreground">{one.detail}</span> : null}
              </span>
              {one.item ? <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
            </button>
          </li>
        ))}
      </ul>
      {!found.length && !searching ? <p className="text-sm text-muted-foreground">{kind === "bible" && bible.none ? t("sets.passage.noBibles") : kind === "decks" && !hasDecks ? t("screens.operator.find.noDecks") : query.trim() || kind === "decks" ? t("screens.operator.find.nothing") : kind === "bible" ? t("screens.operator.find.typePassage") : null}</p> : null}
    </div>
  );
}

/**
 * Advanced's search (issue #1025, Ctrl K): anything to show, whatever its
 * kind, with its slides seen here before the screens have it. Enter puts it
 * up, from the slide picked; "Back to the set" returns to where the set was.
 */
export function FindDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const { unplanned } = useConsole();
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title={t("screens.operator.find.title")} className="h-[min(44rem,calc(100dvh-1.5rem))] max-w-5xl sm:top-[6vh] sm:max-h-[88vh]">
      {open && unplanned.finding ? <FindAll finding={unplanned.finding} onClose={() => onOpenChange(false)} /> : null}
    </CommandDialog>
  );
}

function FindAll({ finding, onClose }: { finding: OperatorFinding; onClose: () => void }) {
  const { t } = useTranslation();
  const { copy, moves, unplanned } = useConsole();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FoundKind | "all">("all");
  const kinds = useMemo(() => (filter === "all" ? ALL : [filter]), [filter]);
  const { found, searching, bible, hasDecks } = useFinding(finding, copy.set.id, query, kinds);
  const [pickedKey, setPicked] = useState<string | null>(null);
  const picked = found.find((one) => one.key === pickedKey) ?? found[0] ?? null;
  const { view, slides, failed } = useFoundView(finding, copy, picked);
  const [slide, setSlide] = useState(0);
  useEffect(() => setSlide(0), [picked?.key]);
  useEffect(() => unplanned.forgetError(), [query]);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const show = async (from = slide) => {
    if (picked?.item && (await unplanned.add(picked.item, picked.label, { slide: from, search: true }))) onClose();
  };
  const add = async () => {
    if (picked?.item && (await unplanned.add(picked.item, picked.label, { slide: null, planned: true, search: true }))) onClose();
  };
  const ready = !!picked?.item && !unplanned.busy;
  const typeOn = (text: string) => {
    setQuery(text);
    input.current?.focus();
  };
  // The arrows go down the list from the field, each result seen beside it; Enter puts up what's seen - never what's
  // still being looked for - or types a book's name.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const at = found.indexOf(picked!);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const to = found[Math.max(0, Math.min(found.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))];
      if (to) {
        setPicked(to.key);
        document.getElementById(`${listId}-${to.key}`)?.scrollIntoView({ block: "nearest" });
      }
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      if (picked?.types) typeOn(picked.types);
      else if (moves.canPresent && !searching && view && slides.length) void show();
    } else return;
    event.preventDefault();
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AccessQuestion search />
      <div className="flex items-center gap-2 border-b px-3">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={picked ? `${listId}-${picked.key}` : undefined}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPicked(null);
          }}
          onKeyDown={onKeyDown}
          placeholder={t("screens.operator.find.field")}
          aria-label={t("screens.operator.find.field")}
          className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          data-testid="operator-find-input"
        />
        <VersionPicker bible={bible} />
      </div>
      <div className="flex shrink-0 flex-wrap gap-1 border-b px-3 py-2" role="group" aria-label={t("screens.operator.find.kinds")}>
        {(["all", ...ALL] as const)
          .filter((one) => one !== "decks" || hasDecks)
          .map((one) => (
            <Button key={one} size="sm" variant={filter === one ? "secondary" : "ghost"} className="h-7" aria-pressed={filter === one} onClick={() => setFilter(one)} data-testid={`operator-find-${one}`}>
              {t(`screens.operator.find.kind.${one}`)}
            </Button>
          ))}
      </div>
      <div className="grid min-h-0 flex-1 md:grid-cols-[18rem_minmax(0,1fr)]">
        <div id={listId} role="listbox" aria-label={t("screens.operator.find.title")} className="min-h-0 overflow-y-auto border-r p-1.5 max-md:max-h-48 max-md:border-r-0 max-md:border-b">
          {found.map((one) => {
            const Icon = ICONS[one.kind];
            const on = one.key === picked?.key;
            return (
              <div
                key={one.key}
                id={`${listId}-${one.key}`}
                role="option"
                aria-selected={on}
                onClick={() => (one.types ? typeOn(one.types) : setPicked(one.key))}
                onDoubleClick={() => moves.canPresent && slides.length > 0 && void show()}
                className={cn("flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm select-none", on ? "bg-accent text-accent-foreground" : "hover:bg-muted")}
                data-testid="operator-found"
                data-picked={on ? "" : undefined}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{one.label}</span>
                  {one.detail ? <span className="block truncate text-xs text-muted-foreground">{one.detail}</span> : null}
                </span>
              </div>
            );
          })}
          {!found.length && !searching ? <p className="p-3 text-sm text-muted-foreground">{t("screens.operator.find.nothing")}</p> : null}
        </div>
        <div className="flex min-h-0 flex-col gap-3 p-4" data-testid="operator-find-preview">
          {picked?.item ? (
            <>
              <div className="flex items-baseline gap-2">
                <h2 className="min-w-0 truncate text-base font-semibold">{picked.label}</h2>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{t("screens.operator.find.onlyYou")}</span>
              </div>
              {view ? (
                <Preview view={view} copy={copy} slides={slides} slide={slide} onSlide={setSlide} onShow={(index) => void show(index)} />
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">{failed ?? <Loader2 className="size-5 animate-spin" aria-label={t("common.loading")} />}</div>
              )}
              {unplanned.error ? <p role="alert" className="text-sm text-destructive">{unplanned.error}</p> : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button size="lg" disabled={!ready || !moves.canPresent || !slides.length} onClick={() => void show()} data-testid="operator-find-show">
                  {t("screens.operator.find.show")}
                  <Kbd>Enter</Kbd>
                </Button>
                <Button size="lg" variant="outline" disabled={!ready} onClick={() => void add()} data-testid="operator-find-add">
                  <ListPlus />
                  {t("screens.operator.find.add")}
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
              <Search className="size-6" aria-hidden />
              {t("screens.operator.find.start")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The slide picked as the screens would draw it, and all of them beside it. */
function Preview({ view, copy, slides, slide, onSlide, onShow }: { view: SetlistSongView; copy: SetlistOfflineCopy; slides: ScreenSlide[]; slide: number; onSlide: (slide: number) => void; onShow: (slide: number) => void }) {
  const { t } = useTranslation();
  const look = useMainLook();
  const labelOf = useStepLabel();
  const withIt = useMemo(() => ({ ...copy, songs: [...copy.songs, view] }), [copy, view]);
  return (
    <div className="grid min-h-0 flex-1 gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <StagePicture copy={withIt} presenting={{ itemId: FOUND_ITEM, slide, black: false }} look={look} className="self-start" />
      <ul className="flex min-h-0 flex-col gap-1.5 overflow-y-auto">
        {slides.length === 0 ? <li className="text-sm text-muted-foreground">{t(view.passage && !view.passage.projection ? "sets.passage.notProjected" : "screens.operator.find.noSlides")}</li> : null}
        {slides.map((one, index) =>
          one.aside ? null : (
            <li key={index}>
              <button type="button" onClick={() => onSlide(index)} onDoubleClick={() => onShow(index)} aria-pressed={slide === index} className={cn("w-full rounded-md border px-2.5 py-1.5 text-left text-sm", slide === index ? "border-primary bg-primary/10" : "hover:bg-muted")} data-testid="operator-find-slide">
                {one.lines.length ? <span className="line-clamp-2 whitespace-pre-line">{one.lines.join("\n")}</span> : one.deck ? [t("screens.slideNumber", { number: index + 1 }), labelOf(view.deck ?? null, one)?.said].filter(Boolean).join(" · ") : <NoWords />}
              </button>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

/** What's picked, read once it stays picked a moment. */
function useFoundView(finding: OperatorFinding, copy: SetlistOfflineCopy, picked: Found | null) {
  const [read, setRead] = useState<{ key: string; view: SetlistSongView | null; failed: string | null } | null>(null);
  useEffect(() => {
    if (!picked?.item) return;
    let live = true;
    const timer = setTimeout(() => {
      readFound(finding, copy, picked).then(
        (view) => live && setRead({ key: picked.key, view, failed: null }),
        (err: unknown) => live && setRead({ key: picked.key, view: null, failed: err instanceof Error ? err.message : String(err) }),
      );
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [finding, picked?.key]);
  const now = read && read.key === picked?.key ? read : null;
  const slides = useMemo(() => (now?.view ? setItemView(now.view).slides : []), [now?.view]);
  return { view: now?.view ?? null, slides, failed: now?.failed ?? null };
}
