import type { JobSummary, JobsStatus } from "@oneverse/core";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { apiClient } from "#/lib/api-client";
import { FieldError } from "@oneverse/ui/components/field";

/** How long ago, for a heartbeat: seconds, then minutes. */
function ago(at: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000));
  return seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

/**
 * Background jobs (issue #92): whether the Worker is running (its
 * heartbeat), each queue's jobs, and the last ones done - the backfills'
 * results among them. Refreshed every few seconds while it's shown.
 */
export function BackgroundJobsCard() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<JobsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState<string | null>(null);

  const load = useCallback(() => {
    apiClient
      .getJobsStatus()
      .then((next) => {
        setStatus(next);
        setError(null);
        setNow(Date.now());
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  /** What a job did, in words. */
  function outcome(job: JobSummary): string {
    if (job.state === "failed") return t("jobs.failed", { error: job.error ?? "?" });
    const result = job.result as Record<string, unknown> | null;
    // A backfill's lookups that failed are tried again next time (issue #93).
    const notLookedUp = Number(result?.failed ?? 0) > 0 ? ` ${t("jobs.notLookedUp", { count: Number(result?.failed) })}` : "";
    switch (job.name) {
      case "artwork-backfill":
        return t("artwork.backfilled", { tried: 0, found: 0, ...result }) + notLookedUp;
      case "artist-backfill":
        return t("artistSettings.backfilled", { tried: 0, found: 0, ...result }) + notLookedUp;
      case "repeats-backfill":
        return t("jobs.repeatsDone", { songs: 0, same: 0, transposed: 0, chords: 0, lines: 0, linked: 0, ...result });
      case "artwork": {
        // Issue #93's outcome; before it, a found flag.
        const said = (result?.outcome as string | undefined) ?? (result?.found ? "found" : "nomatch");
        return said === "found" ? t("jobs.found") : said === "failed" ? t("jobs.lookupFailed") : said === "skipped" ? t("jobs.skipped") : t("jobs.notFound");
      }
      case "artist":
        return result
          ? t(result.failed ? "jobs.artistFailed" : "jobs.artistFound", { picture: result.picture ? t("jobs.yes") : t("jobs.no"), bios: Number(result.bios ?? 0) })
          : t("jobs.alreadyLookedUp");
      default:
        return t("jobs.done");
    }
  }

  return (
    <Card data-testid="background-jobs">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 text-sm">
          {t("jobs.title")}
          <Button variant="ghost" size="icon" aria-label={t("jobs.refresh")} onClick={load}>
            <RefreshCw />
          </Button>
        </CardTitle>
        <CardDescription>{t("jobs.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error ? (
          <FieldError>
            {error}
          </FieldError>
        ) : null}
        {status ? (
          <>
            {/* What's running (issue #164): a Worker not redeployed with the API runs other code. */}
            <div className="flex flex-col gap-1 text-sm" data-testid="server-version">
              <p>
                {t("jobs.version", { version: status.server.version })}
                {status.server.commit ? <span className="text-muted-foreground"> ({status.server.commit})</span> : null}
              </p>
              {status.server.migration ? <p className="text-muted-foreground">{t("jobs.migration", { name: status.server.migration })}</p> : null}
              {status.worker?.version && status.worker.version !== status.server.version ? (
                <p className="text-destructive" data-testid="worker-version">
                  {t("jobs.workerVersionDifferent", { version: status.worker.version })}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-1 text-sm" data-testid="jobs-runner">
              {status.worker ? (
                <p>{t("jobs.workerSeen", { ago: ago(status.worker.at, now), host: status.worker.host })}</p>
              ) : (
                <p className={status.api ? "text-muted-foreground" : "text-destructive"}>{t("jobs.workerMissing")}</p>
              )}
              {status.thisApiRunsJobs ? <p className="text-muted-foreground">{t("jobs.apiRuns")}</p> : null}
              {status.worker?.settingsKey === "missing" || status.worker?.settingsKey === "different" ? (
                <p className="text-destructive" data-testid="worker-settings-key">
                  {t(status.worker.settingsKey === "missing" ? "jobs.workerKeyMissing" : "jobs.workerKeyDifferent")}
                </p>
              ) : null}
              {/* Recorded takes need ffmpeg where the jobs run (issue #127). */}
              {(() => {
                const ffmpeg = (status.worker ?? status.api)?.ffmpeg;
                if (ffmpeg === null || ffmpeg === undefined) return null;
                return ffmpeg ? (
                  <p className="text-muted-foreground" data-testid="jobs-ffmpeg">
                    {t("jobs.ffmpeg", { version: ffmpeg })}
                  </p>
                ) : (
                  <p className="text-destructive" data-testid="jobs-ffmpeg">
                    {t("jobs.ffmpegMissing")}
                  </p>
                );
              })()}
            </div>
            <ul className="flex flex-col divide-y rounded-md border text-sm">
              {status.queues.map((queue) => (
                <li key={queue.name} className="flex flex-wrap items-baseline justify-between gap-2 p-3" data-testid={`queue-${queue.name}`}>
                  <span className="font-medium">{t(`jobs.queue_${queue.name}`, { defaultValue: queue.name })}</span>
                  <span className={queue.failed > 0 ? "text-destructive" : "text-muted-foreground"}>{t("jobs.counts", queue)}</span>
                </li>
              ))}
            </ul>
            {status.failed.length > 0 || status.failedWithoutDetails > 0 ? (
              <div className="flex flex-col gap-2" data-testid="jobs-failed">
                <p className="text-sm font-medium">{t("jobs.failedJobs")}</p>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {status.failed.map((job, index) => (
                    <li key={`${job.queue}-${job.name}-${job.finishedAt}-${index}`} className="flex flex-wrap gap-x-2">
                      <span className="font-medium">
                        {t(`jobs.job_${job.name}`, { defaultValue: job.name })}
                        {job.subject ? ` · ${job.subject}` : ""}
                      </span>
                      <span className="break-all text-destructive">{outcome(job)}</span>
                      {job.finishedAt ? <span className="text-xs text-muted-foreground">{new Date(job.finishedAt).toLocaleString(i18n.language)}</span> : null}
                    </li>
                  ))}
                </ul>
                {status.failedWithoutDetails > 0 ? (
                  <p className="text-sm text-muted-foreground">{t("jobs.failedWithoutDetails", { count: status.failedWithoutDetails })}</p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <ConfirmButton
                    label={t("jobs.clearFailed")}
                    confirmLabel={t("jobs.clearFailedConfirm")}
                    busyLabel={t("admin.running")}
                    cancelLabel={t("admin.cancel")}
                    busy={clearing}
                    onConfirm={async () => {
                      setClearing(true);
                      try {
                        const { cleared: count } = await apiClient.clearFailedJobs();
                        setCleared(t("jobs.cleared", { count }));
                        load();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : String(err));
                      } finally {
                        setClearing(false);
                      }
                    }}
                  />
                </div>
              </div>
            ) : null}
            {cleared ? (
              <p className="text-sm text-muted-foreground" role="status">
                {cleared}
              </p>
            ) : null}
            {/* The scheduled jobs, run now besides their schedule (issue #235). */}
            <div className="flex flex-col gap-2" data-testid="jobs-scheduled">
              <p className="text-sm font-medium">{t("jobs.scheduled")}</p>
              <p className="text-xs text-muted-foreground">{t("jobs.scheduledHint")}</p>
              <ul className="flex flex-col gap-1.5 text-sm">
                {(["make-event-sets", "event-reminders", "clean-up-notifications", "record-live-sessions", "end-gone-live-sessions", "give-back-screens", "forget-set-recordings"] as const).map((name) => (
                  <li key={name} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{t(`jobs.job_${name}`)}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void apiClient.runScheduledJob(name).then(
                          () => {
                            setCleared(t("jobs.runQueued", { name: t(`jobs.job_${name}`) }));
                            load();
                          },
                          (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
                        )
                      }
                      data-testid={`run-${name}`}
                    >
                      {t("jobs.runNow")}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
            {/* The library's repeated sections (issue #231): counted, or the same and transposed ones linked. */}
            <div className="flex flex-col gap-2" data-testid="jobs-repeats">
              <p className="text-sm font-medium">{t("jobs.job_repeats-backfill")}</p>
              <p className="text-xs text-muted-foreground">{t("jobs.repeatsHint")}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void apiClient.backfillRepeats({}).then(
                      () => {
                        setCleared(t("jobs.runQueued", { name: t("jobs.job_repeats-backfill") }));
                        load();
                      },
                      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
                    )
                  }
                  data-testid="repeats-count"
                >
                  {t("jobs.repeatsCount")}
                </Button>
                <ConfirmButton
                  label={t("jobs.repeatsLink")}
                  confirmLabel={t("jobs.repeatsLinkConfirm")}
                  busyLabel={t("jobs.repeatsLink")}
                  cancelLabel={t("admin.cancel")}
                  busy={false}
                  onConfirm={() =>
                    apiClient.backfillRepeats({ apply: true }).then(
                      () => {
                        setCleared(t("jobs.runQueued", { name: t("jobs.job_repeats-backfill") }));
                        load();
                      },
                      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
                    )
                  }
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">{t("jobs.recent")}</p>
              {status.recent.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("jobs.noRecent")}</p>
              ) : (
                <ul className="flex flex-col gap-1.5 text-sm" data-testid="jobs-recent">
                  {status.recent.map((job, index) => (
                    <li key={`${job.queue}-${job.name}-${job.finishedAt}-${index}`} className="flex flex-wrap gap-x-2">
                      <span className="font-medium">
                        {t(`jobs.job_${job.name}`, { defaultValue: job.name })}
                        {job.subject ? ` · ${job.subject}` : ""}
                      </span>
                      <span className={job.state === "failed" ? "text-destructive" : "text-muted-foreground"}>{outcome(job)}</span>
                      {job.finishedAt ? <span className="text-xs text-muted-foreground">{new Date(job.finishedAt).toLocaleString(i18n.language)}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
