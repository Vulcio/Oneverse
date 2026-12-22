import { ApiError, type SetlistDetail, type SetlistItem } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { ExternalLink, HandHelping } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Label } from "@oneverse/ui/components/label";
import { Textarea } from "@oneverse/ui/components/textarea";
import { SongPicker, type PickedSong } from "#/components/song-picker";
import { TeamAccessDialog } from "@oneverse/planning/components/team-access";
import { apiClient } from "#/lib/api-client";

/**
 * A song asked for in a set (issue #621), as its row reads in Songverse: what
 * was asked for, by whom, with its link and note; its music leaders put the
 * song in its place - one found in what can go in the set, added to the
 * library first if it isn't there - or decline it with a note. Who asked is
 * told either way.
 */
export function SongRequestLine({ setlistId, item, teamName, canEdit, onAnswered }: { setlistId: string; item: SetlistItem; teamName: string | null; canEdit: boolean; onAnswered: (set: SetlistDetail) => void }) {
  const { t } = useTranslation();
  const request = item.request!;
  const [choosing, setChoosing] = useState(false);
  const [declining, setDeclining] = useState(false);

  return (
    <span className="flex min-w-0 flex-col gap-0.5" data-testid="set-request-row">
      <span className="flex flex-wrap items-center gap-1.5">
        <HandHelping className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-medium" data-testid="set-request-title">
          {request.title}
        </span>
        {request.artist ? <span className="text-muted-foreground">· {request.artist}</span> : null}
        <Badge variant="muted">{t("songRequests.requested")}</Badge>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {request.requestedBy ? <span>{t("songRequests.by", { name: request.requestedBy.displayName })}</span> : null}
        {request.link ? (
          <a href={request.link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 underline" data-testid="set-request-link">
            {t("songRequests.openLink")}
            <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : null}
      </span>
      {request.note ? <span className="text-xs whitespace-pre-line text-muted-foreground">“{request.note}”</span> : null}
      {canEdit ? (
        <span className="mt-1 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setChoosing(true)} data-testid="set-request-choose">
            {t("songRequests.choose")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDeclining(true)} data-testid="set-request-decline">
            {t("songRequests.decline")}
          </Button>
        </span>
      ) : null}
      {choosing ? <ChooseSongDialog setlistId={setlistId} item={item} teamName={teamName} onClose={() => setChoosing(false)} onAnswered={onAnswered} /> : null}
      {declining ? <DeclineDialog setlistId={setlistId} item={item} onClose={() => setDeclining(false)} onAnswered={onAnswered} /> : null}
    </span>
  );
}

function ChooseSongDialog({ setlistId, item, teamName, onClose, onAnswered }: { setlistId: string; item: SetlistItem; teamName: string | null; onClose: () => void; onAnswered: (set: SetlistDetail) => void }) {
  const { t } = useTranslation();
  const request = item.request!;
  const [query, setQuery] = useState(request.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<PickedSong | null>(null);

  const choose = async (song: PickedSong, teamAccess?: "share" | "move") => {
    setBusy(true);
    setError(null);
    try {
      onAnswered(await apiClient.answerSongRequest(setlistId, item.id, { songVersionId: song.id, ...(teamAccess && { teamAccess }) }));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === "SONG_NOT_SHARED") setAsking(song);
      else setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  return (
    <>
      <Dialog open={!asking} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-lg" data-testid="set-request-choose-dialog">
          <DialogHeader>
            <DialogTitle>{t("songRequests.chooseTitle", { title: request.title })}</DialogTitle>
            <DialogDescription>{t("songRequests.chooseHint")}</DialogDescription>
          </DialogHeader>
          <SongPicker
            addableTo={setlistId}
            lyrics
            query={query}
            onQueryChange={setQuery}
            placeholder={t("sets.searchPlaceholder")}
            empty={t("sets.noResults")}
            disabled={busy}
            onPick={(song) => void choose(song)}
            testIds={{ input: "set-request-search", item: "set-request-result" }}
            autoFocus
          />
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button variant="outline" render={<Link to="/library/new" target="_blank" />} data-testid="set-request-new-song">
              {t("songRequests.newSong")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <TeamAccessDialog
        testId="set-request-team-access"
        song={asking?.label ?? null}
        team={teamName ?? ""}
        description={t("sets.teamAccess.description", { team: teamName ?? "" })}
        busy={busy}
        error={asking ? error : null}
        onChoose={(access) => asking && void choose(asking, access)}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}

function DeclineDialog({ setlistId, item, onClose, onAnswered }: { setlistId: string; item: SetlistItem; onClose: () => void; onAnswered: (set: SetlistDetail) => void }) {
  const { t } = useTranslation();
  const request = item.request!;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decline = async () => {
    setBusy(true);
    setError(null);
    try {
      onAnswered(await apiClient.answerSongRequest(setlistId, item.id, { ...(note.trim() && { note: note.trim() }) }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="set-request-decline-dialog">
        <DialogHeader>
          <DialogTitle>{t("songRequests.declineTitle", { title: request.title })}</DialogTitle>
          <DialogDescription>{t("songRequests.declineHint", { name: request.requestedBy?.displayName ?? "" })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="song-request-decline-note">{t("songRequests.declineNote")}</Label>
          <Textarea id="song-request-decline-note" maxLength={500} rows={3} value={note} onChange={(event) => setNote(event.target.value)} data-testid="set-request-decline-note" />
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("songRequests.back")}
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => void decline()} data-testid="set-request-decline-send">
            {t("songRequests.decline")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
