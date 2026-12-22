import { useSongSearch } from "@oneverse/app/song-search";
import { ApiError, SONG_REQUEST_DECLINE_REASONS, type MetadataMatch, type SongRequestDeclineReason, type SongRequestTarget, type SongRequestView } from "@oneverse/core";
import { Check, HandHelping, Music, Plus, Search, ThumbsUp } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Textarea } from "@oneverse/ui/components/textarea";
import { cn } from "@oneverse/ui/lib/utils";
import { formatSetDay } from "@oneverse/ui/lib/dates";
import { HostLink, usePlanning } from "../host";

type Tab = "open" | "done" | "declined";
const targetKey = (target: { kind: string; id: string }) => `${target.kind}:${target.id}`;

/** A title or artist as two people would both type it (the API's own check is the one that counts). */
const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The open request for the same song, for the same team or organisation: by a provider's ID, else by title and artist. */
function alreadyAsked(open: SongRequestView[], forKey: string, title: string, artist: string, match: MetadataMatch | null): SongRequestView | null {
  const sources = new Set(match?.sources.map((source) => `${source.provider}:${source.id}`) ?? []);
  return (
    open.find(
      (one) =>
        targetKey(one.for) === forKey &&
        ((one.match?.sources.some((source) => sources.has(`${source.provider}:${source.id}`)) ?? false) || (fold(one.title) === fold(title) && fold(one.artist ?? "") === fold(artist))),
    ) ?? null
  );
}

/**
 * Library > Requests (issue #644): the songs asked for one's teams and
 * organisations, in one place - from sets and from here. Anyone in them
 * asks (or adds their vote to the same song); members fulfil one with a song
 * made for it or already in the library; admins confirm that, send it back,
 * or decline it with a reason. Songverse's and Oneverse's, the same.
 */
export function SongRequestsPage() {
  const { api, songRequests } = usePlanning();
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("open");
  const [filter, setFilter] = useState<string>("all");
  const [targets, setTargets] = useState<SongRequestTarget[] | null>(null);
  const [requests, setRequests] = useState<SongRequestView[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRequests(await api.listSongRequests({ status: tab }));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("requests.loadFailed"));
    }
  }, [api, tab, t]);
  useEffect(() => {
    void api.songRequestTargets().then(setTargets, () => setTargets([]));
  }, [api]);
  useEffect(() => {
    setRequests(null);
    void load();
  }, [load]);

  const replace = (next: SongRequestView) => setRequests((current) => current?.map((one) => (one.id === next.id ? next : one)) ?? current);
  const shown = (requests ?? []).filter((one) => filter === "all" || (filter === "mine" ? one.mine : targetKey(one.for) === filter));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6" data-testid="song-requests-page">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{t("requests.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("requests.description")}</p>
        </div>
        <Button onClick={() => setAsking(true)} disabled={!targets?.length} data-testid="song-requests-new">
          <Plus />
          {t("requests.new")}
        </Button>
      </div>
      {targets?.length === 0 ? <p className="text-sm text-muted-foreground">{t("requests.noTargets")}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist">
          {(["open", "done", "declined"] as const).map((one) => (
            <button
              key={one}
              type="button"
              role="tab"
              aria-selected={tab === one}
              onClick={() => setTab(one)}
              className={cn("rounded-md px-3 py-1 text-sm text-muted-foreground", tab === one && "bg-background font-medium text-foreground shadow-sm")}
              data-testid={`song-requests-tab-${one}`}
            >
              {t(`requests.tabs.${one}`)}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        {(targets?.length ?? 0) > 1 || requests?.some((one) => one.mine) ? (
          <div className="flex flex-wrap gap-1.5" data-testid="song-requests-filter">
            {[{ key: "all", label: t("requests.all") }, ...(targets ?? []).map((target) => ({ key: targetKey(target), label: target.name })), { key: "mine", label: t("requests.mine") }].map((chip) => (
              <button
                key={chip.key}
                type="button"
                aria-pressed={filter === chip.key}
                onClick={() => setFilter(chip.key)}
                className={cn("rounded-full border px-3 py-0.5 text-sm", filter === chip.key && "border-transparent bg-primary/15 font-medium")}
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {error ? <FieldError>{error}</FieldError> : null}
      {requests === null ? (
        <p className="text-sm text-muted-foreground">{t("requests.loading")}</p>
      ) : shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground" data-testid="song-requests-empty">
          {t(`requests.empty.${tab}`)}
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {shown.map((request) => (
            <RequestRow key={request.id} request={request} newSong={songRequests?.newSong} songHref={songRequests?.song} onChanged={replace} onGone={load} />
          ))}
        </ul>
      )}

      {asking && targets ? (
        <NewRequestDialog
          targets={targets}
          initialFor={filter !== "all" && filter !== "mine" ? filter : null}
          onClose={() => setAsking(false)}
          onAsked={() => {
            setAsking(false);
            setTab("open");
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function Cover({ match, className }: { match: MetadataMatch | null; className?: string }) {
  const src = match?.thumbnailUrl ?? match?.artworkUrl;
  return src ? (
    <img src={src} alt="" className={cn("size-14 shrink-0 rounded-md object-cover", className)} />
  ) : (
    <span className={cn("grid size-14 shrink-0 place-items-center rounded-md border border-dashed text-muted-foreground", className)}>
      <Music className="size-5" />
    </span>
  );
}

function RequestRow({ request, newSong, songHref, onChanged, onGone }: { request: SongRequestView; newSong?: ((id: string) => string) | undefined; songHref?: ((id: string) => string) | undefined; onChanged: (next: SongRequestView) => void; onGone: () => void }) {
  const { api, sets } = usePlanning();
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"find" | "decline" | "sendBack" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = request.status === "OPEN" || request.status === "FULFILLED";

  async function act(run: () => Promise<SongRequestView | void>) {
    setBusy(true);
    setError(null);
    try {
      const next = await run();
      if (next) onChanged(next);
      else onGone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("requests.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center" data-testid="song-request-row" data-request-id={request.id} data-status={request.status}>
      <div className="flex min-w-0 flex-1 gap-3">
        <Cover match={request.match} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="min-w-0">
            <span className="font-medium" data-testid="song-request-row-title">
              {request.title}
            </span>
            {request.artist ? <span className="text-muted-foreground"> · {request.artist}</span> : null}
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{request.for.name}</span>
            {request.requestedBy ? <span>{request.mine ? t("requests.askedByYou") : t("requests.askedBy", { name: request.requestedBy.displayName })}</span> : null}
            {request.sets.map((set) => (
              <span key={set.id}>
                {sets ? (
                  <HostLink href={sets.href(set.id)} className="underline">
                    {set.name || (set.eventDate ? formatSetDay(set.eventDate, i18n.language) : t("requests.aSet"))}
                  </HostLink>
                ) : (
                  set.name
                )}
              </span>
            ))}
            {request.votes > 0 ? <span data-testid="song-request-votes">{t("requests.votes", { count: request.votes })}</span> : null}
          </span>
          {request.note ? <span className="text-xs text-muted-foreground">“{request.note}”</span> : null}
          {request.status === "FULFILLED" && request.song ? (
            <span className="text-xs">
              <Badge variant="muted">{t("requests.waitingReview")}</Badge>{" "}
              {t("requests.foundBy", { name: request.fulfilledBy?.displayName ?? "" })}
              {": "}
              {songHref ? (
                <HostLink href={songHref(request.song.id)} className="underline">
                  {request.song.title}
                </HostLink>
              ) : (
                request.song.title
              )}
            </span>
          ) : null}
          {request.status === "DONE" && request.song ? (
            <span className="text-xs" data-testid="song-request-done">
              <Check className="inline size-3.5 text-primary" aria-hidden />{" "}
              {songHref ? (
                <HostLink href={songHref(request.song.id)} className="underline">
                  {request.song.title}
                </HostLink>
              ) : (
                request.song.title
              )}
              {request.fulfilledBy ? ` · ${t("requests.foundBy", { name: request.fulfilledBy.displayName })}` : null}
            </span>
          ) : null}
          {request.status === "DECLINED" ? (
            <span className="text-xs" data-testid="song-request-declined">
              {t(`requests.reasons.${request.declineReason ?? "OTHER"}`)}
              {request.reviewNote ? `: ${request.reviewNote}` : null}
              {request.reviewedBy ? ` · ${request.reviewedBy.displayName}` : null}
            </span>
          ) : null}
          {request.status === "OPEN" && request.reviewNote ? <span className="text-xs text-muted-foreground">{t("requests.sentBack", { note: request.reviewNote })}</span> : null}
          {error ? <FieldError>{error}</FieldError> : null}
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-1.5">
        {open && !request.mine ? (
          <Button size="sm" variant={request.voted ? "secondary" : "outline"} disabled={busy} aria-pressed={request.voted} onClick={() => void act(() => (request.voted ? api.unvoteSongRequest(request.id) : api.voteSongRequest(request.id)))} data-testid="song-request-vote">
            <ThumbsUp />
            {request.voted ? t("requests.voted") : t("requests.vote")}
          </Button>
        ) : null}
        {request.canFulfil && newSong ? (
          <Button size="sm" render={<HostLink href={newSong(request.id)} data-testid="song-request-create" />}>
            {t("requests.create")}
          </Button>
        ) : null}
        {request.canFulfil ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog("find")} data-testid="song-request-find">
            {t("requests.inLibrary")}
          </Button>
        ) : null}
        {request.canReview && request.status === "FULFILLED" ? (
          <>
            <Button size="sm" disabled={busy} onClick={() => void act(() => api.reviewSongRequest(request.id, { accept: true }))} data-testid="song-request-confirm">
              {t("requests.confirm")}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog("sendBack")} data-testid="song-request-send-back">
              {t("requests.sendBack")}
            </Button>
          </>
        ) : null}
        {request.canReview ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog("decline")} data-testid="song-request-decline">
            {t("requests.decline")}
          </Button>
        ) : null}
        {request.canWithdraw && request.mine && request.status === "OPEN" ? (
          <span data-testid="song-request-withdraw">
            <ConfirmButton label={t("requests.withdraw")} confirmLabel={t("requests.withdrawConfirm")} busyLabel={t("requests.withdraw")} cancelLabel={t("requests.cancel")} busy={busy} onConfirm={() => act(() => api.withdrawSongRequest(request.id))} />
          </span>
        ) : null}
      </div>

      {dialog === "find" ? (
        <FindSongDialog
          request={request}
          onClose={() => setDialog(null)}
          onPicked={(songVersionId) => {
            setDialog(null);
            void act(() => api.fulfilSongRequest(request.id, songVersionId));
          }}
        />
      ) : null}
      {dialog === "decline" ? (
        <DeclineDialog
          request={request}
          onClose={() => setDialog(null)}
          onDecline={(reason, note) => {
            setDialog(null);
            void act(() => api.declineSongRequest(request.id, { reason, ...(note && { note }) }));
          }}
        />
      ) : null}
      {dialog === "sendBack" ? (
        <SendBackDialog
          request={request}
          onClose={() => setDialog(null)}
          onSend={(note) => {
            setDialog(null);
            void act(() => api.reviewSongRequest(request.id, { accept: false, ...(note && { note }) }));
          }}
        />
      ) : null}
    </li>
  );
}

/** It's in the library: a song found by the library's search fulfils it. */
function FindSongDialog({ request, onClose, onPicked }: { request: SongRequestView; onClose: () => void; onPicked: (songVersionId: string) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [query, setQuery] = useState(request.title);
  const { songs, searching } = useSongSearch({ api }, query, { inLyrics: false, limit: 10 });
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="song-request-find-dialog">
        <DialogHeader>
          <DialogTitle>{t("requests.inLibraryTitle", { title: request.title })}</DialogTitle>
          <DialogDescription>{t("requests.inLibraryHint")}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input autoFocus className="pl-8" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("requests.searchLibrary")} data-testid="song-request-find-search" />
        </div>
        <ul className="flex max-h-72 flex-col overflow-y-auto">
          {songs.map((song) => (
            <li key={song.id}>
              <button type="button" className="flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left hover:bg-muted" onClick={() => onPicked(song.id)} data-testid="song-request-find-result">
                <span className="font-medium">{song.title}</span>
                {song.artists ? <span className="text-xs text-muted-foreground">{song.artists}</span> : null}
              </button>
            </li>
          ))}
          {!searching && songs.length === 0 && query.trim() ? <li className="px-2 py-1.5 text-sm text-muted-foreground">{t("requests.noSongs")}</li> : null}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function DeclineDialog({ request, onClose, onDecline }: { request: SongRequestView; onClose: () => void; onDecline: (reason: SongRequestDeclineReason, note: string) => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<SongRequestDeclineReason>("WRONG_SONG");
  const [note, setNote] = useState("");
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="song-request-decline-dialog">
        <DialogHeader>
          <DialogTitle>{t("requests.declineTitle", { title: request.title })}</DialogTitle>
          <DialogDescription>{t("requests.declineHint")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="song-request-reason">{t("requests.reason")}</Label>
          <NativeSelect id="song-request-reason" value={reason} onChange={(event) => setReason(event.target.value as SongRequestDeclineReason)} data-testid="song-request-reason">
            {SONG_REQUEST_DECLINE_REASONS.map((one) => (
              <option key={one} value={one}>
                {t(`requests.reasons.${one}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="song-request-decline-note">{reason === "OTHER" ? t("requests.noteRequired") : t("requests.noteOptional")}</Label>
          <Textarea id="song-request-decline-note" rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} data-testid="song-request-decline-note" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("requests.cancel")}
          </Button>
          <Button disabled={reason === "OTHER" && !note.trim()} onClick={() => onDecline(reason, note.trim())} data-testid="song-request-decline-send">
            {t("requests.decline")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SendBackDialog({ request, onClose, onSend }: { request: SongRequestView; onClose: () => void; onSend: (note: string) => void }) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="song-request-send-back-dialog">
        <DialogHeader>
          <DialogTitle>{t("requests.sendBackTitle", { title: request.title })}</DialogTitle>
          <DialogDescription>{t("requests.sendBackHint", { name: request.fulfilledBy?.displayName ?? "" })}</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} aria-label={t("requests.noteOptional")} data-testid="song-request-send-back-note" />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("requests.cancel")}
          </Button>
          <Button onClick={() => onSend(note.trim())} data-testid="song-request-send-back-send">
            {t("requests.sendBack")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Ask for a song (issue #644): who it's for, its title (and artist), the
 * right one picked among the providers' answers with its cover - or asked by
 * name. One already asked for shows so, and asking again adds one's vote; one
 * already in the library says so.
 */
function NewRequestDialog({ targets, initialFor, onClose, onAsked }: { targets: SongRequestTarget[]; initialFor: string | null; onClose: () => void; onAsked: () => void }) {
  const { api, songRequests } = usePlanning();
  const { t } = useTranslation();
  const [forKey, setForKey] = useState(initialFor ?? (targets[0] ? targetKey(targets[0]) : ""));
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [note, setNote] = useState("");
  const [results, setResults] = useState<MetadataMatch[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<MetadataMatch | null>(null);
  const [open, setOpen] = useState<SongRequestView[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const library = useSongSearch({ api }, title.trim().length >= 3 ? `${title} ${artist}`.trim() : "", { inLyrics: false, limit: 3 });

  useEffect(() => {
    void api.listSongRequests({ status: "open" }).then(setOpen, () => setOpen([]));
  }, [api]);

  // The providers' answers, a moment after typing stops.
  useEffect(() => {
    const query = title.trim();
    if (query.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      api
        .searchMetadata(query, artist.trim() || undefined)
        .then((answer) => !cancelled && setResults(answer.matches.slice(0, 6)))
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setSearching(false));
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, title, artist]);

  const askedTitle = picked?.title ?? title.trim();
  const askedArtist = picked?.artist ?? artist.trim();
  const existing = useMemo(() => (askedTitle ? alreadyAsked(open, forKey, askedTitle, askedArtist, picked) : null), [open, forKey, askedTitle, askedArtist, picked]);
  const target = targets.find((one) => targetKey(one) === forKey);

  async function ask() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await api.createSongRequest({
        ...(target.kind === "team" ? { teamId: target.id } : { organizationId: target.id }),
        title: askedTitle,
        ...(askedArtist && { artist: askedArtist }),
        ...(picked && { match: picked }),
        ...(note.trim() && { note: note.trim() }),
      });
      onAsked();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("requests.failed"));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="song-request-new-dialog">
        <DialogHeader>
          <DialogTitle>{t("requests.newTitle")}</DialogTitle>
          <DialogDescription>{t("requests.newHint")}</DialogDescription>
        </DialogHeader>
        {targets.length > 1 ? (
          <div className="flex flex-col gap-1.5">
            <Label>{t("requests.for")}</Label>
            <div className="flex flex-wrap gap-1.5" data-testid="song-request-for">
              {targets.map((one) => (
                <button
                  key={targetKey(one)}
                  type="button"
                  aria-pressed={forKey === targetKey(one)}
                  onClick={() => setForKey(targetKey(one))}
                  className={cn("rounded-full border px-3 py-1 text-sm", forKey === targetKey(one) && "border-transparent bg-primary/15 font-medium")}
                >
                  {one.name}
                  {one.kind === "organization" ? <span className="text-muted-foreground"> · {t("requests.organization")}</span> : null}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("requests.forOne", { name: target?.name ?? "" })}</p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="song-request-new-title">{t("songRequests.title")}</Label>
            <Input
              id="song-request-new-title"
              autoFocus
              maxLength={200}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                setPicked(null);
              }}
              data-testid="song-request-new-title"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="song-request-new-artist">{t("songRequests.artist")}</Label>
            <Input
              id="song-request-new-artist"
              maxLength={200}
              value={artist}
              onChange={(event) => {
                setArtist(event.target.value);
                setPicked(null);
              }}
              aria-describedby="song-request-new-artist-hint"
              data-testid="song-request-new-artist"
            />
            <p id="song-request-new-artist-hint" className="text-xs text-muted-foreground">
              {t("songRequests.artistUnknownHint")}
            </p>
          </div>
        </div>

        {results !== null || searching ? (
          <div className="flex flex-col gap-1" data-testid="song-request-results">
            <span className="text-xs text-muted-foreground">{searching ? t("requests.searching") : results?.length ? t("requests.pickOne") : t("requests.noMatches")}</span>
            {results?.map((match) => {
              const key = match.sources.map((source) => `${source.provider}:${source.id}`).join(",");
              const selected = picked?.sources[0]?.id === match.sources[0]?.id && picked?.sources[0]?.provider === match.sources[0]?.provider;
              const asked = alreadyAsked(open, forKey, match.title, match.artist ?? "", match);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setPicked(selected ? null : match)}
                  className={cn("flex items-center gap-3 rounded-lg border border-transparent p-1.5 text-left hover:bg-muted", selected && "border-primary bg-primary/10")}
                  data-testid="song-request-result"
                >
                  <Cover match={match} className="size-11" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{match.title}</span>
                    <span className="truncate text-xs text-muted-foreground">{[match.artist, match.releaseDate?.slice(0, 4)].filter(Boolean).join(" · ")}</span>
                    <span className="truncate text-xs text-muted-foreground">{[...new Set(match.sources.map((source) => source.name ?? source.provider))].join(" · ")}</span>
                  </span>
                  {asked ? <Badge variant="muted">{t("requests.alreadyAsked")}</Badge> : selected ? <Check className="size-4 text-primary" aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {library.songs.length > 0 ? (
          <div className="rounded-md bg-muted px-3 py-2 text-sm" data-testid="song-request-in-library">
            {t("requests.inLibraryAlready")}{" "}
            {library.songs.map((song, index) => (
              <span key={song.id}>
                {index > 0 ? ", " : null}
                {songRequests ? (
                  <HostLink href={songRequests.song(song.id)} className="font-medium underline">
                    {song.title}
                  </HostLink>
                ) : (
                  <span className="font-medium">{song.title}</span>
                )}
              </span>
            ))}
          </div>
        ) : null}

        {existing ? (
          <div className="flex items-center gap-2 rounded-md border border-primary/40 px-3 py-2 text-sm" data-testid="song-request-already-asked">
            <HandHelping className="size-4 shrink-0 text-primary" aria-hidden />
            <span>
              {existing.mine
                ? t("requests.youAsked")
                : t("requests.askedAlready", { name: existing.requestedBy?.displayName ?? "", count: existing.votes })}
            </span>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="song-request-new-note">{t("requests.noteOptional")}</Label>
          <Textarea id="song-request-new-note" rows={2} maxLength={1000} placeholder={t("requests.notePlaceholder")} value={note} onChange={(event) => setNote(event.target.value)} data-testid="song-request-new-note" />
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("requests.cancel")}
          </Button>
          {existing && !existing.mine ? (
            <Button disabled={busy || existing.voted} onClick={() => void ask()} data-testid="song-request-new-vote">
              <ThumbsUp />
              {existing.voted ? t("requests.voted") : t("requests.addVote")}
            </Button>
          ) : (
            <Button disabled={busy || !!existing || !askedTitle} onClick={() => void ask()} data-testid="song-request-new-send">
              {picked ? t("requests.ask") : t("requests.askByName")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
