import { songCredit, ApiError, cueSectionsOf, keptSetSong, onlineOrKept, transposeKey, type Attachment, type SetlistSongView, type SongLink } from "@oneverse/core";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Pencil } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MetronomeSongButton } from "#/components/metronome";
import { PracticeAutoscroll } from "#/components/practice-autoscroll";
import { PlayerChart, renderPlayerChart } from "#/components/player-chart";
import { SongBeatPopover } from "#/components/song-beat-picker";
import { TracksView } from "#/components/tracks-view";
import { stemsOf } from "#/lib/stem-files";
import { KeyControl, nearestSteps } from "#/components/key-control";
import { TempoControl } from "#/components/tempo-control";
import { TempoText } from "#/components/tempo-fields";
import { SyncControl } from "#/components/sync-control";
import { useSongPlayback } from "#/components/song-playback";
import { setPlaybackStore, usePrefetchSetItem } from "#/lib/playback";
import { fileLoader, songFiles } from "#/lib/song-files";
import { ChartOrPdf, setSongViewStore } from "#/components/chart-or-pdf";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { apiClient } from "#/lib/api-client";
import { displayModeOf, displaySeed, useDisplaySettings } from "#/lib/display-settings";
import { useMode } from "#/lib/mode";
import { deviceStorage, useKeepSet } from "#/lib/offline-data";
import { setItemTitle, setlistTitle, transposeLabel } from "#/lib/setlists";
import { SetSongAfter } from "#/components/set-song-after";
import { TextItemSlides } from "#/components/set-text-item";
import { PassageReading } from "#/components/set-passage-item";
import { DeckItemSlides, SetMediaSlides, slidesUrl, TurnIntoSlides } from "#/components/set-deck-item";
import { useSongBeats, withSongBeat } from "#/lib/song-beats";
import { useNeighboursReady } from "#/lib/neighbours";
import { useSongView } from "#/lib/song-views";
import { useSyncSong } from "#/lib/sync-client";

/**
 * One song of a set, readable by anyone who can open the set - guests
 * included, and songs that aren't in the viewer's own library - with the
 * notes seen in the set (issue #256) and a way through the set in order.
 */
export const Route = createFileRoute("/_protected/sets/$setlistId_/songs/$itemId")({
  // A note's thread to open (issue #256): from a notification.
  validateSearch: (search: Record<string, unknown>): { note?: string } => (typeof search.note === "string" && search.note ? { note: search.note } : {}),
  // Null when the set or song doesn't exist or isn't visible to this user.
  // Offline, from the set kept on the device (issue #50).
  loader: ({ params }) =>
    onlineOrKept(
      () =>
        apiClient.getSetlistSong(params.setlistId, params.itemId).catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        }),
      () => keptSetSong(deviceStorage(), params.setlistId, params.itemId),
    ),
  component: SetSongRoute,
});

function SetSongRoute() {
  const { t } = useTranslation();
  const view = Route.useLoaderData();
  // Kept on the device as it's opened, to play offline (issue #50).
  useKeepSet(view?.set.id);
  if (!view) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-2xl font-semibold">{t("sets.notFoundTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("sets.notFoundDescription")}</p>
        <Button variant="outline" render={<Link to="/sets" />}>{t("sets.backToSets")}</Button>
      </div>
    );
  }
  return <SetSongPage view={view} />;
}

function SetSongPage({ view }: { view: SetlistSongView }) {
  const { t, i18n } = useTranslation();
  const { set, item, song } = view;
  // Also in a segment of one's team, without the rest of the set (issue #887).
  const canEdit = view.canEditItem ?? set.canEdit;
  const { note } = Route.useSearch();
  const navigate = useNavigate();
  useSongView(song?.id);
  // Sync play (issue #13): the leader's song, followed.
  useSyncSong(set.id, item.id, (itemId) => void navigate({ to: "/sets/$setlistId/songs/$itemId", params: { setlistId: set.id, itemId } }));

  // The arrangement's key and tempo, with the set's own key on top.
  const arrangement = view.arrangement?.document.defaults;
  const songTempo = arrangement?.tempo ?? song?.tempo ?? null;
  // The set's own (issue #382), else the song's.
  const ownTempo = item.tempoOverride ?? songTempo;
  // One without any goes by the beat given to it here (issue #967).
  const beatHere = useSongBeats()(song?.id);
  const beat = ownTempo ? null : beatHere;
  const tempo = ownTempo ?? beat?.tempo ?? null;
  const router = useRouter();
  // What's open to them (Admin > Features): Oneverse Slides, to turn a text into slides.
  const features = Route.useRouteContext().session?.features;
  const changeTempo = canEdit
    ? (tempoOverride: number | null) => void apiClient.updateSetlistItem(set.id, item.id, { tempoOverride }).then(() => router.invalidate())
    : null;
  // The song's rather than its version's (issue #978): this set's own version gives its up, another keeps its for the other sets.
  const playSongTempo = async () => {
    if (!song || !view.arrangement) return;
    if (view.arrangement.setOnly) {
      const { document } = view.arrangement;
      await apiClient.updateArrangement(view.arrangement.id, { document: { ...document, defaults: { ...document.defaults, tempo: null } } });
      await apiClient.updateSetlistItem(set.id, item.id, { tempoOverride: null });
    } else await apiClient.updateSetlistItem(set.id, item.id, { tempoOverride: song.tempo });
    await router.invalidate();
  };
  // The key the set plays it in: its arrangement's, with the set's own transposition on top.
  const setKey = song?.key ? transposeKey(song.key, (arrangement?.transposeSteps ?? 0) + item.transposeSteps) : null;
  // Another key for now (issue #965), on this screen: until the song is left, or the set's key changes.
  const keyFor = `${item.id}:${item.arrangementId ?? ""}:${item.transposeSteps}`;
  const [moved, setMoved] = useState({ for: keyFor, steps: 0 });
  const extraSteps = moved.for === keyFor ? moved.steps : 0;
  const [keyError, setKeyError] = useState<string | null>(null);
  const saveKey = () =>
    apiClient
      .updateSetlistItem(set.id, item.id, { transposeSteps: nearestSteps(item.transposeSteps + extraSteps) })
      .then(() => router.invalidate())
      .then(() => setKeyError(null))
      .catch((err: unknown) => setKeyError(err instanceof Error ? err.message : String(err)));
  const playedKey = setKey ? transposeKey(setKey, extraSteps) : null;
  // The note the song's tempo counts (issue #377), its time signature's default when it doesn't say.
  const tempoUnit = song?.document.defaults.tempoUnit ?? null;
  // The version's own metronome pattern (issue #384), else the player's.
  const metronomeBeats = song?.document.defaults.metronomeBeats ?? null;
  const ownSignature = arrangement?.timeSignature ?? song?.document.defaults.timeSignature ?? null;
  const timeSignature = beat ? { numerator: beat.numerator, denominator: beat.denominator } : ownSignature;
  const details = [
    t("sets.songOfSet", { position: item.position + 1, count: set.itemCount }),
    // The set's own transposition, from the arrangement's key.
    song ? transposeLabel(song.key && arrangement ? (transposeKey(song.key, arrangement.transposeSteps) ?? song.key) : song.key, item.transposeSteps, t) : null,
    view.arrangement ? t("sets.playedAs", { name: view.arrangement.name }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const reference = useVersionReference(song?.id ?? null, view.arrangement?.linkId ?? null);
  const { mode } = useMode();
  const files = useSetSongFiles(song?.id ?? null, mode === "practice");
  const returnTo = `/sets/${set.id}/songs/${item.id}`;
  const setName = setlistTitle(set, t, i18n.language);
  // What plays with it (issue #366): the person's choice for the song in this set, or the Sync play leader's for everyone.
  const playbackStore = useMemo(() => setPlaybackStore(set.id, item.id, view.view.preferences?.playback), [set.id, item.id]);
  const playback = useSongPlayback({
    songVersionId: song?.id ?? "",
    title: song?.title ?? "",
    artist: song ? songCredit(song) : null,
    imageUrl: song?.imageUrl,
    returnTo,
    attachments: files.attachments,
    load: fileLoader(song?.id ?? "", files.offline),
    // The version's reference video (issue #346), from its start; else the song's own.
    youtube: youtubeOf(reference, files.songVideo),
    tempo,
    tempoUnit,
    timeSignature,
    metronomeBeats,
    store: playbackStore,
    set: { id: set.id, itemId: item.id, name: setName },
    versionMultitrackId: view.arrangement?.multitrackId ?? null,
    // Chosen for the song in this set: the set's own multitrack by default (issue #127).
    choiceKey: song ? `${song.id}@${set.id}` : undefined,
    stems: {
      songKey: song?.key,
      targetKey: setKey,
      extraSteps,
      cueSections: files.cueSections,
      record: files.offline ? undefined : { songKey: song?.key ?? undefined, playedKey: playedKey && playedKey !== song?.key ? playedKey : undefined, attachments: files.attachments, setlist: { id: set.id, name: setName }, onSaved: files.reload },
    },
    docked: !!song && mode === "practice",
  });
  // The chart, where autoscroll goes; its sizes, as the mode has them.
  const chartArea = useRef<HTMLDivElement>(null);
  const displayMode = displayModeOf(mode);
  const display = useDisplaySettings(displayMode, displaySeed(view.view));
  const played = useMemo(() => (song ? withSongBeat(renderPlayerChart(view, undefined, undefined, undefined, extraSteps), beatHere) : null), [view, song, extraSteps, beatHere]);
  useNeighboursReady("/sets/$setlistId/songs/$itemId", set.id, [view.nextItemId, view.previousItemId]);
  // The next song's, fetched ahead while this one's open (issue #366).
  usePrefetchSetItem(set.id, view.nextItemId ?? null, mode === "practice");

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/sets/$setlistId"
        params={{ setlistId: set.id }}
        className="flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {setlistTitle(set, t, i18n.language)}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold">{setItemTitle(view, t)}</h1>
          <p className="text-sm text-muted-foreground">
            {details}
            {song ? (
              <>
                {" · "}
                <TempoControl
                  key={item.id}
                  songVersionId={song.id}
                  metronomeId={item.id}
                  tempo={ownTempo}
                  songTempo={song.tempo}
                  versionTempo={arrangement?.tempo}
                  tempoUnit={tempoUnit}
                  timeSignature={ownSignature}
                  metronomeBeats={metronomeBeats}
                  hint={t("tempo.setHint")}
                  onChange={changeTempo}
                  onUseSongTempo={() => void playSongTempo()}
                  testId="set-tempo"
                />
              </>
            ) : null}
          </p>
          {/* Its key, there to be changed (issue #965): for oneself, or for everyone by those who change the set. */}
          {song ? (
            <div className="flex flex-wrap items-center gap-2 py-1">
              <KeyControl songKey={setKey} steps={extraSteps} onChange={(steps) => setMoved({ for: keyFor, steps })} hint={t("transpose.setHint")} testId="set-key">
                {canEdit ? (
                  <Button type="button" variant="outline" className="h-9 rounded-full pointer-coarse:h-11" title={t("transpose.saveToSetHint")} onClick={() => void saveKey()} data-testid="set-key-save">
                    {t("transpose.saveToSet")}
                  </Button>
                ) : null}
              </KeyControl>
              {keyError ? <p className="text-sm text-destructive" role="alert">{keyError}</p> : null}
            </div>
          ) : null}
          {reference ? (
            <a href={reference.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 self-start text-sm text-primary hover:underline" data-testid="version-reference">
              <ExternalLink className="size-3.5" />
              {t("sets.versionReference", { label: reference.label })}
            </a>
          ) : null}
          {view.sharedBy ? (
            <div>
              <Badge variant="muted">{t("sets.sharedBy", { name: view.sharedBy.displayName })}</Badge>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SyncControl
            setId={set.id}
            song={song ? { songId: item.id, tempo, tempoUnit, timeSignature, metronomeBeats } : undefined}
            className="h-8"
          />
          {song && mode === "practice" ? playback.control : null}
          {song && !(mode === "practice" && playback.source === "METRONOME") ? (
            <MetronomeSongButton
              songId={item.id}
              songVersionId={song.id}
              tempo={ownTempo}
              tempoUnit={tempoUnit}
              timeSignature={ownSignature}
              metronomeBeats={metronomeBeats}
              variant="button"
              className="h-8"
            />
          ) : song && !ownTempo ? (
            // The dock's metronome starts it; its beat, picked here, is changed here.
            <SongBeatPopover songVersionId={song.id} metronomeId={item.id} beat={beat} timeSignature={ownSignature} trigger={<Button type="button" variant="outline" className="h-8 tabular-nums" data-testid="set-beat" />}>
              {beat ? <TempoText>{`${beat.tempo} BPM · ${beat.numerator}/${beat.denominator}`}</TempoText> : t("songBeat.set")}
              <ChevronDown className="opacity-60" />
            </SongBeatPopover>
          ) : null}
          {/* Its own version for this set (issues #16, #752): for those who change the set, the song theirs to change or not. */}
          {song && view.inLibrary && canEdit ? <ChangeForSet setlistId={set.id} itemId={item.id} songVersionId={song.id} /> : null}
          {song && view.inLibrary ? (
            <Button variant="outline" size="sm" render={<Link to="/library/$songVersionId" params={{ songVersionId: song.id }} />}>
                {t("sets.openInLibrary")}
              </Button>
          ) : null}
        </div>
      </div>

      {/* What plays with it, docked at the bottom (issues #64, #66, #366). */}
      {playback.dock}

      {song ? (
        // The chart, its chord grid (issue #238), its words (issue #416), the Drums view (issue #107) or the song's PDF (issue #152).
        <div ref={chartArea}>
        <ChartOrPdf
          songVersionId={song.id}
          display={{ mode: displayMode, settings: display }}
          overlay={mode === "practice" && played ? <PracticeAutoscroll key={item.id} songVersionId={song.id} chart={played} document={song.document} area={chartArea} metronomeId={item.id} /> : undefined}
          defaultView={view.view.liveView ?? "CHART"}
          store={setSongViewStore(set.id, item.id, view.view.preferences)}
          // Its parts as lanes (issue #374), when it has stems.
          tracks={
            mode === "practice" && played && stemsOf(files.attachments).length > 0 ? (
              <TracksView songVersionId={song.id} chart={played} document={song.document} attachments={files.attachments} cueSections={files.cueSections?.sections ?? []} />
            ) : undefined
          }
          grid={
            <PlayerChart view={view} extraSteps={extraSteps} openNoteId={note} grid />
          }
          sheet={{ playedKey: played?.key ?? null, steps: view.item.transposeSteps + extraSteps, songId: item.id, tempo: played ?? {}, chart: played ?? null, player: view.view, print: { title: song.title, credits: songCredit(song) } }}
          words={
            <PlayerChart view={view} extraSteps={extraSteps} openNoteId={note} words />
          }
          drums={<PlayerChart view={view} extraSteps={extraSteps} openNoteId={note} drums />}
        >
          <PlayerChart view={view} extraSteps={extraSteps} openNoteId={note} />
        </ChartOrPdf>
        </div>
      ) : view.text ? (
        // Slides of text (issue #305), as the screens show them.
        <Card>
          <CardContent className="flex flex-col gap-6">
            {/* Made into a deck, to dress it up in Oneverse Slides (issue #648). */}
            {canEdit && features?.includes("slides") && slidesUrl() ? <TurnIntoSlides setlistId={set.id} itemId={item.id} onTurned={() => void router.invalidate()} /> : null}
            <TextItemSlides text={view.text} />
          </CardContent>
        </Card>
      ) : view.passage ? (
        // A Bible passage (issue #301), with its copyright beneath.
        <Card>
          <CardContent>
            <PassageReading passage={view.passage} />
          </CardContent>
        </Card>
      ) : view.deck || view.quiz ? (
        // A deck of slides (issue #646), as the screens show them, with its notes; or a quiz on its own (#709).
        <Card>
          <CardContent className="flex flex-col gap-6">
            {view.deck?.media && canEdit && features?.includes("slides") && slidesUrl() ? <TurnIntoSlides media setlistId={set.id} itemId={item.id} onTurned={() => void router.invalidate()} /> : null}
            {view.deck?.media ? <SetMediaSlides setlistId={set.id} itemId={item.id} deck={view.deck} canEdit={canEdit} onChanged={() => void router.invalidate()} /> : <DeckItemSlides deck={(view.deck ?? view.quiz)!} quiz={!view.deck} />}
          </CardContent>
        </Card>
      ) : null}

      {item.notes ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("sets.setNotes")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm whitespace-pre-wrap">{item.notes}</p>
          </CardContent>
        </Card>
      ) : null}

      {/* What happens after it, and the next song underneath when it runs on into it. */}
      <SetSongAfter view={view} onChanged={() => void router.invalidate()} />

      <nav className="flex items-center justify-between gap-3" aria-label={t("sets.songs")}>
        {view.previousItemId ? (
          <Button variant="outline" render={<Link to="/sets/$setlistId/songs/$itemId" params={{ setlistId: set.id, itemId: view.previousItemId }} />}>
              <ChevronLeft />
              {t("sets.previousSong")}
            </Button>
        ) : (
          <span />
        )}
        {view.nextItemId ? (
          <Button variant="outline" render={<Link to="/sets/$setlistId/songs/$itemId" params={{ setlistId: set.id, itemId: view.nextItemId }} />}>
              {t("sets.nextSong")}
              <ChevronRight />
            </Button>
        ) : null}
      </nav>
    </div>
  );
}

/** A set's song's files, for what plays with it (issue #366): from the API, or the device's copy offline; listed in Practice only. */
function useSetSongFiles(songVersionId: string | null, listed: boolean) {
  // Bumped when a part's recorded here, to list the files again.
  const [reload, setReload] = useState(0);
  const [files, setFiles] = useState<{ attachments: Attachment[]; offline: boolean; songVideo: string | null; cueSections?: ReturnType<typeof cueSectionsOf> }>({
    attachments: [],
    offline: false,
    songVideo: null,
  });
  useEffect(() => {
    if (!listed || !songVersionId) return;
    let cancelled = false;
    Promise.all([songFiles(songVersionId), apiClient.getSongVersion(songVersionId).catch(() => null)])
      .then(([files, version]) => ({
        ...files,
        songVideo: version?.identifiers.find((identifier) => identifier.type === "YOUTUBE")?.value ?? null,
        // Its sections, for the cue points (issue #110).
        ...(version ? { cueSections: cueSectionsOf(version.documentJson) } : {}),
      }))
      .then((next) => {
        if (!cancelled) setFiles(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [listed, songVersionId, reload]);
  return { ...files, reload: () => setReload((n) => n + 1) };
}

/** The video a set's song plays: its version's reference recording when it's a YouTube video (issue #346), else the song's own. */
function youtubeOf(link: SongLink | null, songVideo: string | null): { id: string; start: number | null } | null {
  if (link?.service === "YOUTUBE" && link.value) return { id: link.value, start: link.startSeconds };
  return songVideo ? { id: songVideo, start: null } : null;
}

/** The reference recording the set's version plays along to (issue #346), when the viewer sees it. */
function useVersionReference(songVersionId: string | null, linkId: string | null): SongLink | null {
  const [link, setLink] = useState<SongLink | null>(null);
  useEffect(() => {
    setLink(null);
    if (!songVersionId || !linkId) return;
    let live = true;
    apiClient.listSongLinks(songVersionId).then(
      (links) => live && setLink(links.find((one) => one.id === linkId) ?? null),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [songVersionId, linkId]);
  return link;
}

/** Opens the set song's own version (made from the one the set plays, the first time), to change it just in this set. */
function ChangeForSet({ setlistId, itemId, songVersionId }: { setlistId: string; itemId: string; songVersionId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function open() {
    setOpening(true);
    setError(null);
    try {
      const { arrangementId } = await apiClient.createSetArrangement(setlistId, itemId, t("sets.justThisSet"));
      await navigate({ to: "/library/$songVersionId/arrangements/$arrangementId", params: { songVersionId, arrangementId } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setOpening(false);
    }
  }
  return (
    <>
      <Button variant="outline" size="sm" disabled={opening} title={t("sets.changeForSetHint")} onClick={() => void open()} data-testid="change-for-set">
        <Pencil />
        {t("sets.changeForSet")}
      </Button>
      {error ? <p className="w-full text-sm text-destructive">{error}</p> : null}
    </>
  );
}
