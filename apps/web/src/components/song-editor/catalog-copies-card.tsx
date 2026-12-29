import type { Attachment, SongCatalogCopies } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { ChevronDown, Download, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@oneverse/ui/components/collapsible";
import { FieldError } from "@oneverse/ui/components/field";
import { downloadBlob } from "@oneverse/ui/lib/download";
import { apiClient } from "#/lib/api-client";

type Copy = SongCatalogCopies["copies"][number];

/**
 * The same song elsewhere (issue #1039): the other owners' songs started
 * from the same catalogue number - another organisation's, a team's -
 * each with its own chart and files, opened from here. Nothing is copied:
 * only each copy's owner changes it. Shown only when there are some.
 */
export function CatalogCopiesCard({ songVersionId }: { songVersionId: string }) {
  const { t } = useTranslation();
  const [found, setFound] = useState<SongCatalogCopies | null>(null);

  useEffect(() => {
    let live = true;
    setFound(null);
    apiClient
      .getSongCatalogCopies(songVersionId)
      .then((answer) => live && setFound(answer))
      // An older API, or nothing to show: no card.
      .catch(() => live && setFound(null));
    return () => {
      live = false;
    };
  }, [songVersionId]);

  if (!found || found.copies.length === 0) return null;
  const numbers = found.numbers.map((number) => `${number.abbreviation ?? number.catalogName} ${number.entryCode}`).join(", ");

  return (
    <Card data-testid="catalog-copies">
      <CardHeader>
        <CardTitle>{t("songEditor.copies.title")}</CardTitle>
        <CardDescription>{t("songEditor.copies.description", { numbers })}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {found.copies.map((copy) => (
            <CopyRow key={copy.id} copy={copy} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function CopyRow({ copy }: { copy: Copy }) {
  const { t } = useTranslation();
  const [files, setFiles] = useState<Attachment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const owner = copy.owner.scope === "GLOBAL" ? t("songEditor.copies.global") : (copy.owner.name ?? t("songEditor.copies.someone"));

  useEffect(() => {
    let live = true;
    // The files this person may see on that copy, as its own page shows them.
    apiClient
      .listAttachments(copy.id)
      .then((list) => live && setFiles(list.filter((file) => file.type !== "AUDIO")))
      .catch(() => live && setFiles([]));
    return () => {
      live = false;
    };
  }, [copy.id]);

  async function download(file: Attachment) {
    setBusy(file.id);
    setError(null);
    try {
      downloadBlob(await apiClient.downloadAttachment(copy.id, file.id), file.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0" data-testid="catalog-copy">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium" data-testid="catalog-copy-owner">
            {owner}
          </span>
          <span className="text-xs text-muted-foreground">
            {[copy.hasWords ? t("songEditor.copies.hasChart") : t("songEditor.copies.noChart"), files && files.length > 0 ? t("songEditor.copies.files", { count: files.length }) : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <Button render={<Link to="/library/$songVersionId" params={{ songVersionId: copy.id }} />} variant="outline" size="sm">
          {t("songEditor.copies.open")}
        </Button>
      </div>
      {files && files.length > 0 ? (
        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronDown className="size-3 transition-transform group-data-[panel-open]:rotate-180" />
            {t("songEditor.copies.showFiles")}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-1 flex flex-col gap-1">
              {files.map((file) => (
                <li key={file.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <FileText className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{file.filename}</span>
                  </span>
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busy === file.id} onClick={() => void download(file)}>
                    <Download />
                    {t("songEditor.copies.download")}
                  </Button>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </li>
  );
}
