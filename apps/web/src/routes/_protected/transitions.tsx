import { degreeChord, diatonicChords, transitionProgressions, type ChordDiagramsValue } from "@oneverse/core";
import { Card, CardContent } from "@oneverse/ui/components/card";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChordSteps, type ChordStep } from "#/components/chord-diagrams";
import { KeySelect } from "#/components/key-select";
import { TransitionChordsChooser, TransitionVariations } from "#/components/set-transition";
import { apiClient } from "#/lib/api-client";
import { useDiagramPlayer, useDisplaySettings } from "#/lib/display-settings";

export const Route = createFileRoute("/_protected/transitions")({
  // The player's tunings and names; without a network, the usual ones.
  loader: async () => ({ me: await apiClient.getMe().catch(() => null) }),
  component: TransitionsPage,
});

interface Ends {
  fromKey: string;
  toKey: string;
  /** The chord it leaves and the one it lands on; null: the key's own. */
  lastChord: string | null;
  firstChord: string | null;
}
const FIRST_ENDS: Ends = { fromKey: "G", toKey: "A", lastChord: null, firstChord: null };
const text = (value: unknown) => (typeof value === "string" && value ? value : null);
/** The last ones looked at, on this device. */
const endsStore = createDeviceStore<Ends>("songverse.transitions", {
  fallback: FIRST_ENDS,
  parse: (raw) => {
    const kept = (raw ? JSON.parse(raw) : {}) as Partial<Ends>;
    return { fromKey: text(kept.fromKey) ?? FIRST_ENDS.fromKey, toKey: text(kept.toKey) ?? FIRST_ENDS.toKey, lastChord: text(kept.lastChord), firstChord: text(kept.firstChord) };
  },
  format: (ends) => JSON.stringify(ends),
});

type Instrument = Exclude<ChordDiagramsValue, "OFF">;
const INSTRUMENTS = [
  ["GUITAR", "dashboard.diagramsGuitar"],
  ["UKULELE", "dashboard.diagramsUkulele"],
  ["PIANO", "dashboard.diagramsPiano"],
] as const;

/** The key's own chord: its 1. */
const tonic = (key: string) => {
  const chords = diatonicChords(key);
  return degreeChord(chords[0]?.chord.endsWith("m") ? "1m" : "1", key);
};

/**
 * Chord transitions (issue #1003), in the sidebar's Tools: the ways from one
 * key into another, as a set suggests them between two songs (issues #10,
 * #217), without a set. The one looked at is drawn on the instrument, from
 * the chord it leaves to the one it lands on, each heard with a tap.
 */
function TransitionsPage() {
  const { t } = useTranslation();
  const { me } = Route.useLoaderData();
  const player = useDiagramPlayer(me ?? undefined);
  const display = useDisplaySettings("PRACTICE", me ? { account: me, saved: me.displaySettings } : undefined);
  const [picked, setPicked] = useState<Instrument | null>(null);
  const instrument = picked ?? (display.chordDiagrams === "OFF" ? "GUITAR" : display.chordDiagrams);

  const ends = endsStore.use();
  const lastChord = ends.lastChord ?? tonic(ends.fromKey);
  const firstChord = ends.firstChord ?? tonic(ends.toKey);
  // The one chosen, for these ends only: others start from the first way in.
  const at = [ends.fromKey, ends.toKey, lastChord, firstChord].join(" ");
  const [choice, setChoice] = useState<{ at: string; degrees: string[] } | null>(null);
  const degrees = choice?.at === at ? choice.degrees : (transitionProgressions(ends.fromKey, ends.toKey, { firstChord, lastChord })[0]?.degrees ?? []);
  const choose = (next: string[]) => setChoice({ at, degrees: next });

  const steps: ChordStep[] = [
    { chord: lastChord, edge: true, role: "last" },
    ...(degrees.length > 0 ? degrees.map((degree) => ({ chord: degreeChord(degree, ends.toKey), role: "step" })) : [{ chord: null, role: "gap" }]),
    { chord: firstChord, edge: true, role: "first" },
  ];
  return (
    <div className="flex w-full flex-col gap-6" data-testid="transitions-page">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("nav.transitions")}</h1>
        <p className="text-sm text-muted-foreground">{t("chordTransitions.description")}</p>
      </div>
      <div className="grid grid-cols-1 items-start gap-6 @4xl:grid-cols-2">
        <Card>
          <CardContent className="flex flex-col gap-5">
            <div className="grid grid-cols-2 gap-4">
              <End
                id="from"
                title={t("chordTransitions.from")}
                chordLabel={t("chordTransitions.lastChord")}
                musicalKey={ends.fromKey}
                chord={lastChord}
                onKey={(fromKey) => endsStore.set({ ...ends, fromKey, lastChord: null })}
                onChord={(chord) => endsStore.set({ ...ends, lastChord: chord })}
              />
              <End
                id="to"
                title={t("chordTransitions.to")}
                chordLabel={t("chordTransitions.firstChord")}
                musicalKey={ends.toKey}
                chord={firstChord}
                onKey={(toKey) => endsStore.set({ ...ends, toKey, firstChord: null })}
                onChord={(chord) => endsStore.set({ ...ends, firstChord: chord })}
              />
            </div>
            <div className="flex flex-col gap-3 border-t pt-5" data-testid="transitions-shown">
              <div className="flex min-h-9 items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{t("chordTransitions.hear")}</p>
                <NativeSelect value={instrument} onChange={(event) => setPicked(event.target.value as Instrument)} aria-label={t("tuner.instrument")} data-testid="transitions-instrument">
                  {INSTRUMENTS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <ChordSteps steps={steps} expanded diagrams={instrument} notation={display.chordNotation} player={player} musicalKey={ends.toKey} />
              <div className="flex min-h-8 items-center">
                <TransitionVariations fromKey={ends.fromKey} toKey={ends.toKey} lastChord={lastChord} firstChord={firstChord} degrees={degrees} onChange={choose} />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <TransitionChordsChooser
              fromKey={ends.fromKey}
              toKey={ends.toKey}
              lastChord={lastChord}
              firstChord={firstChord}
              degrees={degrees}
              onChange={choose}
              diagrams={instrument}
              notation={display.chordNotation}
              player={player}
              framed={false}
              clearable={false}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** One side of it: the key, and the chord of it that's played there. */
function End({
  id,
  title,
  chordLabel,
  musicalKey,
  chord,
  onKey,
  onChord,
}: {
  id: "from" | "to";
  title: string;
  chordLabel: string;
  musicalKey: string;
  chord: string | null;
  onKey: (key: string) => void;
  onChord: (chord: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`transition-${id}-key`}>{title}</Label>
        <KeySelect id={`transition-${id}-key`} value={musicalKey} onChange={onKey} required className="w-full" data-testid={`transition-${id}-key`} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`transition-${id}-chord`} className="font-normal text-muted-foreground">
          {chordLabel}
        </Label>
        <NativeSelect id={`transition-${id}-chord`} value={chord ?? ""} onChange={(event) => onChord(event.target.value)} className="w-full" data-testid={`transition-${id}-chord`}>
          {diatonicChords(musicalKey).map((one) => (
            <option key={one.chord} value={one.chord}>
              {one.chord}
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  );
}
