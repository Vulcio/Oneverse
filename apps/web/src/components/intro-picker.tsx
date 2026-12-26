import { hasIntro, introChords, introPickOf, MAX_INTRO_TIMES, moveIntroEnds, withIntro, type IntroPick, type RenderedChart, type SongDocumentV2 } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { ChevronLeft, ChevronRight, Minus, Pencil, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";

/**
 * The song's intro, picked on its chart (issue #968) by whoever can edit it:
 * a tap on its first chord or line, another on its last, and any tap after
 * moves the nearer end. What's picked is lit on the chart and written out
 * here; saved, it's a section at the top of the song, there to be changed the
 * same way.
 */
export function IntroPicker({
  songVersionId,
  document: song,
  chart,
  area,
  picking,
  onPicking,
  onSaved,
}: {
  songVersionId: string;
  document: SongDocumentV2;
  /** The chart as it's shown, for its chords' names. */
  chart: RenderedChart;
  /** Where it's drawn: the taps come from there. */
  area: RefObject<HTMLElement | null>;
  /** Being picked: the page then shows the chart without the intro it had. */
  picking: boolean;
  onPicking: (picking: boolean) => void;
  onSaved: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const chords = useMemo(() => introChords(song), [song]);
  const ids = useMemo(() => chords.map((chord) => chord.id), [chords]);
  const saved = useMemo(() => introPickOf(song), [song]);
  const [pick, setPick] = useState<IntroPick | null>(null);
  // Proposed, not chosen yet: the first tap starts over from there.
  const proposed = useRef(false);
  const [state, setState] = useState<"" | "saving" | "failed">("");

  function lineOf(lineId: string): Pick<IntroPick, "from" | "to"> | null {
    const own = chords.filter((chord) => chord.lineId === lineId);
    return own.length > 0 ? { from: own[0]!.id, to: own.at(-1)!.id } : null;
  }
  function open() {
    proposed.current = !saved;
    setState("");
    // The first line's chords, what an intro often is.
    setPick(saved ?? { ...lineOf(chords[0]!.lineId)!, times: 1 });
    onPicking(true);
  }
  function close() {
    setPick(null);
    onPicking(false);
  }
  // Another view, or the page left: no longer picking.
  const closing = useRef(onPicking);
  closing.current = onPicking;
  useEffect(() => () => closing.current(false), []);

  function take(tapped: Pick<IntroPick, "from" | "to">) {
    setState("");
    const over = proposed.current;
    proposed.current = false;
    setPick((before) => before && { ...before, ...moveIntroEnds(ids, over ? null : before, tapped) });
  }
  const taking = useRef(take);
  taking.current = take;
  const lineOfRef = useRef(lineOf);
  lineOfRef.current = lineOf;

  // The chart's taps are the picker's while it's open: no diagram, no note.
  useEffect(() => {
    const element = area.current;
    if (!picking || !element) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const chordId = target?.closest<HTMLElement>("[data-chord-ref]")?.dataset.chordRef;
      const lineId = target?.closest<HTMLElement>("[data-line-id]")?.dataset.lineId;
      const tapped = chordId && ids.includes(chordId) ? { from: chordId, to: chordId } : lineId ? lineOfRef.current(lineId) : null;
      event.preventDefault();
      event.stopPropagation();
      if (tapped) taking.current(tapped);
    };
    element.addEventListener("click", onClick, { capture: true });
    element.setAttribute("data-intro-picking", "");
    return () => {
      element.removeEventListener("click", onClick, { capture: true });
      element.removeAttribute("data-intro-picking");
    };
  }, [picking, ids]);

  const from = pick ? ids.indexOf(pick.from) : -1;
  const to = pick ? ids.indexOf(pick.to) : -1;
  const chosen = useMemo(() => (from >= 0 ? ids.slice(from, to + 1) : []), [ids, from, to]);
  // Lit on the chart, the first time each is sung; drawn again after every render, as the chart may have been.
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const lit = new Set(picking ? chosen : []);
    const lines = new Map<string, Element | null>();
    for (const chord of element.querySelectorAll<HTMLElement>("[data-chord-ref]")) {
      const id = chord.dataset.chordRef!;
      const line = chord.closest("[data-line-id]");
      if (!lines.has(id)) lines.set(id, line);
      chord.toggleAttribute("data-intro", lit.has(id) && lines.get(id) === line);
    }
  });

  const names = useMemo(() => {
    const all = new Map<string, string>();
    for (const pass of chart.passes) for (const line of pass.lines) for (const chord of line.chords) if (chord.id) all.set(chord.id, chord.label);
    return all;
  }, [chart]);

  async function save(next: IntroPick | null) {
    setState("saving");
    try {
      await apiClient.updateSongVersion(songVersionId, { ...withIntro(song, next), revision: song.revision });
      await onSaved();
      close();
    } catch {
      setState("failed");
    }
  }

  if (chords.length === 0) return null;
  if (!picking || !pick) {
    if (saved) {
      return (
        <Button type="button" variant="ghost" size="sm" className="self-start text-muted-foreground" onClick={open} data-testid="intro-change">
          <Pencil />
          {t("intro.change")}
        </Button>
      );
    }
    if (hasIntro(song)) return null;
    return (
      <button type="button" onClick={open} className="flex min-h-11 items-center gap-2 self-start rounded-md border border-dashed px-3 text-sm text-muted-foreground hover:border-primary hover:text-foreground [&_svg]:size-4" title={t("intro.addHint")} data-testid="intro-add">
        <Plus />
        {t("intro.add")}
      </button>
    );
  }

  const nudge = (end: "from" | "to", by: 1 | -1) => {
    proposed.current = false;
    setPick({ ...pick, [end]: ids[(end === "from" ? from : to) + by]! });
  };
  const busy = state === "saving";
  return (
    <div className="sticky top-14 z-20 flex flex-col gap-3 rounded-lg border bg-background p-3 shadow-md" role="group" aria-label={t("intro.title")} data-testid="intro-picker" data-from={from} data-to={to}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t("intro.title")}</p>
          <p className="text-xs text-muted-foreground">{t("intro.hint")}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="-mt-1 -mr-1 shrink-0" onClick={close} aria-label={t("common.cancel")} data-testid="intro-cancel">
          <X />
        </Button>
      </div>
      <p className="max-h-20 overflow-y-auto text-lg leading-snug font-semibold text-primary" data-testid="intro-chords">
        {chosen.map((id) => names.get(id) ?? "").join("  ")}
        {pick.times > 1 ? <span className="ml-2 text-muted-foreground">×{pick.times}</span> : null}
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Stepper label={t("intro.start")} back={{ label: t("intro.startEarlier"), onClick: () => nudge("from", -1), disabled: from <= 0 }} on={{ label: t("intro.startLater"), onClick: () => nudge("from", 1), disabled: from >= to }} icons={[<ChevronLeft key="b" />, <ChevronRight key="o" />]} testId="intro-start" />
        <Stepper label={t("intro.end")} back={{ label: t("intro.endEarlier"), onClick: () => nudge("to", -1), disabled: to <= from }} on={{ label: t("intro.endLater"), onClick: () => nudge("to", 1), disabled: to >= ids.length - 1 }} icons={[<ChevronLeft key="b" />, <ChevronRight key="o" />]} testId="intro-end" />
        <Stepper
          label={t("intro.times", { count: pick.times })}
          back={{ label: t("intro.fewer"), onClick: () => setPick({ ...pick, times: pick.times - 1 }), disabled: pick.times <= 1 }}
          on={{ label: t("intro.more"), onClick: () => setPick({ ...pick, times: pick.times + 1 }), disabled: pick.times >= MAX_INTRO_TIMES }}
          icons={[<Minus key="b" />, <Plus key="o" />]}
          testId="intro-times"
        />
        <div className="ml-auto flex items-center gap-2">
          {saved ? (
            <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void save(null)} data-testid="intro-remove">
              {t("intro.remove")}
            </Button>
          ) : null}
          <Button type="button" disabled={busy} onClick={() => void save(pick)} data-testid="intro-save">
            {t("intro.save")}
          </Button>
        </div>
      </div>
      {state === "failed" ? (
        <p className="text-xs text-destructive" role="alert">
          {t("intro.failed")}
        </p>
      ) : null}
    </div>
  );
}

type Step = { label: string; onClick: () => void; disabled: boolean };

/** One thing moved a step either way: an end by a chord, or how many times. */
function Stepper({ label, back, on, icons, testId }: { label: string; back: Step; on: Step; icons: [ReactNode, ReactNode]; testId: string }) {
  const button = (step: Step, icon: ReactNode, id: string) => (
    <Button type="button" variant="outline" size="icon" className="pointer-coarse:size-11" onClick={step.onClick} disabled={step.disabled} aria-label={step.label} title={step.label} data-testid={`${testId}-${id}`}>
      {icon}
    </Button>
  );
  return (
    <div className="flex items-center gap-1.5">
      {button(back, icons[0], "less")}
      <span className="min-w-14 text-center text-sm">{label}</span>
      {button(on, icons[1], "more")}
    </div>
  );
}
