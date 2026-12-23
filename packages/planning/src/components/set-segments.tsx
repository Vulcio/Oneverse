import { moveSetRow, setFromRows, setRowBeside, SET_SEGMENTS_MAX, type FeatureKey, type SetlistDetail, type SetlistItem, type SetRow, type SetSegment, type UsualSegment } from "@oneverse/core";
import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Plus, Rows3, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { usePlanning } from "../host";
import { AddToSet } from "./add-to-set";

/** The names offered, in the order a service often has them; any other can be typed. */
const SUGGESTIONS = ["welcome", "announcements", "worship", "prayer", "message", "closing"] as const;
const NAME_MAX = 80;

/** A set with its rows in another order: the set to show at once, and the IDs to save. */
export function setInOrder(set: SetlistDetail, rows: readonly SetRow<SetlistItem>[]): { set: SetlistDetail; ids: string[] } {
  return { set: { ...set, ...setFromRows(rows) }, ids: rows.map((row) => row.id) };
}

/** Where a row goes one place up or down, for the arrows: null when it's at that end. */
export function rowMoved(rows: readonly SetRow<SetlistItem>[], id: string, by: -1 | 1): SetRow<SetlistItem>[] | null {
  const beside = setRowBeside(rows, id, by);
  return beside ? moveSetRow(rows, id, beside) : null;
}

/**
 * A segment's heading in a set (issue #887): its name and, for who can change
 * the set, what adds to it, renames it and takes it out (what's in it stays).
 */
export function SegmentHeading({ set, segment, features, onChanged, onError }: { set: SetlistDetail; segment: SetSegment; features?: readonly FeatureKey[]; onChanged: (set: SetlistDetail) => void; onError: (error: string | null) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(segment.name);
  const run = async (work: () => Promise<SetlistDetail>) => {
    onError(null);
    try {
      onChanged(await work());
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };
  const rename = () => {
    setRenaming(false);
    if (name.trim() && name.trim() !== segment.name) void run(() => api.renameSetSegment(set.id, segment.id, name.trim()));
  };

  if (renaming) {
    return (
      <Input
        autoFocus
        value={name}
        maxLength={NAME_MAX}
        aria-label={t("sets.segments.name")}
        className="h-8 max-w-72 font-semibold"
        onChange={(event) => setName(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={rename}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          else if (event.key === "Escape") setRenaming(false);
        }}
        data-testid="set-segment-name-input"
      />
    );
  }
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <h3 className="min-w-0 truncate text-sm font-semibold" data-testid="set-segment-name">
        {segment.name}
      </h3>
      {set.canEdit ? (
        <>
          <AddToSet set={set} features={features} segmentId={segment.id} onAdded={onChanged} />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label={t("sets.segments.more", { name: segment.name })} data-testid="set-segment-more" />}>
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-44">
              <DropdownMenuItem
                onClick={() => {
                  setName(segment.name);
                  setRenaming(true);
                }}
                data-testid="set-segment-rename"
              >
                <Pencil />
                {t("sets.segments.rename")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void run(() => api.removeSetSegment(set.id, segment.id))} data-testid="set-segment-remove">
                <Trash2 />
                {t("sets.segments.remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : null}
    </div>
  );
}

/** A name typed or picked among the usual ones; it stays open, for the next. */
function SegmentPicker({ busy, onPick }: { busy: boolean; onPick: (name: string) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const add = () => {
    if (!name.trim()) return;
    onPick(name.trim());
    setName("");
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Input
          value={name}
          maxLength={NAME_MAX}
          aria-label={t("sets.segments.name")}
          placeholder={t("sets.segments.name")}
          className="h-8"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            // Also inside a form (an event type's): Enter adds it, and saves nothing yet.
            if (event.key !== "Enter") return;
            event.preventDefault();
            add();
          }}
          data-testid="segment-new-name"
        />
        <Button type="button" size="sm" className="h-8" disabled={busy || !name.trim()} onClick={add} data-testid="segment-new-add">
          {t("sets.add")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((key) => (
          <Button key={key} type="button" variant="outline" size="sm" className="h-7 rounded-full" disabled={busy} onClick={() => onPick(t(`sets.segments.suggestions.${key}`))} data-testid={`segment-suggest-${key}`}>
            <Plus />
            {t(`sets.segments.suggestions.${key}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Adds segments at the end of the set, one after the other. */
export function AddSegment({ set, onChanged }: { set: SetlistDetail; onChanged: (set: SetlistDetail) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if ((set.segments?.length ?? 0) >= SET_SEGMENTS_MAX) return null;
  const add = async (name: string) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await api.addSetSegment(set.id, { name }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" data-testid="set-segment-new" />}>
        <Rows3 />
        {t("sets.segments.new")}
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-2" data-testid="set-segment-new-panel">
        <p className="text-xs text-muted-foreground">{t("sets.segments.hint")}</p>
        <SegmentPicker busy={busy} onPick={(name) => void add(name)} />
        {error ? <FieldError>{error}</FieldError> : null}
      </PopoverContent>
    </Popover>
  );
}

/** The segments the sets of an event type's dates start with, in order. */
export function UsualSegmentsField({ value, onChange }: { value: UsualSegment[]; onChange: (segments: UsualSegment[]) => void }) {
  const { t } = useTranslation();
  const swap = (index: number, by: -1 | 1) => {
    const segments = [...value];
    [segments[index], segments[index + by]] = [segments[index + by]!, segments[index]!];
    onChange(segments);
  };
  return (
    <div className="col-span-2 flex flex-col gap-2" data-testid="event-type-segments">
      <div>
        <p className="text-sm font-medium">{t("sets.segments.usual")}</p>
        <p className="text-xs text-muted-foreground">{t("sets.segments.usualHint")}</p>
      </div>
      {value.length > 0 ? (
        <ol className="flex flex-col divide-y rounded-md border">
          {value.map(({ name }, index) => (
            // Two may have the same name: told apart by their place.
            <li key={`${index}-${name}`} className="flex items-center gap-1 py-0.5 pr-1 pl-3" data-testid="event-type-segment">
              <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
              <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === 0} onClick={() => swap(index, -1)} aria-label={t("sets.segments.moveUp", { name })}>
                <ArrowUp />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-7" disabled={index === value.length - 1} onClick={() => swap(index, 1)} aria-label={t("sets.segments.moveDown", { name })}>
                <ArrowDown />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-7" onClick={() => onChange(value.filter((_, at) => at !== index))} aria-label={t("sets.segments.removeNamed", { name })}>
                <X />
              </Button>
            </li>
          ))}
        </ol>
      ) : null}
      <SegmentPicker busy={value.length >= SET_SEGMENTS_MAX} onPick={(name) => onChange([...value, { name }])} />
    </div>
  );
}
