import { defaultTempoUnit } from "@oneverse/core";
import { Button, buttonVariants } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger, useStillPopover } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import { Metronome, Settings2, Volume2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BeatLights } from "#/components/metronome";
import { SignatureChips, TempoFields, TempoTapStart } from "#/components/tempo-fields";
import { startMetronome, stopMetronome, updateMetronome, useMetronome, useMetronomeBeat } from "#/lib/metronome-engine";
import { unlockSyncAudio } from "#/lib/sync-client";

/**
 * The metronome, within reach on every page (issue #1003): its tempo, time
 * signature and start a tap away, and the way to its page for the rest. It's
 * in the sidebar's rail (issue #1010, `RailMetronome`); this button is for
 * where the rail isn't in sight - a phone's header - and Live's. It flashes with the beat whatever started it, so what's heard can be
 * stopped from here.
 */
export function MetronomeButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const still = useStillPopover(open);
  const { playing, settings } = useMetronome();
  const beat = useMetronomeBeat();
  const flash = playing && beat ? (beat.beat === 0 ? "bg-primary text-primary-foreground" : "bg-primary/30") : null;
  const label = playing ? t("metronome.playing", { tempo: settings.tempo }) : t("metronome.title");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={still.trigger}
        render={<Button type="button" variant="ghost" size="icon" className={cn("shrink-0 transition-colors duration-75", flash, className)} aria-label={label} title={label} data-testid="metronome-button" data-playing={playing || undefined} />}
      >
        <Metronome />
      </PopoverTrigger>
      <PopoverContent anchor={still.anchor} align="end" sideOffset={8} className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3" data-testid="metronome-panel">
        <MetronomePanel onLeave={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** The metronome's controls, in what its button opens. */
export function MetronomePanel({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation();
  const { settings, playing, songId, following, audioBlocked } = useMetronome();
  const beat = useMetronomeBeat();
  return (
    <>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <p className="text-sm font-medium">{t("metronome.title")}</p>
        <BeatLights settings={settings} beat={beat} size="small" />
      </div>
      {/* Back after a reload, the browser waits for a press before it makes a sound. */}
      {audioBlocked && playing ? (
        <Button type="button" onClick={unlockSyncAudio}>
          <Volume2 />
          {t("sync.tapToHear")}
        </Button>
      ) : null}
      {following ? (
        // Sync play's leader's (issue #13): theirs to change and stop.
        <p className="rounded-md border-l-4 border-primary bg-muted px-3 py-2 text-sm">{t("sync.followingMetronome", { name: following })}</p>
      ) : (
        <>
          {/* Started for a song, it stays that song's: its own button still stops it. */}
          <TempoFields tempo={settings.tempo} onChange={(tempo) => updateMetronome({ tempo }, songId)} testId="metronome-panel" />
          <SignatureChips
            timeSignature={settings}
            onChange={(next) => updateMetronome({ ...next, ...((settings.tempoUnit ?? defaultTempoUnit(settings)) === defaultTempoUnit(settings) && { tempoUnit: defaultTempoUnit(next) }) }, songId)}
            testId="metronome-panel"
          />
          <TempoTapStart playing={playing} onTempo={(tempo) => updateMetronome({ tempo }, songId)} onStart={() => (playing ? stopMetronome() : startMetronome())} testId="metronome-panel" />
        </>
      )}
      <Link to="/metronome" onClick={onLeave} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "self-start")} data-testid="metronome-panel-page">
        <Settings2 />
        {t("metronome.settings")}
      </Link>
    </>
  );
}
