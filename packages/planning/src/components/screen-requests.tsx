import type { DateScreen, ScreenRequestToAnswer } from "@oneverse/core";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { formatSetDate } from "@oneverse/ui/lib/dates";
import { Monitor } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePlanning } from "../host";

/**
 * An event date's organisation's screens (issue #623), on the date's page:
 * those its team uses, and "Ask to use the lobby TV on Sun 14 Dec" for the
 * others, with what was answered. Hidden outside an organisation, or when
 * it has no screens.
 */
export function DateScreensCard({ eventId, date, teamName }: { eventId: string; date: string; teamName: string }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [screens, setScreens] = useState<DateScreen[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.listDateScreens(eventId, date).then(setScreens);
  useEffect(() => {
    void load().catch(() => setScreens([]));
  }, [eventId, date]);
  if (screens.length === 0) return null;
  const day = formatSetDate(date, i18n.language);
  const ask = async (screen: DateScreen) => {
    setBusy(screen.id);
    setError(null);
    try {
      await api.askForScreen(screen.id, { eventId, date });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card data-testid="date-screens">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Monitor className="size-4 text-muted-foreground" aria-hidden />
          {t("screenRequests.dateTitle")}
        </CardTitle>
        <CardDescription>{t("screenRequests.dateDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {screens.map((screen) => {
            const status = screen.request?.status ?? null;
            return (
              <li key={screen.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0" data-testid="date-screen" data-name={screen.name} data-status={screen.allowed ? "ALLOWED" : (status ?? "")}>
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{screen.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {screen.allowed
                      ? t("screenRequests.dateAllowed", { team: teamName })
                      : status === "REQUESTED"
                        ? t("screenRequests.dateAsked")
                        : status === "APPROVED"
                          ? t("screenRequests.dateApproved")
                          : status === "DECLINED"
                            ? [t("screenRequests.dateDeclined"), screen.request?.note].filter(Boolean).join(": ")
                            : null}
                  </p>
                </div>
                {!screen.allowed && (status === null || status === "DECLINED") ? (
                  <Button size="sm" variant="outline" disabled={busy === screen.id} onClick={() => void ask(screen)} data-testid="date-screen-ask">
                    {status === "DECLINED" ? t("screenRequests.askAgain") : t("screenRequests.dateAsk", { name: screen.name, date: day })}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {error ? <FieldError>{error}</FieldError> : null}
      </CardContent>
    </Card>
  );
}

/**
 * The requests for an organisation's screens waiting for the viewer's
 * answer (issue #623): on the organisation's page, and on its approving
 * team's. Approve, or decline saying why. Hidden when none.
 */
export function ScreenRequestsCard({ only }: { only: { teamId: string } | { organizationId: string } }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const [requests, setRequests] = useState<ScreenRequestToAnswer[]>([]);
  const [declining, setDeclining] = useState<ScreenRequestToAnswer | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(only);
  const load = () => api.listScreenRequests(only).then(setRequests);
  useEffect(() => {
    void load().catch(() => setRequests([]));
  }, [key]);
  if (requests.length === 0) return null;
  const decide = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await action();
      setDeclining(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card data-testid="screen-requests">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Monitor className="size-4 text-muted-foreground" aria-hidden />
          {t("screenRequests.requestsTitle")}
        </CardTitle>
        <CardDescription>{t("screenRequests.requestsDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {requests.map((request) => (
            <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0" data-testid="screen-request-to-answer" data-screen={request.screen} data-team={request.team}>
              <div className="min-w-0 text-sm">
                <p className="font-medium">{request.screen}</p>
                <p className="text-xs text-muted-foreground">
                  {t("screenRequests.requestLine", { team: request.team, event: request.event, date: formatSetDate(request.date, i18n.language) })}
                  {request.requestedBy ? ` · ${t("screenRequests.askedBy", { name: request.requestedBy })}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" disabled={busy === request.id} onClick={() => void decide(request.id, () => api.approveScreenRequest(request.id))} data-testid="screen-request-approve">
                  {t("screenRequests.approve")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === request.id}
                  onClick={() => {
                    setNote("");
                    setDeclining(request);
                  }}
                  data-testid="screen-request-decline"
                >
                  {t("screenRequests.decline")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {error ? <FieldError>{error}</FieldError> : null}
        <Dialog open={!!declining} onOpenChange={(open) => !open && setDeclining(null)}>
          <DialogContent data-testid="screen-request-decline-dialog">
            <DialogHeader>
              <DialogTitle>{declining ? `${t("screenRequests.decline")}: ${declining.screen}` : ""}</DialogTitle>
            </DialogHeader>
            <Input value={note} maxLength={500} placeholder={t("screenRequests.declineNote")} aria-label={t("screenRequests.declineNote")} onChange={(event) => setNote(event.target.value)} data-testid="screen-request-decline-note" />
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeclining(null)}>
                {t("screenRequests.cancel")}
              </Button>
              <Button
                disabled={!declining || busy === declining.id}
                onClick={() => declining && void decide(declining.id, () => api.declineScreenRequest(declining.id, note.trim() ? { note: note.trim() } : {}))}
                data-testid="screen-request-decline-send"
              >
                {t("screenRequests.decline")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
