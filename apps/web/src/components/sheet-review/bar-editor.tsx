import { NOTE_LENGTHS, sheetBar, sheetKey, type EditableNote, type EditableVoice, type NoteLength, type SheetEdit, type XmlElement } from "@oneverse/core";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CopyPlus, Plus, SeparatorVertical, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { cn } from "@oneverse/ui/lib/utils";

/** A length as a fraction, dots after it: "1/4." Read the same in every language. */
const short: Record<NoteLength, string> = { whole: "1/1", half: "1/2", quarter: "1/4", eighth: "1/8", "16th": "1/16", "32nd": "1/32" };
const round = (beats: number) => Math.round(beats * 100) / 100;

/** The key signatures: none, one to seven sharps, one to seven flats. */
const KEYS = [0, 1, 2, 3, 4, 5, 6, 7, -1, -2, -3, -4, -5, -6, -7];

const keyOf = (voice: EditableVoice) => `${voice.part}.${voice.voice}`;

/**
 * The bars picked, a column for each note: its chord, what it is and its
 * words, each typed over in its place; for the note picked, its pitch, its
 * length and the bar line before it. One voice at a time.
 */
export function BarEditor({ root, bars: [first, last], part, verse, uneven, count, onEdit }: { root: XmlElement; bars: [number, number]; /** The part (from 0) and the verse the place is about. */ part?: number; verse?: string; /** It's about a bar that doesn't add up: the voice that doesn't comes first. */ uneven?: boolean; /** How many bars there are. */ count: number; onEdit: (edit: SheetEdit) => boolean }) {
  const { t } = useTranslation();
  const [chosenVoice, setChosenVoice] = useState<string | null>(null);
  const [chosen, setChosen] = useState<{ bar: number; note: number } | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const bars = Array.from({ length: Math.min(last, count - 1) - first + 1 }, (_, index) => ({ bar: first + index, voices: sheetBar(root, first + index) }));
  const voices = [...new Map(bars.flatMap((bar) => bar.voices.map((voice) => [keyOf(voice), voice] as const))).values()].sort((a, b) => a.part - b.part || a.voice.localeCompare(b.voice, "en", { numeric: true }));
  const off = (one: EditableVoice) => Math.abs(one.beats - one.full) > 0.01;
  const [wrong] = useState(() => (uneven ? bars.flatMap((bar) => bar.voices).find((one) => (part === undefined || one.part === part) && off(one)) : undefined));
  const voice = voices.find((one) => keyOf(one) === (chosenVoice ?? (wrong && keyOf(wrong)))) ?? voices.find((one) => one.part === part) ?? voices[0];
  if (!voice) return null;
  const shown = bars.map(({ bar, voices: all }) => ({ bar, voice: all.find((one) => keyOf(one) === keyOf(voice)) }));

  const written = new Set([...shown.flatMap((bar) => bar.voice?.notes.flatMap((note) => Object.keys(note.words)) ?? []), ...(verse ? [verse] : []), ...added]);
  const verses = (written.size ? [...written] : ["1"]).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const more = String(Math.max(0, ...verses.map(Number).filter(Number.isFinite)) + 1);

  const picked = chosen && shown.find((one) => one.bar === chosen.bar)?.voice?.notes.find((note) => note.note === chosen.note);
  const at = picked && { part: voice.part, bar: chosen.bar, note: picked.note };

  return (
    <div className="flex flex-col gap-3" data-testid="bar-editor">
      {voices.length > 1 ? (
        <NativeSelect compact className="self-start" value={keyOf(voice)} onChange={(event) => { setChosenVoice(event.target.value); setChosen(null); }} aria-label={t("sheetReview.voices")} data-testid="editor-voice">
          {voices.map((one, index) => (
            <option key={keyOf(one)} value={keyOf(one)}>
              {t("sheetReview.voice", { voice: index + 1 })}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      <div className="flex gap-3 overflow-x-auto pb-2">
        {shown.map(({ bar, voice: its }, index) => (
          <div key={bar} className={cn("flex shrink-0 flex-col gap-1", index > 0 && "border-l pl-3")} data-testid="editor-bar">
            <p className="text-xs text-muted-foreground">
              {t("sheetReview.bar", { bar: bar + 1 })}
              {its ? <span className={cn("ml-2", off(its) && "font-medium text-warning")}>{t("sheetReview.beats", { beats: round(its.beats), full: round(its.full) })}</span> : null}
            </p>
            <div className="flex gap-1">
              {its?.notes.map((note, place) => {
                const here = { part: voice.part, bar, note: note.note };
                const names = { note: place + 1, bar: bar + 1 };
                const on = chosen?.bar === bar && chosen.note === note.note;
                return (
                  <div key={note.note} className="flex w-19 flex-col gap-1" data-testid="editor-note">
                    <Typed value={note.chord} label={t("sheetReview.chordOver", names)} placeholder={t("sheetReview.chord")} onType={(text) => onEdit({ do: "chord", ...here, text })} className="font-medium" />
                    <button type="button" aria-pressed={on} aria-label={`${t("sheetReview.note", names)}: ${nameOf(note, t("sheetReview.restNote"))}`} onClick={() => setChosen(on ? null : { bar, note: note.note })} className={cn("flex h-9 flex-col items-center justify-center rounded-md border text-xs leading-tight pointer-coarse:h-11", on ? "border-primary bg-primary/10" : "hover:bg-muted", note.rest && "text-muted-foreground")}>
                      <span className="font-medium">{nameOf(note, t("sheetReview.restNote"))}</span>
                      <span className="text-muted-foreground">
                        {note.length ? short[note.length] + ".".repeat(note.dots) + (note.triplet ? " (3)" : "") : round(note.beats)}
                        {note.held ? ` ${t("sheetReview.heldNote")}` : ""}
                      </span>
                    </button>
                    {verses.map((one) => (
                      <Typed key={one} value={note.words[one] ?? ""} disabled={note.rest} label={t("sheetReview.wordUnder", { verse: one, ...names })} placeholder={place === 0 ? one : ""} onType={(text) => onEdit({ do: "words", ...here, verse: one, text })} />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {picked && at ? <NoteTools key={`${at.bar}.${at.note}`} note={picked} verses={verses} onEdit={(edit) => onEdit({ ...edit, ...at } as SheetEdit)} onGone={() => setChosen(null)} canSplit={picked.at > 0} /> : null}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Button type="button" size="sm" variant="ghost" onClick={() => setAdded([...added, more])}>
          <Plus />
          {t("sheetReview.addVerse", { verse: more })}
        </Button>
        {last + 1 < count && first === last ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => onEdit({ do: "join", bar: first })} data-testid="editor-join">
            {t("sheetReview.join", { first: first + 1, last: first + 2 })}
          </Button>
        ) : null}
        {first === last ? (
          <>
            <Button type="button" size="sm" variant="ghost" onClick={() => onEdit({ do: "copyBar", bar: first })} data-testid="editor-copy-bar">
              <CopyPlus />
              {t("sheetReview.copyBar")}
            </Button>
            {count > 1 ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => onEdit({ do: "removeBar", bar: first })} data-testid="editor-remove-bar">
                <Trash2 />
                {t("sheetReview.removeBar", { bar: first + 1 })}
              </Button>
            ) : null}
            <NativeSelect compact value={sheetKey(root, first)} onChange={(event) => onEdit({ do: "key", bar: first, fifths: Number(event.target.value) })} aria-label={t("sheetReview.key", { bar: first + 1 })} title={t("sheetReview.key", { bar: first + 1 })} data-testid="editor-key">
              {KEYS.map((fifths) => (
                <option key={fifths} value={fifths}>
                  {fifths ? `${Math.abs(fifths)} ${fifths > 0 ? "♯" : "♭"}` : t("sheetReview.noSharps")}
                </option>
              ))}
            </NativeSelect>
          </>
        ) : null}
        <span>{t("sheetReview.hint")}</span>
      </div>
    </div>
  );
}

const nameOf = (note: EditableNote, rest: string) => (note.rest ? rest : note.names.map((name) => name.replace(/-?\d+$/, "").replace("#", "♯").replace(/^(.)b/, "$1♭")).join(" "));

type OwnEdit = SheetEdit extends infer Edit ? (Edit extends { note: number } ? Omit<Edit, "part" | "bar" | "note"> : never) : never;

/** What can be changed of the note picked. */
function NoteTools({ note, verses, onEdit, onGone, canSplit }: { note: EditableNote; verses: string[]; onEdit: (edit: OwnEdit) => boolean; onGone: () => void; canSplit: boolean }) {
  const { t } = useTranslation();
  const tool = (label: string, icon: React.ReactNode, edit: OwnEdit, more: { pressed?: boolean; disabled?: boolean } = {}) => (
    <Button type="button" size="icon" variant={more.pressed ? "secondary" : "outline"} className="size-8 pointer-coarse:size-11" aria-label={label} title={label} aria-pressed={more.pressed} disabled={more.disabled} onClick={() => onEdit(edit)}>
      {icon}
    </Button>
  );
  const length = note.length ?? "quarter";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-muted/50 p-2" data-testid="note-tools">
      <div className="flex gap-1">
        {tool(t("sheetReview.higher"), <ArrowUp />, { do: "move", by: 1 })}
        {tool(t("sheetReview.lower"), <ArrowDown />, { do: "move", by: -1 })}
        {tool(t("sheetReview.flat"), "♭", { do: "alter", alter: -1 }, { pressed: !note.rest && note.alter < 0, disabled: note.rest })}
        {tool(t("sheetReview.natural"), "♮", { do: "alter", alter: 0 }, { pressed: !note.rest && note.alter === 0, disabled: note.rest })}
        {tool(t("sheetReview.sharp"), "♯", { do: "alter", alter: 1 }, { pressed: !note.rest && note.alter > 0, disabled: note.rest })}
      </div>
      <div className="flex items-center gap-1">
        <NativeSelect compact value={note.length ?? ""} onChange={(event) => onEdit({ do: "length", length: event.target.value as NoteLength, dots: note.dots })} aria-label={t("sheetReview.length")} data-testid="note-length">
          {note.length ? null : <option value="" />}
          {(Object.keys(NOTE_LENGTHS) as NoteLength[]).map((one) => (
            <option key={one} value={one}>
              {t(`sheetReview.lengths.${one}`)}
            </option>
          ))}
        </NativeSelect>
        <Button type="button" size="sm" variant={note.dots ? "secondary" : "outline"} aria-pressed={note.dots > 0} onClick={() => onEdit({ do: "length", length, dots: note.dots ? 0 : 1 })}>
          {t("sheetReview.dot")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onEdit(note.rest ? { do: "move", by: 0 } : { do: "rest" })}>
          {note.rest ? t("sheetReview.makeNote") : t("sheetReview.makeRest")}
        </Button>
      </div>
      <div className="flex gap-1">
        {tool(t("sheetReview.addNote"), <Plus />, { do: "add" })}
        <Button type="button" size="icon" variant="outline" className="size-8 pointer-coarse:size-11" aria-label={t("sheetReview.removeNote")} title={t("sheetReview.removeNote")} onClick={() => onEdit({ do: "remove" }) && onGone()}>
          <Trash2 />
        </Button>
        {canSplit ? (
          <Button type="button" size="sm" variant="outline" onClick={() => onEdit({ do: "split" }) && onGone()} data-testid="note-split">
            <SeparatorVertical />
            {t("sheetReview.split")}
          </Button>
        ) : null}
      </div>
      {note.rest
        ? null
        : verses.map((verse) =>
            note.words[verse] ? (
              <div key={verse} className="flex items-center gap-1 text-xs">
                <span className="text-muted-foreground">{t("sheetReview.wordsOf", { verse })}</span>
                {tool(`${t("sheetReview.wordsEarlier")} (${t("sheetReview.verse", { verse })})`, <ArrowLeft />, { do: "moveWords", verse, by: -1 })}
                {tool(`${t("sheetReview.wordsLater")} (${t("sheetReview.verse", { verse })})`, <ArrowRight />, { do: "moveWords", verse, by: 1 })}
              </div>
            ) : null,
          )}
    </div>
  );
}

/** A short text typed over in its place: taken when it's left or with Enter; Escape, or what can't be read, puts back what was there. */
function Typed({ value, label, placeholder, disabled, className, onType }: { value: string; label: string; placeholder: string; disabled?: boolean; className?: string; onType: (text: string) => boolean }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      value={typed ?? value}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => {
        if (typed !== null && typed.trim() !== value) onType(typed.trim());
        setTyped(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setTyped(null);
      }}
      disabled={disabled}
      aria-label={label}
      placeholder={placeholder}
      maxLength={30}
      autoCapitalize="none"
      autoComplete="off"
      spellCheck={false}
      className={cn("h-8 px-1 text-center text-sm placeholder:text-muted-foreground/50 pointer-coarse:h-11", className)}
    />
  );
}
