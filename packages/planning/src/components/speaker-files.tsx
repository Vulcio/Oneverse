import { ApiError, editableSegments, type EventFile, type LineupPlace, type SetlistDetail, type SpeakerLink } from "@oneverse/core";
import { Check, Download, File, ListPlus, Presentation, Upload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { usePlanning } from "../host";

/**
 * What a date's speakers sent through their link (issue #526), on the date's
 * page and on its set's, for whoever sees the date; its team's admins remove
 * them. On its set's, whoever edits the set puts the slides made from one in
 * it (issue #886): never by itself, someone looks at them first. Shows
 * nothing while there's nothing.
 */
export function SpeakerFilesCard({ of, set, onAdded, refreshKey }: { of: { eventId: string; date: string } | { setlistId: string }; set?: SetlistDetail; onAdded?: (set: SetlistDetail) => void; refreshKey?: unknown }) {
  const { api, slides } = usePlanning();
  const { t } = useTranslation();
  const [files, setFiles] = useState<EventFile[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The set's presentations: one a corrected file took the place of is another now.
  const shown = set?.items.flatMap((item) => (item.deck ? [item.deck.id] : [])).join(" ");
  const which = JSON.stringify(of);
  const load = useCallback(async () => {
    try {
      setFiles((await api.listEventFiles(JSON.parse(which) as typeof of)).files);
    } catch (err) {
      // Not a date on one's calendar: nothing to show.
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      setFiles([]);
    }
  }, [api, which]);
  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [load, refreshKey, shown]);

  if (files.length === 0) return error ? <FieldError>{error}</FieldError> : null;
  const remove = async (file: EventFile) => {
    setRemoving(file.id);
    setError(null);
    try {
      await api.removeEventFile(file.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoving(null);
    }
  };
  // Its slides are made in the background: Slides says how far it got.
  const makeDeck = async (file: EventFile) => {
    setMaking(file.id);
    setError(null);
    try {
      const { deckId } = await api.makeEventFileDeck(file.id);
      window.location.assign(`${slides}/decks/${encodeURIComponent(deckId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    // Kept for "Back": the page may come from the browser's memory.
    await load().catch(() => {});
    setMaking(null);
  };
  const addToSet = async (file: EventFile, segmentId?: string) => {
    if (!set || !file.forSet) return;
    setAdding(file.id);
    setError(null);
    try {
      onAdded?.(await api.addSetlistItem(set.id, { deckId: file.forSet, ...(segmentId && { segmentId }) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(null);
    }
  };
  return (
    <Card data-testid="speaker-files">
      <CardHeader>
        <CardTitle>{t("speakerFiles.cardTitle")}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {files.map((file) => (
            <li key={file.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0" data-testid="speaker-file">
              <File className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1 basis-48">
                <a href={file.url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-medium hover:underline" title={file.filename}>
                  {file.filename}
                </a>
                <p className="text-xs text-muted-foreground">
                  {t("speakerFiles.sentBy", { name: file.sentBy })} · {formatBytes(file.sizeBytes)}
                </p>
                {file.checkedAt ? (
                  <p className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="speaker-file-checked">
                    <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
                    {t("speakerFiles.checkedBy", { name: file.sentBy })}
                  </p>
                ) : null}
              </div>
              {set && file.forSet && shown?.split(" ").includes(file.forSet) ? (
                <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="speaker-file-in-set">
                  <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
                  {t("speakerFiles.inSet")}
                </span>
              ) : set && file.forSet && editableSegments(set).length > 0 ? (
                // In which segment (issue #887): a speaker's isn't at the end of the service.
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button size="sm" disabled={adding !== null} data-testid="speaker-file-add" />}>
                    <ListPlus />
                    {t(adding === file.id ? "speakerFiles.addingToSet" : "speakerFiles.addToSet")}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-44">
                    {editableSegments(set).map((segment) => (
                      <DropdownMenuItem key={segment.id} onClick={() => void addToSet(file, segment.id)} data-testid="speaker-file-segment">
                        {segment.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : set?.canEdit && file.forSet ? (
                <Button size="sm" disabled={adding !== null} onClick={() => void addToSet(file)} data-testid="speaker-file-add">
                  <ListPlus />
                  {t(adding === file.id ? "speakerFiles.addingToSet" : "speakerFiles.addToSet")}
                </Button>
              ) : null}
              {slides && file.deckId ? (
                <Button variant="outline" size="sm" render={<a href={`${slides}/decks/${encodeURIComponent(file.deckId)}`} />} data-testid="speaker-file-deck">
                  <Presentation />
                  {t("speakerFiles.openDeck")}
                </Button>
              ) : slides && file.canMakeDeck ? (
                <Button variant="outline" size="sm" disabled={making !== null} onClick={() => void makeDeck(file)} data-testid="speaker-file-make-deck">
                  <Presentation />
                  {t(making === file.id ? "speakerFiles.makingDeck" : "speakerFiles.makeDeck")}
                </Button>
              ) : null}
              <Button variant="ghost" size="icon" className="size-8" render={<a href={file.url} download={file.filename} target="_blank" rel="noopener noreferrer" />} aria-label={`${t("speakerFiles.download")} ${file.filename}`}>
                <Download />
              </Button>
              {file.canRemove ? <ConfirmButton label={t("speakerFiles.remove")} confirmLabel={t("speakerFiles.confirmRemove")} busyLabel={t("common.loading")} cancelLabel={t("speakerFiles.keep")} busy={removing === file.id} onConfirm={() => remove(file)} /> : null}
            </li>
          ))}
        </ul>
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
    </Card>
  );
}

/** On the line-up, beside someone without an account: emails them the link to send files with, and shows it once to pass on another way. */
export function SpeakerLinkButton({ teamId, eventId, date, place, onSent }: { teamId: string; eventId: string; date: string; place: LineupPlace; onSent: () => Promise<void> }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [link, setLink] = useState<SpeakerLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Whether the one now shown replaced another.
  const [replaced, setReplaced] = useState(false);
  const before = place.speakerLinkSentAt;
  const send = async () => {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      setReplaced(!!before);
      setLink(await api.sendSpeakerLink(teamId, eventId, date, place.id));
      await onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => void send()} title={before ? t("speakerFiles.sentOn", { date: new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(before)) }) : undefined} data-testid="speaker-link-send" data-sent={!!before}>
        <Upload />
        {before ? t("speakerFiles.sendAgain") : t("speakerFiles.sendLink")}
      </Button>
      {link ? (
        <div className="order-last flex basis-full flex-col gap-2 rounded-md border p-2.5" data-testid="speaker-link" data-emailed={link.emailed}>
          <p className="text-xs text-muted-foreground" role="status">
            {t(link.emailed ? "speakerFiles.linkSent" : "speakerFiles.linkNotSent", { name: place.displayName })} {replaced ? t("speakerFiles.linkReplaces") : null}
          </p>
          <div className="flex gap-2">
            <Input readOnly value={link.url} className="h-8 text-xs" aria-label={t("speakerFiles.copyLink")} onFocus={(event) => event.target.select()} />
            <Button size="sm" variant="outline" className="h-8" onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => {})}>
              {copied ? t("speakerFiles.copied") : t("speakerFiles.copyLink")}
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <FieldError className="order-last basis-full">{error}</FieldError> : null}
    </>
  );
}
