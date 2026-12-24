import { UNUSED_AFTER_DAYS, type UnusedFilesReport } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClient } from "#/lib/api-client";
import { formatBytes } from "@oneverse/ui/lib/format-bytes";
import { Alert, AlertTitle } from "@oneverse/ui/components/alert";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { FieldError } from "@oneverse/ui/components/field";

/**
 * What nothing uses in the storage (issue #794): looked for by the Worker when
 * asked, shown, and deleted only when the admin says so.
 */
export function UnusedFilesCard({ initial }: { initial: UnusedFilesReport | null }) {
  const { t, i18n } = useTranslation();
  const [report, setReport] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const working = report?.state === "looking" || report?.state === "deleting";

  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void apiClient.adminGetUnusedFiles().then((now) => setReport(now.report), () => undefined), 2000);
    return () => clearInterval(timer);
  }, [working]);

  async function run(start: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await start();
      setReport((await apiClient.adminGetUnusedFiles()).report);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  const day = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { dateStyle: "medium" });
  const checked = report && { checked: report.checkedFiles, checkedSize: formatBytes(report.checkedBytes) };
  const found = report?.state === "ready" && !report.otherStorage && report.files > 0 ? report : null;

  return (
    <Card data-testid="unused-files">
      <CardHeader>
        <CardTitle className="text-sm">{t("admin.unusedFilesTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t("admin.unusedFilesDescription", { days: UNUSED_AFTER_DAYS })}</p>

        {report ? (
          <div role="status" className="flex flex-col gap-1 text-sm">
            {report.state === "looking" ? <p>{t("admin.unusedFilesLooking")}</p> : null}
            {report.state === "deleting" ? <p>{t("admin.unusedFilesDeleting")}</p> : null}
            {report.state === "failed" || report.state === "stopped" ? <p>{t("admin.unusedFilesStopped")}</p> : null}
            {report.state === "deleted" ? <p>{t("admin.unusedFilesDeleted", { count: report.deletedFiles, size: formatBytes(report.deletedBytes) })}</p> : null}
            {report.state === "ready" && report.otherStorage ? <p>{t("admin.unusedFilesOtherStorage")}</p> : null}
            {report.state === "ready" && !report.otherStorage && report.files === 0 ? <p>{t("admin.unusedFilesNone", checked!)}</p> : null}
            {found ? <p className="font-medium">{t("admin.unusedFilesFound", { files: found.files, size: formatBytes(found.bytes), ...checked! })}</p> : null}
            {found?.oldest && found.newest ? <p>{t("admin.unusedFilesDates", { oldest: day(found.oldest), newest: day(found.newest) })}</p> : null}
            {working ? null : <p className="text-xs text-muted-foreground">{t("admin.unusedFilesLookedAt", { date: new Date(report.askedAt).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) })}</p>}
          </div>
        ) : null}

        {found ? (
          <>
            <div>
              <p className="text-xs font-medium">{t("admin.unusedFilesLargest")}</p>
              <ul className="flex flex-col divide-y" data-testid="unused-files-largest">
                {found.largest.map((file) => (
                  <li key={file.key} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                    <span className="min-w-0 truncate font-mono" title={file.key}>
                      {file.key}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {day(file.storedAt)} · {formatBytes(file.bytes)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <Alert variant="warning">
              <AlertTitle className="line-clamp-none">{t("admin.unusedFilesWarning")}</AlertTitle>
            </Alert>
          </>
        ) : null}

        {error ? <FieldError>{error}</FieldError> : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" disabled={pending || working} onClick={() => void run(() => apiClient.adminLookForUnusedFiles())}>
            {t(report ? "admin.unusedFilesLookAgain" : "admin.unusedFilesLook")}
          </Button>
          {found ? (
            <ConfirmButton
              label={t("admin.unusedFilesDelete")}
              confirmLabel={t("admin.unusedFilesConfirmDelete")}
              busyLabel={t("admin.unusedFilesDeleting")}
              cancelLabel={t("admin.cancel")}
              busy={pending}
              onConfirm={() => run(() => apiClient.adminDeleteUnusedFiles(found.id))}
            />
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
