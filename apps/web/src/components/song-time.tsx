import { formatDuration, parseDuration } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { Input } from "@oneverse/ui/components/input";
import { Popover, PopoverContent, PopoverTrigger, useStillPopover } from "@oneverse/ui/components/popover";
import { ChevronsUpDown, Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";
import { useCanEditSong } from "#/lib/song-rights";
import { setSongTime, songTimeSaved, type SongTime } from "#/lib/song-times";

/** How much − and + change a song's time, in seconds. */
const STEP = 5;
/** The slider's ends, in seconds: most songs. A song shorter or longer moves its end. */
const SLIDER = { min: 60, max: 480 };

/**
 * A song's time (issue #963), "3:40", or "~2:40" when it's only worked out
 * from the tempo: a tap opens it to be slid, typed, or changed 5 seconds at a time,
 * and autoscroll follows at once. Kept on the device; whoever can edit the
 * song can save it there for everyone.
 */
export function SongTimeButton({ songVersionId, time, guessed, className, testId, side = "top" }: { songVersionId: string; time: SongTime; /** What its bars and tempo make, in seconds; 0: nothing to go by. */ guessed: number; className?: string; testId: string; side?: "top" | "bottom" }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const still = useStillPopover(open);
  const text = time.seconds !== null ? formatDuration(time.seconds) : guessed > 0 ? `~${formatDuration(guessed)}` : null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger ref={still.trigger} className={className} aria-label={text ? t("live.songTime.label", { time: text }) : t("live.songTime.set")} title={t("live.songTime.set")} data-testid={testId}>
        {text ?? t("live.songTime.set")}
        {/* Something to change, not a clock. */}
        <ChevronsUpDown className="ml-1 size-3.5 shrink-0 opacity-60" aria-hidden />
      </PopoverTrigger>
      <PopoverContent anchor={still.anchor} side={side} sideOffset={8} className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3" data-testid="song-time">
        <SongTimePanel songVersionId={songVersionId} time={time} guessed={guessed} />
      </PopoverContent>
    </Popover>
  );
}

function SongTimePanel({ songVersionId, time, guessed }: { songVersionId: string; time: SongTime; guessed: number }) {
  const { t } = useTranslation();
  const id = useId();
  const shown = Math.round(time.seconds ?? guessed);
  const [draft, setDraft] = useState<string | null>(null);
  const canSave = useCanEditSong(songVersionId);
  const [saving, setSaving] = useState<"" | "saving" | "failed">("");
  // Its ends stay put while it's open: one that moved under the finger couldn't be aimed.
  const [ends] = useState(() => ({ min: Math.min(SLIDER.min, Math.floor(shown / 30) * 30), max: Math.max(SLIDER.max, Math.ceil(shown / 60) * 60) }));

  function step(by: 1 | -1) {
    setDraft(null);
    setSaving("");
    // On to the next 5 seconds: ~2:43 goes to 2:45, then 2:50.
    setSongTime(songVersionId, (by > 0 ? Math.floor(shown / STEP) + 1 : Math.ceil(shown / STEP) - 1) * STEP);
  }
  function typed() {
    const seconds = draft === null ? null : parseDuration(draft);
    setDraft(null);
    if (seconds && seconds !== shown) {
      setSaving("");
      setSongTime(songVersionId, seconds);
    }
  }
  async function save(seconds: number) {
    setSaving("saving");
    try {
      await apiClient.updateSongVersion(songVersionId, { durationSeconds: seconds });
      songTimeSaved(songVersionId, seconds, time.loaded);
      setSaving("");
    } catch {
      setSaving("failed");
    }
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {t("live.songTime.title")}
        </label>
        <p className="text-xs text-muted-foreground">{t("live.songTime.hint")}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" onClick={() => step(-1)} aria-label={t("live.songTime.shorter")}>
          <Minus />
        </Button>
        <Input
          id={id}
          value={draft ?? formatDuration(shown)}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={typed}
          onKeyDown={(event) => {
            if (event.key === "Enter") typed();
          }}
          autoComplete="off"
          className="h-11 text-center text-xl font-semibold tabular-nums md:text-xl"
          data-testid="song-time-input"
        />
        <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" onClick={() => step(1)} aria-label={t("live.songTime.longer")}>
          <Plus />
        </Button>
      </div>
      <div className="flex flex-col gap-0.5">
        <input
          type="range"
          min={ends.min}
          max={ends.max}
          step={STEP}
          // Faster to the right, so the time goes down along it.
          value={ends.min + ends.max - shown}
          onChange={(event) => {
            setDraft(null);
            setSaving("");
            setSongTime(songVersionId, ends.min + ends.max - Number(event.target.value));
          }}
          aria-label={t("live.songTime.title")}
          aria-valuetext={formatDuration(shown)}
          className="h-8 w-full accent-primary"
          data-testid="song-time-slider"
        />
        {/* Said, as the slider alone doesn't. */}
        <div className="flex justify-between text-xs text-muted-foreground" aria-hidden>
          <span>{t("live.songTime.slower")}</span>
          <span>{t("live.songTime.faster")}</span>
        </div>
      </div>
      {/* Its room kept, or the slider would move from under the finger as the first change brings the buttons. */}
      <div className="flex min-h-14 flex-col gap-2">
        {time.seconds === null ? <p className="text-xs text-muted-foreground">{t("live.songTime.guessed")}</p> : null}
        {time.here !== null ? (
          <>
            <p className="text-xs text-muted-foreground">{t("live.songTime.here")}</p>
            <div className="flex flex-wrap gap-2">
              {canSave ? (
                <Button type="button" size="sm" disabled={saving === "saving"} onClick={() => void save(time.here!)} data-testid="song-time-save">
                  {t("live.songTime.save")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraft(null);
                  setSaving("");
                  setSongTime(songVersionId, null);
                }}
                data-testid="song-time-reset"
              >
                {t("live.songTime.reset", { time: time.own !== null ? formatDuration(time.own) : `~${formatDuration(guessed)}` })}
              </Button>
            </div>
          </>
        ) : null}
      </div>
      {saving === "failed" ? (
        <p className="text-xs text-destructive" role="alert">
          {t("live.songTime.failed")}
        </p>
      ) : null}
    </>
  );
}
