import type { TFunction } from "i18next";
import { chordRowLabel, prettyChord, chordRowShowsShapes, layoutChordLine, type ChartCell, type ChordRow as ChordRowSettings, type SecondChordRow, renderChart, type RenderedChart, type RenderedChord, type ChordFamily, type RenderedLine, type RenderedPass, type SectionInstance, type SectionV2, type NoteAnchor, passName } from "@oneverse/core";
import { AlertTriangle } from "lucide-react";
import { Fragment, useDeferredValue, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ChartColumns } from "../lib/chart-columns";
import type { ChartChorusAgainValue, ChartCurrentValue, ChartLookValue, ChartSectionColorsValue, DisplayFontValue, DisplaySpacingValue } from "@oneverse/core";
import { cn } from "@oneverse/ui/lib/utils";

/** A pass's heading, by the one rule (issue #344, passName()): its own label, else its section's name - "Chorus", "Verse 2"; null for a kind that has none. */
export function passLabel(pass: RenderedPass, t: TFunction): string | null {
  return passName(pass, pass.section, pass.section.number, (type) => t(`chart.sections.${type}`));
}

/**
 * The passes, each sung again straight after the same way folded into the
 * one before (×4): the same section, words, chords and key, with nothing of
 * its own to say (a name, a key change, a note). `same` adds what else must
 * match (the notes on it).
 */
export function foldRepeatedPasses(passes: RenderedPass[], same: (a: RenderedPass, b: RenderedPass) => boolean = () => true): { pass: RenderedPass; folded: RenderedPass[] }[] {
  const groups: { pass: RenderedPass; folded: RenderedPass[] }[] = [];
  for (const pass of passes) {
    const last = groups.at(-1);
    if (last && repeatsRendered(last.pass, pass) && same(last.pass, pass)) last.folded.push(pass);
    else groups.push({ pass, folded: [] });
  }
  return groups;
}

function repeatsRendered(a: RenderedPass, b: RenderedPass): boolean {
  return (
    a.section.id === b.section.id &&
    (b.label == null || b.label === a.label) &&
    !b.keyChange &&
    !b.note &&
    a.transpose === b.transpose &&
    a.changed === b.changed &&
    a.differs === b.differs &&
    a.partial === b.partial &&
    a.tempo === b.tempo &&
    a.key === b.key &&
    JSON.stringify(a.timeSignature ?? null) === JSON.stringify(b.timeSignature ?? null) &&
    a.problems.length === 0 &&
    b.problems.length === 0 &&
    JSON.stringify(a.lines) === JSON.stringify(b.lines)
  );
}

/** Where a pass is on a chart: its own block, or the one it's folded into (×4). */
export function passSelector(passId: string): string {
  const id = CSS.escape(passId);
  return `[data-pass="${id}"], [data-folded~="${id}"]`;
}

/** A chart of sections as written (the song editor's preview, a review): no arrangement, no player's view. */
export function chartOfSections(sections: SectionV2[], flow: SectionInstance[] = [], key: string | null = null): RenderedChart {
  return renderChart({ $schema: "song-document/v2", revision: 0, defaults: { key }, sections, flow }, null);
}

/** About a line with its chords, for how many a screen may show. */
const LINE_PX = 44;
const never = () => () => {};

/**
 * How many passes to draw in full now (issue #982): on a song just opened in
 * the browser, those the screen may show, then all of them straight after, in
 * a render a tap can interrupt - a long chart held an old tablet up for as
 * long as it took to draw. The server's page has them all.
 */
function usePassesDrawn(chart: RenderedChart, drawFirst: "screen" | "all" | "none"): number {
  const fromServer = useSyncExternalStore(never, () => false, () => true);
  const [first] = useState(() => {
    if (fromServer || drawFirst === "all") return Infinity;
    if (drawFirst === "none") return 0;
    let room = Math.ceil(window.innerHeight / LINE_PX);
    const fit = chart.passes.findIndex((pass) => (room -= pass.lines.length + 1) <= 0);
    return fit === -1 ? Infinity : fit + 1;
  });
  return useDeferredValue(Infinity, first);
}

/**
 * Read-only chord chart, drawn from renderChart() (so it's the song as the
 * arrangement plays it and this player reads it): chords above the
 * characters they're pinned to, spaced so chords close together never
 * overlap (see layoutChordLine and docs/song-document-v2.md, "Rendering
 * chords above lyrics"). Monospace, so a chord's width is its length in `ch`.
 *
 * Each pass shows its label, note and key change; one the arrangement
 * changes is marked, with its replaced chords and line notes. With
 * `onChordClick`, chords are buttons: a player hiding one for themselves,
 * or opening its diagram (`chordClickAction`, issue #207).
 */
export function SongChart({
  chart,
  emptyText,
  onChordClick,
  chordClickAction = "hide",
  colors = false,
  columns = "1",
  font = "mono",
  spacing = "normal",
  hideChords = false,
  chordScale = 1,
  rows,
  passAside,
  notes,
  foldRepeats = true,
  look = "plain",
  sectionColors = "kind",
  current = "off",
  chorusAgain = "written",
  currentPass = null,
  drawFirst = "screen",
}: {
  chart: RenderedChart;
  /** How it looks (issue #226): plain, each section a tinted block, a bar down each section's side, high contrast. */
  look?: ChartLookValue;
  /** The sections' colours in a look: each kind its own, the chorus only, none. */
  sectionColors?: ChartSectionColorsValue;
  /** The section being played - the one with the line being sung, else `currentPass` - marked, the others dimmed too, or neither. */
  current?: ChartCurrentValue;
  /** A chorus sung again later: written out, or its first line as a reminder (its lines kept, hidden, for the sung line). */
  chorusAgain?: ChartChorusAgainValue;
  /** The pass being read (Live's structure bar, the page's scroll): current while no line is being sung. */
  currentPass?: string | null;
  /** A pass sung again straight after the same way shown once, ×4 by its name; off, written out every time. */
  foldRepeats?: boolean;
  emptyText?: string;
  /** The chord tapped: its ID (the same on every pass of its section), the element, and the chord as this pass shows it. */
  onChordClick?: (chordId: string, element: HTMLElement, chord: RenderedChord) => void;
  /** What tapping a chord does, for its label: hide it, or show its diagram. */
  chordClickAction?: "hide" | "diagram";
  /** Chords coloured by family (issues #9, #207): major, minor, sus, dim, aug, dominant 7th. */
  colors?: boolean;
  /** Flowed into columns on a wide screen (issue #177): as many as fit, or up to 2 or 3; a section never split. */
  columns?: ChartColumns;
  /** The player's Display settings (issue #209): the lettering, the space between lines, and lyrics only. */
  font?: DisplayFontValue;
  spacing?: DisplaySpacingValue;
  hideChords?: boolean;
  /** The chords' size against the lyrics' (issue #225): they stay over their letters at any size. */
  chordScale?: number;
  /** The rows of chords as the player set them (issue #230): the main one, and a second one or none. Without, the chords' own labels. */
  rows?: ChordRowsView;
  /** Something beside each pass's heading - its chord diagrams (issue #212); under it on a phone. */
  passAside?: (pass: RenderedPass) => ReactNode;
  /** Notes on the chart (issue #256): drawn where they're pinned, and a press and hold (or right-click) to add one. */
  notes?: ChartNotesLayer;
  /** What's drawn before the rest when it opens (usePassesDrawn): what a screen may show; none of it, below another chart; all of it, above the one shown, which must not move. */
  drawFirst?: "screen" | "all" | "none";
}) {
  const { t } = useTranslation();
  const gestures = useNoteGestures(notes?.onAdd);
  const drawn = usePassesDrawn(chart, drawFirst);
  if (chart.passes.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText ?? t("chart.empty")}</p>;
  }
  const labelFor = (pass: RenderedPass) => passLabel(pass, t);

  const flowed = columns !== "1";
  // Each section's colour in a look (issue #226): its kind's, the chorus's only, or none ("plain" has none of its own).
  const colorOf = (type: string) => (look === "plain" || sectionColors === "none" || (sectionColors === "chorus" && type !== "chorus") ? "plain" : type);
  // Choruses already shown in full, for a chorus sung again as its first line.
  const shownChoruses = new Set<string>();
  // A second row that only repeats the main one (the capo's shapes with no capo, say) isn't shown.
  const shownRows = rows ? { ...rows, second: rows.second && secondRowDiffers(chart, rows) ? rows.second : null } : undefined;
  return (
    <div
      className={cn(
        "relative text-sm",
        font === "sans" ? "font-sans" : "font-mono",
        spacing === "compact" ? "leading-tight" : spacing === "relaxed" ? "leading-relaxed [&_[data-line]]:mb-1" : "leading-snug",
        // Chords named as capo shapes, not as they sound (issue #219): in italics, never mistaken for the sounding ones.
        !rows && chart.capoShapes && "[&_[data-chord]]:italic",
        flowed ? "gap-x-12 [column-rule:1px_solid_var(--color-border)] [&>[data-pass]]:mb-5 [&>[data-pass]]:break-inside-avoid" : "flex flex-col gap-5",
      )}
      // Auto: as many columns of at least 24rem as fit; 2 or 3: up to that many, never narrower than 18rem (a phone keeps one) - at the text size (`Scaled`).
      style={{
        ...(flowed && { columns: columns === "auto" ? "calc(24rem * var(--scale, 1))" : `${columns} calc(18rem * var(--scale, 1))` }),
        ...(chordScale !== 1 && ({ "--chord-scale": chordScale } as CSSProperties)),
        // Notes (issue #264): their colour for what they mark, room for the margin's.
        ...(notes?.markColor && ({ "--note-mark": notes.markColor } as CSSProperties)),
        ...(notes?.reserveRight ? { paddingRight: notes.reserveRight } : {}),
        // A long press adds a note (issue #256): no callout (copy, look up) over the chart.
        ...(notes?.onAdd && { WebkitTouchCallout: "none" }),
      }}
      data-chord-scale={chordScale}
      data-look={look}
      data-look-current={current}
      data-columns={columns}
      data-font={font}
      data-spacing={spacing}
      data-hide-chords={hideChords ? "" : undefined}
      data-capo-shapes={chart.capoShapes ? "" : undefined}
      data-testid="song-chart"
      {...gestures}
    >
      {(foldRepeats ? foldRepeatedPasses(chart.passes, (a, b) => !notes?.passKey || notes.passKey(a) === notes.passKey(b)) : chart.passes.map((pass) => ({ pass, folded: [] as RenderedPass[] }))).map(({ pass, folded }, index) => {
        const heading = pass.section.showLabel === false ? null : labelFor(pass);
        const aside = passAside?.(pass) ?? null;
        const marks = notes?.marks?.(pass);
        // Sung again, as its first line (issue #226): not when it has notes or changes of its own to show.
        const reminder =
          chorusAgain === "first-line" && pass.section.type === "chorus" && shownChoruses.has(pass.section.id) && !notes?.passKey?.(pass) && !pass.changed && !pass.differs && !pass.keyChange
            ? (pass.lines.find((line) => line.kind !== "note" && line.text.trim())?.text.trim() ?? null)
            : null;
        if (pass.section.type === "chorus") shownChoruses.add(pass.section.id);
        const isCurrent = !!currentPass && (pass.id === currentPass || folded.some((one) => one.id === currentPass));
        return (
          <div
            key={pass.id}
            data-section={pass.section.type}
            data-section-color={look === "plain" ? undefined : colorOf(pass.section.type)}
            data-current={isCurrent ? "" : undefined}
            data-reminder={reminder !== null ? "" : undefined}
            data-section-id={pass.section.id}
            data-pass={pass.id}
            data-folded={folded.length > 0 ? folded.map((one) => one.id).join(" ") : undefined}
            data-differs={pass.differs ? "" : undefined}
            className={cn(pass.differs && "-ml-3 border-l-2 border-amber-500/70 pl-2.5")}
          >
            {heading || folded.length > 0 || pass.keyChange || pass.differs || pass.changed || pass.transpose || aside ? (
              <div className="mb-1 flex flex-wrap items-start justify-between gap-x-4 gap-y-1" data-pass-heading="">
              <p className="flex flex-wrap items-baseline gap-x-2 font-sans text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {heading ? (
                  <span className={cn(marks?.section && "-mx-1 rounded bg-[color-mix(in_oklab,var(--note-mark,#f59e0b)_35%,transparent)] px-1 text-foreground")} data-note-mark={marks?.section ? "section" : undefined}>
                    {heading}
                  </span>
                ) : null}
                {/* Sung again straight after, the same way: once here, how many times in a row. */}
                {folded.length > 0 ? (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-foreground tabular-nums normal-case" title={t("chart.timesInARow", { count: folded.length + 1 })} data-pass-times={folded.length + 1}>
                    ×{folded.length + 1}
                  </span>
                ) : null}
                {/* Its own chords, lines or transposition (issue #205). */}
                {pass.changed ? (
                  <span className="text-amber-600 dark:text-amber-400" title={t("chart.changed")} aria-label={t("chart.changed")} data-pass-changed="">
                    *
                  </span>
                ) : null}
                {/* Moved up or down by itself (issue #252): its chords already are. */}
                {pass.transpose ? (
                  <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums normal-case" data-pass-transpose={pass.transpose}>
                    {pass.transpose > 0 ? `+${pass.transpose}` : `−${-pass.transpose}`}
                  </span>
                ) : null}
                {pass.keyChange ? (
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary normal-case" data-key-change={pass.keyChange}>
                    {t("chart.keyChange", { key: prettyChord(pass.keyChange) })}
                  </span>
                ) : null}
                {pass.differs ? <span className="font-normal text-amber-700 normal-case dark:text-amber-400">{t("chart.differs")}</span> : null}
              </p>
              {aside}
              </div>
            ) : null}
            {pass.note ? <p className="mb-1 font-sans text-xs text-muted-foreground italic">{pass.note}</p> : null}
            {notes?.section?.(pass)}
            {pass.problems.length > 0 ? (
              <p className="mb-1 flex items-center gap-1 font-sans text-xs text-destructive" role="note">
                <AlertTriangle className="size-3" aria-hidden />
                {t("chart.problems", { count: pass.problems.length })}
              </p>
            ) : null}
            {reminder !== null ? (
              <p className="italic opacity-75" data-pass-reminder="">
                {reminder} …
              </p>
            ) : null}
            {/* A reminder's lines stay, hidden: the sung line still finds them. */}
            <div className="flex flex-col gap-1" hidden={reminder !== null}>
              {/* Not drawn yet: about the room its lines take, so nothing below or beside it moves much. */}
              {index >= drawn ? <div style={{ height: `${pass.lines.reduce((sum, line) => sum + (line.chords.length > 0 && !hideChords ? 2 : 1), 0) * 1.45}em` }} data-undrawn="" /> : null}
              {(index < drawn ? pass.lines : []).map((line) => (
                <Fragment key={line.id}>
                  <ChartLine
                    line={hideChords && line.kind !== "note" ? { ...line, chords: [] } : line}
                    onChordClick={onChordClick}
                    action={chordClickAction}
                    colors={colors}
                    rows={shownRows}
                    capo={chart.capo}
                    noted={marks?.chords}
                    lineMarked={marks?.line(line.id)}
                    wordMarks={marks?.words(line.id)}
                    room={notes?.lineRoom?.(pass, line.id)}
                  />
                  {notes?.line?.(pass, line.id)}
                </Fragment>
              ))}
            </div>
            {notes?.afterPass?.(pass)}
          </div>
        );
      })}
      {notes?.overlay}
    </div>
  );
}

/** Each chord family's colour, readable in light and dark (Live): the scheme issue #9 proposed. */
export const FAMILY_COLORS: Record<ChordFamily, string> = {
  major: "text-emerald-700 dark:text-emerald-400",
  minor: "text-blue-600 dark:text-sky-400",
  suspended: "text-amber-600 dark:text-yellow-300",
  diminished: "text-purple-600 dark:text-purple-400",
  augmented: "text-orange-600 dark:text-orange-400",
  dominant: "text-red-600 dark:text-red-400",
};

function ChartLine({
  line,
  onChordClick,
  action,
  colors,
  rows,
  capo,
  noted,
  lineMarked,
  wordMarks,
  room,
}: {
  line: RenderedLine;
  onChordClick?: (chordId: string, element: HTMLElement, chord: RenderedChord) => void;
  action: "hide" | "diagram";
  colors: boolean;
  rows?: ChordRowsView;
  capo: number | null;
  /** Its chords with a note on them (issue #256), marked. */
  noted?: ReadonlySet<string>;
  /** A note on the whole line (issue #263): a bar in the margin. */
  lineMarked?: boolean;
  /** Words with a note on them (issue #263), as characters from-to: underlined. */
  wordMarks?: readonly (readonly [number, number])[];
  /** Room under it for the notes beside its words (issue #264), px. */
  room?: number;
}) {
  const { t } = useTranslation();
  const note = line.note ? <span className="ml-2 font-sans text-xs text-amber-700 italic dark:text-amber-400">{line.note}</span> : null;
  if (line.kind === "note") return <p className="font-sans text-xs text-muted-foreground italic">{line.text}</p>;
  if (line.chords.length === 0) {
    return (
      <p className={cn("whitespace-pre-wrap", line.inserted && "text-amber-800 dark:text-amber-300", lineMarked && LINE_MARK)} data-line="" data-line-id={line.id} data-note-mark={lineMarked ? "line" : undefined} style={room ? { paddingBottom: room } : undefined}>
        {line.text ? <MarkedText text={line.text} start={0} marks={wordMarks} /> : <span data-at={0}> </span>}
        {note}
      </p>
    );
  }

  const byId = new Map(line.chords.map((chord) => [chord.id, chord]));
  const replaced = new Set(line.chords.filter((chord) => chord.replaced).map((chord) => chord.id));
  // The rows: as the player set them, or the chords' own labels in the theme's colour (or by type).
  const main: RowLook = rows ? rows.main : { names: "LETTERS", source: "SOUNDING", size: 1, font: "same", weight: "bold", color: colors ? "family" : "theme" };
  const second = rows?.second ?? null;
  const labelOf = (row: RowLook, id: string | undefined, fallback: string) => {
    const chord = id ? byId.get(id) : undefined;
    return rows && chord ? chordRowLabel(chord, row, capo) : fallback;
  };
  const words = layoutChordLine(line.text, line.chords);

  /** One row's chords in a cell: their names (the main row's taps), or a diagram each. */
  const rowOf = (row: RowLook, cell: ChartCell, isMain: boolean) => {
    const shapes = rows ? chordRowShowsShapes(row, capo) : false;
    const size = isMain ? "calc(1em * var(--chord-scale, 1))" : `calc(1em * var(--chord-scale, 1) * ${row.size})`;
    const look = (id: string | undefined) => {
      const family = id ? byId.get(id)?.family : null;
      return cn(
        row.color === "theme" && "text-primary",
        row.color === "muted" && "text-muted-foreground",
        row.color === "family" && (family ? FAMILY_COLORS[family] : "text-primary"),
        id && replaced.has(id) && "underline decoration-amber-500 decoration-2",
        // A note on it (issue #256).
        id && noted?.has(id) && "rounded-sm bg-[color-mix(in_oklab,var(--note-mark,#f59e0b)_35%,transparent)] px-0.5",
      );
    };
    const custom = row.color.startsWith("#") ? { color: row.color } : undefined;
    const items = cell.chords.map((chord, k) => {
      // Sharps and flats as their symbols (issue #230).
      const label = prettyChord(labelOf(row, chord.id, chord.label));
      return (
        <Fragment key={chord.id ?? k}>
          {k > 0 ? " " : null}
          {isMain && onChordClick && chord.id ? (
            <button
              type="button"
              className={cn("rounded-sm hover:bg-primary/10", look(chord.id))}
              style={custom}
              data-chord-id={chord.id}
              data-chord-ref={chord.id}
              data-note-mark={noted?.has(chord.id) ? "chord" : undefined}
              data-family={byId.get(chord.id)?.family ?? undefined}
              aria-label={t(action === "hide" ? "chart.hideChord" : "chart.showDiagram", { chord: label })}
              onClick={(event) => onChordClick(chord.id!, event.currentTarget, byId.get(chord.id!)!)}
            >
              {label}
            </button>
          ) : (
            <span className={look(chord.id)} style={custom} data-family={(chord.id && byId.get(chord.id)?.family) || undefined} data-chord-ref={chord.id} data-note-mark={chord.id && noted?.has(chord.id) ? "chord" : undefined}>
              {label}
            </span>
          )}
        </Fragment>
      );
    });
    return { items, shapes, size };
  };

  const lineHasText = words.some((word) => word.some((cell) => cell.text.length > 0));
  // Where each cell's text starts in the line, for a note on a word (issue #256).
  const starts: number[][] = [];
  let offset = 0;
  for (const word of words) {
    starts.push(
      word.map((cell) => {
        const start = offset;
        offset += cell.text.length;
        return start;
      }),
    );
  }

  return (
    <p data-line="" data-line-id={line.id} className={cn(line.inserted && "text-amber-800 dark:text-amber-300", lineMarked && LINE_MARK)} data-note-mark={lineMarked ? "line" : undefined} style={room ? { paddingBottom: room } : undefined}>
      {words.map((word, w) => (
        <Fragment key={w}>
          {/* A place the line may wrap, between words (never inside one). */}
          {w > 0 ? "​" : null}
          {/* Words of different heights (a second row, diagrams) line up by their lyrics, at the bottom. */}
          {word.length === 1 && word[0]!.chords.length === 0 ? (
            // No chord over it, as most words: two elements rather than five, on every song opened (issue #980).
            <span data-cell={starts[w]![0]} data-plain="" className="inline-block whitespace-pre align-bottom">
              <MarkedText text={word[0]!.text} start={starts[w]![0]!} marks={wordMarks} />
            </span>
          ) : (
            <span className="inline-flex whitespace-pre align-bottom">
              {word.map((cell, c) => {
                const at = starts[w]![c]!;
                const mainRow = rowOf(main, cell, true);
                const secondRow = second && cell.chords.length > 0 ? rowOf(second, cell, false) : null;
                // A chord wider than its text widens the cell, so the next chord stays over its own character (both rows' names).
                const length = (row: RowLook, items: { label: string; id?: string }[]) => items.map((chord) => labelOf(row, chord.id, chord.label)).join(" ").length;
                const mainLength = cell.chord ? length(main, cell.chords) : 0;
                const secondLength = second && cell.chord ? length(second, cell.chords) * second.size : 0;
                const side = second && (second.position === "beside" || second.position === "left" || second.position === "right");
                // The gap is in em; a character about 0.6em.
                const gapLength = second && side ? second.gap / 0.6 : 0;
                const width = cell.chord ? (side ? mainLength + secondLength + gapLength : Math.max(mainLength, secondLength)) + 1 : 0;
                const stretched = cell.midWord && width > cell.text.length;
                const rowClass = (row: RowLook, shapes: boolean) =>
                  cn(row.font === "sans" && "font-sans", row.font === "mono" && "font-mono", row.weight === "bold" ? "font-bold" : "font-normal", shapes && "italic");
                const gap = `${second?.gap ?? 0}em`;
                const secondEl = secondRow ? (
                  <span
                    className={rowClass(second!, secondRow.shapes)}
                    style={{
                      fontSize: secondRow.size,
                      ...(second!.position === "below" && { marginTop: gap }),
                      ...(second!.position === "above" && { marginBottom: gap }),
                      ...((second!.position === "right" || second!.position === "beside") && { marginLeft: gap }),
                      ...(second!.position === "left" && { marginRight: gap }),
                    }}
                    data-chord-second={cell.chord ?? undefined}
                  >
                    {secondRow.items}
                  </span>
                ) : null;
                return (
                  <span key={c} data-cell={at} className="inline-flex flex-col justify-end" style={width ? { minWidth: `calc(${Math.round(width * 100) / 100}ch * var(--chord-scale, 1))` } : undefined}>
                    {second?.position === "above" ? (secondEl ?? <span className="leading-none"> </span>) : null}
                    <span className={rowClass(main, mainRow.shapes)} style={{ fontSize: mainRow.size }} data-chord={cell.chord ?? undefined}>
                      {second?.position === "left" && secondEl ? secondEl : null}
                      {cell.chords.length === 0 ? " " : mainRow.items}
                      {second?.position === "right" && secondEl ? secondEl : null}
                      {second?.position === "beside" && secondEl ? <sup className="align-super">{secondEl}</sup> : null}
                    </span>
                    {second?.position === "below" ? (secondEl ?? <span> </span>) : null}
                    <span className="flex">
                      {/* Chords after the last letter: a blank under them, so they stay on the chords' row (not on a line of chords alone). */}
                      {cell.text ? <MarkedText text={cell.text} start={at} marks={wordMarks} /> : <span>{lineHasText ? " " : null}</span>}
                      {stretched ? (
                        <span aria-hidden className="flex-1 text-center text-muted-foreground">
                          -
                        </span>
                      ) : null}
                    </span>
                  </span>
                );
              })}
            </span>
          )}
        </Fragment>
      ))}
      {note}
    </p>
  );
}

/** A line with a note on it (issue #263): a bar in the margin, the text where it was. */
const LINE_MARK = "-ml-2 border-l-2 border-[var(--note-mark,#f59e0b)] pl-1.5";

/**
 * Some of a line's text, from character `start`, with the words that have a
 * note underlined (issue #263). Each piece says where it starts (`data-at`):
 * a press on it finds the character pressed.
 */
function MarkedText({ text, start, marks }: { text: string; start: number; marks?: readonly (readonly [number, number])[] }) {
  const end = start + text.length;
  const cuts = (marks ?? []).filter(([from, to]) => from < end && to > start).map(([from, to]) => [Math.max(from, start) - start, Math.min(to, end) - start] as const);
  if (cuts.length === 0) return <span data-at={start}>{text}</span>;
  const pieces: { from: number; to: number; marked: boolean }[] = [];
  let at = 0;
  for (const [from, to] of [...cuts].sort((a, b) => a[0] - b[0])) {
    if (from > at) pieces.push({ from: at, to: from, marked: false });
    if (to > Math.max(from, at)) pieces.push({ from: Math.max(from, at), to, marked: true });
    at = Math.max(at, to);
  }
  if (at < text.length) pieces.push({ from: at, to: text.length, marked: false });
  return (
    <>
      {pieces.map((piece) => (
        <span
          key={piece.from}
          data-at={start + piece.from}
          className={cn(piece.marked && "underline decoration-[var(--note-mark,#f59e0b)] decoration-2 underline-offset-4")}
          data-note-mark={piece.marked ? "word" : undefined}
        >
          {text.slice(piece.from, piece.to)}
        </span>
      ))}
    </>
  );
}

/** A row's settings, as a chart draws it. */
type RowLook = ChordRowSettings;

/** Whether a second row shows anything the main one doesn't, somewhere in the chart. */
function secondRowDiffers(chart: RenderedChart, rows: ChordRowsView): boolean {
  const second = rows.second;
  if (!second) return false;
  for (const pass of chart.passes)
    for (const line of pass.lines)
      for (const chord of line.chords) if (chordRowLabel(chord, second, chart.capo) !== chordRowLabel(chord, rows.main, chart.capo)) return true;
  return false;
}

/** The rows of chords a chart draws (issue #230). */
export interface ChordRowsView {
  main: ChordRowSettings;
  second: SecondChordRow | null;
}

/** What a pass's notes are on (issue #263): its chords, its section, a line, a word's characters. */
export interface PassMarks {
  chords: ReadonlySet<string>;
  section: boolean;
  line: (lineId: string) => boolean;
  words: (lineId: string) => readonly (readonly [number, number])[];
}

/** Notes on a chart (issue #256), placed by the page: what's drawn where, and how one is added. */
export interface ChartNotesLayer {
  /** What notes are on a pass, as a string: passes sung again straight after fold into one only when theirs are the same. */
  passKey?: (pass: RenderedPass) => string;
  /** Under a pass's heading: the notes on its section. */
  section?: (pass: RenderedPass) => ReactNode;
  /** After a pass: notes between it and the next. */
  afterPass?: (pass: RenderedPass) => ReactNode;
  /** Under a line: the notes on it, its chords and words, and between it and the next. */
  line?: (pass: RenderedPass, lineId: string) => ReactNode;
  /** What the pass's notes are on, marked (issue #263); none when the Display setting turns marks off. */
  marks?: (pass: RenderedPass) => PassMarks;
  /** The notes' colour (issue #264), for the marks. */
  markColor?: string;
  /** Notes beside what they're on, or in the margin (issue #264): drawn over the chart. */
  overlay?: ReactNode;
  /** Room under a line for the notes beside its words (px). */
  lineRoom?: (pass: RenderedPass, lineId: string) => number;
  /** Room kept on the chart's right for the margin's notes (px). */
  reserveRight?: number;
  /** A press and hold (or right-click) on the chart: a note on what's there. A word's `at` is the character pressed. */
  onAdd?: (anchor: NoteAnchor) => void;
}

const HOLD_MS = 500;
const HOLD_SLOP = 10;

/** What's at a point of the chart, as a note's anchor: a chord, a word, a line, a section's name, or the section. */
function anchorAt(target: Element, x: number, y: number): NoteAnchor | null {
  const passEl = target.closest<HTMLElement>("[data-pass]");
  const passId = passEl?.dataset.pass;
  const sectionId = passEl?.dataset.sectionId;
  if (!passId || !sectionId) return null;
  if (target.closest("[data-notes]")) return null;
  const lineEl = target.closest<HTMLElement>("[data-line-id]");
  if (!lineEl || target.closest("[data-pass-heading]")) return { kind: "section", sectionId, passId };
  const lineId = lineEl.dataset.lineId!;
  const chordId = target.closest<HTMLElement>("[data-chord-ref]")?.dataset.chordRef;
  if (chordId) return { kind: "chord", sectionId, lineId, chordId, passId };
  const at = characterAt(x, y);
  if (at && lineEl.contains(at.element)) return { kind: "word", sectionId, lineId, at: at.at, passId };
  return { kind: "line", sectionId, lineId, passId };
}

/** The character of a line's text under a point: its span's start plus the offset in it. */
function characterAt(x: number, y: number): { element: Element; at: number } | null {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  const position = doc.caretPositionFromPoint?.(x, y) ?? (() => {
    const range = document.caretRangeFromPoint?.(x, y);
    return range ? { offsetNode: range.startContainer, offset: range.startOffset } : null;
  })();
  const element = position?.offsetNode.parentElement?.closest<HTMLElement>("[data-at]");
  if (!position || !element) return null;
  return { element, at: Number(element.dataset.at) + position.offset };
}

/** Right-click, or press and hold with a finger or pen, on the chart: `onAdd` with what's there. The tap that follows a hold is swallowed. */
function useNoteGestures(onAdd: ((anchor: NoteAnchor) => void) | undefined) {
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const swallow = useRef(false);
  if (!onAdd) return {};
  const cancel = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  return {
    onContextMenu: (event: React.MouseEvent<HTMLDivElement>) => {
      const anchor = anchorAt(event.target as Element, event.clientX, event.clientY);
      if (!anchor) return;
      event.preventDefault();
      cancel();
      onAdd(anchor);
    },
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse") return;
      cancel();
      const target = event.target as Element;
      const { clientX: x, clientY: y } = event;
      hold.current = {
        x,
        y,
        timer: window.setTimeout(() => {
          hold.current = null;
          const anchor = anchorAt(target, x, y);
          if (!anchor) return;
          swallow.current = true;
          onAdd(anchor);
        }, HOLD_MS),
      };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (hold.current && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > HOLD_SLOP) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onClickCapture: (event: React.MouseEvent) => {
      if (!swallow.current) return;
      swallow.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
