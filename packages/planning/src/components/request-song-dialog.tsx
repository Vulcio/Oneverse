import { ApiError, type SetlistDetail } from "@oneverse/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { Textarea } from "@oneverse/ui/components/textarea";
import { usePlanning } from "../host";

/**
 * Request a song (issue #621): its title, its artist when it's known, and a
 * link and a note if they help. It goes in the set as a Requested line; the set's music
 * leaders are told.
 */
export function RequestSongDialog({ set, segmentId, title: typed, left, onBack, onClose, onAdded }: { set: SetlistDetail; /** The segment it goes in (issue #887). */ segmentId?: string; title: string; left: number | null; onBack: () => void; onClose: () => void; onAdded: (set: SetlistDetail) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [title, setTitle] = useState(typed);
  const [artist, setArtist] = useState("");
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      onAdded(await api.addSetlistItem(set.id, { ...(segmentId && { segmentId }), request: { title: title.trim(), ...(artist.trim() && { artist: artist.trim() }), ...(link.trim() && { link: link.trim() }), ...(note.trim() && { note: note.trim() }) } }));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === "SONG_REQUEST_LIMIT") setError(t("songRequests.noneLeft"));
      else setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="running-order-request-dialog">
        <DialogHeader>
          <DialogTitle>{t("songRequests.request")}</DialogTitle>
          <DialogDescription>{t("songRequests.requestHint")}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="song-request-title">{t("songRequests.title")}</Label>
            <Input id="song-request-title" required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} data-testid="song-request-title" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="song-request-artist">{t("songRequests.artist")}</Label>
            <Input id="song-request-artist" aria-describedby="song-request-artist-hint" maxLength={200} value={artist} onChange={(event) => setArtist(event.target.value)} data-testid="song-request-artist" />
            <p id="song-request-artist-hint" className="text-xs text-muted-foreground">
              {t("songRequests.artistUnknownHint")}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="song-request-link">{t("songRequests.link")}</Label>
            <Input id="song-request-link" type="url" maxLength={500} placeholder="https://" value={link} onChange={(event) => setLink(event.target.value)} data-testid="song-request-link" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="song-request-note">{t("songRequests.note")}</Label>
            <Textarea id="song-request-note" maxLength={1000} rows={3} value={note} onChange={(event) => setNote(event.target.value)} data-testid="song-request-note" />
          </div>
          {left !== null ? <p className="text-xs text-muted-foreground">{t("songRequests.left", { count: left })}</p> : null}
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onBack}>
              {t("songRequests.back")}
            </Button>
            <Button type="submit" disabled={busy || !title.trim()} data-testid="song-request-send">
              {t("songRequests.send")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
