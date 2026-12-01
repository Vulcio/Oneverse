import { nearestString, tunerFlats, tunerInstrument, tunerReadout, tunerTuning } from "@oneverse/core";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CentsBar, TunerDisplays, TunerNoteReadout, TunerSettingsCard, TunerStart, TunerStrings, TunerTarget } from "#/components/tuner/tuner-page-parts";
import { Card, CardContent } from "@oneverse/ui/components/card";
import { IN_TUNE_CENTS, stopTuner, updateTunerSettings, useTuner } from "#/lib/tuner-engine";

export const Route = createFileRoute("/_protected/tuner")({
  // A song's tuning (issue #355): "Tune" beside its chord diagrams opens the tuner set to it.
  validateSearch: (search: Record<string, unknown>): { instrument?: string; tuning?: string } => ({
    ...(typeof search.instrument === "string" && { instrument: search.instrument }),
    ...(typeof search.tuning === "string" && { tuning: search.tuning }),
  }),
  component: TunerPage,
});

/**
 * The Tuner (issue #3), in the sidebar's Tools beside the metronome: the
 * nearest note and how far off, in cents, on a strobe, a wheel, a needle or
 * a spectrum; an instrument's strings to tune to; the concert pitch, a
 * temperament from a key, the detector and the microphone's sensitivity -
 * all kept on this device. Built from brice's strobe tuner.
 */
function TunerPage() {
  const { t } = useTranslation();
  const { status, settings, reading } = useTuner();
  // The microphone is let go when the page is.
  useEffect(() => () => stopTuner(), []);
  const search = Route.useSearch();
  useEffect(() => {
    if (search.instrument) updateTunerSettings({ instrument: search.instrument, tuning: search.tuning ?? null });
  }, [search.instrument, search.tuning]);

  const instrument = tunerInstrument(settings.instrument);
  const tuning = tunerTuning(instrument, settings.tuning);
  const flats = tunerFlats(settings.tonic, tuning?.strings);
  const readout = tunerReadout(reading, { inTuneCents: IN_TUNE_CENTS, precision: settings.precision });
  const string = reading && tuning ? nearestString(reading.hz, tuning.strings, settings.a4) : -1;

  return (
    <div className="flex w-full flex-col gap-6" data-testid="tuner">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("nav.tuner")}</h1>
        <p className="text-sm text-muted-foreground">{t("tuner.description")}</p>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 @5xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardContent className="flex flex-col gap-5">
            <TunerTarget instrument={instrument} tuning={tuning} a4={settings.a4} />
            <TunerNoteReadout reading={reading} readout={readout} flats={flats} />
            <TunerDisplays settings={settings} />
            <CentsBar readout={readout} shown={!!reading} />
            {tuning ? <TunerStrings strings={tuning.strings} active={string} inTune={readout.inTune} a4={settings.a4} /> : null}
            <TunerStart status={status} />
          </CardContent>
        </Card>

        <TunerSettingsCard settings={settings} />
      </div>
    </div>
  );
}
