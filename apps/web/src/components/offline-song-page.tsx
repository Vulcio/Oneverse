import { Scaled } from "@oneverse/ui/components/scaled";
import { chartNotation, cueSectionsOf, inlineSafeType, keptFile, renderChart, type Attachment } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { FileText, Mic } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSungLine } from "#/lib/sung-line";
import { useTranslation } from "react-i18next";
import { DisplayPanel } from "#/components/display-panel";
import { chartDisplayProps, displayModeOf, useDiagramPlayer, useDisplaySettings } from "#/lib/display-settings";
import { KeyControl } from "#/components/key-control";
import { ChartWithDiagrams } from "#/components/chord-diagrams";
import { useChartNotes } from "#/components/notes";
import { useSongNotes } from "#/lib/notes";
import { downloadBlob } from "@oneverse/ui/lib/download";
import { useSongPlayback } from "#/components/song-playback";
import { songPlaybackStore } from "#/lib/playback";
import { fileLoader } from "#/lib/song-files";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { setMode, useMode } from "#/lib/mode";
import { keysOffline } from "#/lib/offline-db";
import { deviceStorage } from "#/lib/offline-data";

import type { OfflineSong } from "#/lib/offline-song";

/**
 * A song's page offline (issue #52): read-only - its chart as written, with
 * the player's chord settings, the files kept on the device, and Live.
 */
export function OfflineSongPage({ song }: { song: OfflineSong }) {
  const { t } = useTranslation();
  const { mode } = useMode();
  // How this mode reads (issue #209), as the Display panel changes it.
  const displayMode = displayModeOf(mode);
  const display = useDisplaySettings(displayMode, {
    account: { chordNotation: song.notation, capoDisplayMode: song.capoDisplay, chordDiagrams: song.diagrams, chordColors: song.colors },
    saved: song.displaySettings,
  });
  const player = useDiagramPlayer(song.player);
  const [keptFiles, setKeptFiles] = useState<Set<string>>(new Set());
  // Another key for now (issue #965): kept only while it's open, without the network.
  const [practised, setPractised] = useState({ song: song.songVersionId, steps: 0 });
  const steps = practised.song === song.songVersionId ? practised.steps : 0;
  const songKey = song.document.defaults.key ?? null;
  const chart = useMemo(
    () =>
      renderChart(song.document, null, {
        transposeSteps: steps,
        notation: chartNotation(display.chordNotation),
        capoDisplay: display.capoDisplayMode === "FINGERED" ? "shapes" : "sounding",
        suggestedCapo: song.capo,
      }),
    [song, steps, display.chordNotation, display.capoDisplayMode],
  );

  // The notes kept with it (issue #256); new ones wait for the network.
  const notesContext = { songVersionId: song.songVersionId };
  const notes = useChartNotes({ state: useSongNotes(notesContext), chart, document: song.document, show: display.notes, marks: display.noteMarks, style: display.noteStyle, context: notesContext });

  useEffect(() => {
    void keysOffline("files").then((keys) => setKeptFiles(new Set(keys)));
  }, [song.songVersionId]);

  // What plays with it (issue #366): of the files kept on the device ("Include audio").
  const playbackStore = useMemo(() => songPlaybackStore(song.songVersionId), [song.songVersionId]);
  // The line sung as the music plays (issue #365).
  const chartArea = useRef<HTMLDivElement>(null);
  useSungLine(chartArea, song.songVersionId, chart, song.document);
  const playback = useSongPlayback({
    songVersionId: song.songVersionId,
    title: song.title,
    artist: song.artists,
    returnTo: `/library/${song.songVersionId}`,
    attachments: song.attachments.filter((file) => keptFiles.has(file.id)),
    load: fileLoader(song.songVersionId, true),
    youtube: null,
    tempo: chart.tempo,
    tempoUnit: chart.tempoUnit,
    metronomeBeats: chart.metronomeBeats,
    timeSignature: chart.timeSignature,
    store: playbackStore,
    stems: { songKey, extraSteps: steps, cueSections: cueSectionsOf(song.document) },
    docked: mode === "practice",
  });

  async function open(file: Attachment) {
    const blob = await keptFile<Blob>(deviceStorage(), file.id);
    if (!blob) return;
    // A blob: URL is this page's own origin: only a type that can't carry a
    // script is shown there, anything else is saved instead (issue #112).
    const type = inlineSafeType(file.mimeType);
    if (!type) return downloadBlob(blob, file.filename);
    window.open(URL.createObjectURL(new Blob([blob], { type })), "_blank");
  }

  return (
    <div className="flex flex-col gap-6" data-testid="offline-song">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold">
            {song.title}
            {song.versionName ? <span className="font-normal text-muted-foreground"> — {song.versionName}</span> : null}
          </h1>
          {song.artists ? <p className="text-sm text-muted-foreground">{song.artists}</p> : null}
          <p className="text-sm text-muted-foreground">{t("offline.songReadOnly")}</p>
        </div>
        <div className="flex items-center gap-2">
        <DisplayPanel mode={displayMode} settings={display} player={player} className="h-9" />
        {notes.button}
        {mode === "practice" ? playback.control : null}
        <Button onClick={() => setMode("live")} render={<Link to="/library/$songVersionId/live" params={{ songVersionId: song.songVersionId }} />}>
            <Mic />
            {t("live.start")}
          </Button>
        </div>
      </div>

      <KeyControl songKey={songKey} steps={steps} onChange={(next) => setPractised({ song: song.songVersionId, steps: next })} hint={t("transpose.practiceHint")} testId="offline-key" />

      {/* Practice: what plays, of the files kept on the device, docked at the bottom. */}
      {playback.dock}

      {/* No box around the chart (issue #504), as on the song's own page. */}
      <div>
        {notes.top}
        <Scaled ref={chartArea} by={display.textSize}>
          <ChartWithDiagrams chart={chart} {...chartDisplayProps(display)} player={player} songVersionId={song.songVersionId} notes={notes.layer} />
        </Scaled>
        {notes.dialogs}
      </div>

      {song.attachments.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("offline.files")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {song.attachments.map((file) => (
              <div key={file.id} className="flex items-center gap-3 text-sm" data-testid="offline-file">
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{file.filename}</span>
                {file.sizeBytes ? <span className="text-xs text-muted-foreground">{formatBytes(file.sizeBytes)}</span> : null}
                {keptFiles.has(file.id) ? (
                  <Button variant="outline" size="sm" onClick={() => void open(file)}>
                    {t("offline.openFile")}
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">{t("offline.fileNotKept")}</span>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
