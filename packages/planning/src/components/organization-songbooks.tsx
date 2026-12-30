import type { OrganizationSongbookAccess, SongbookReaders } from "@oneverse/core";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { FieldError } from "@oneverse/ui/components/field";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Textarea } from "@oneverse/ui/components/textarea";
import { BookOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePlanning } from "../host";

type Songbook = OrganizationSongbookAccess["songbooks"][number];
type TeamRow = Songbook["teams"][number];
type Request = Songbook["requests"][number];

/**
 * An organisation's songbooks on its page (issue #665): its admins say who
 * reads each - everyone in it, or only the teams given it - and give or
 * decline what teams ask for - and which one the songs made for it go in
 * (its default, issue #1081); its teams' admins ask for one for a team they
 * run, to read it or to read and edit it. Hidden from everyone else, and
 * when it has no songbooks.
 */
export function OrganizationSongbooksCard({ organizationId }: { organizationId: string }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [access, setAccess] = useState<OrganizationSongbookAccess | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.getOrganizationSongbookAccess(organizationId).then(setAccess);
  useEffect(() => {
    void load().catch(() => setAccess(null));
  }, [organizationId]);
  if (!access || access.songbooks.length === 0) return null;
  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await action();
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card id="songbooks" className="scroll-mt-20" data-testid="organization-songbooks">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <BookOpen className="size-4 text-muted-foreground" aria-hidden />
          {t("organizations.songbookAccess.title")}
        </CardTitle>
        <CardDescription>{access.manages ? t("organizations.songbookAccess.manageHint") : t("organizations.songbookAccess.askHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {access.manages ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="default-songbook">{t("organizations.songbookAccess.defaultLabel")}</Label>
            <NativeSelect
              id="default-songbook"
              value={access.defaultSongbookId ?? ""}
              disabled={busy === "default"}
              onChange={(e) => void run("default", () => api.updateOrganization(organizationId, { defaultSongbookId: e.target.value || null }))}
              data-testid="default-songbook"
            >
              <option value="">{t("organizations.songbookAccess.noDefault")}</option>
              {access.songbooks
                .filter((songbook) => songbook.readers === "ORGANIZATION" && !songbook.fromCatalog)
                .map((songbook) => (
                  <option key={songbook.id} value={songbook.id}>
                    {songbook.name}
                  </option>
                ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">{t("organizations.songbookAccess.defaultHint")}</p>
          </div>
        ) : null}
        <ul className="flex flex-col divide-y">
          {access.songbooks.map((songbook) => (
            <li key={songbook.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0" data-testid="organization-songbook" data-name={songbook.name} data-readers={songbook.readers}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 text-sm font-medium break-words">{songbook.name}</p>
                {access.manages ? (
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`readers-${songbook.id}`} className="text-xs text-muted-foreground">
                      {t("organizations.songbookAccess.readersLabel")}
                    </Label>
                    <NativeSelect
                      id={`readers-${songbook.id}`}
                      value={songbook.readers}
                      disabled={busy === songbook.id}
                      onChange={(e) => void run(songbook.id, () => api.setSongbookReaders(songbook.id, e.target.value as SongbookReaders))}
                      data-testid="songbook-readers"
                    >
                      <option value="ORGANIZATION">{t("organizations.songbookAccess.readers.ORGANIZATION")}</option>
                      <option value="TEAMS" disabled={songbook.id === access.defaultSongbookId}>{t("organizations.songbookAccess.readers.TEAMS")}</option>
                    </NativeSelect>
                  </div>
                ) : null}
              </div>
              {access.manages
                ? songbook.requests.map((request) => <RequestRow key={request.id} songbook={songbook} request={request} busy={busy === request.id} run={(action) => run(request.id, action)} />)
                : songbook.teams.map((team) => <TeamAskRow key={team.teamId} songbook={songbook} team={team} busy={busy === `${songbook.id}:${team.teamId}`} run={(action) => run(`${songbook.id}:${team.teamId}`, action)} />)}
            </li>
          ))}
        </ul>
        <FieldError>{error}</FieldError>
      </CardContent>
    </Card>
  );
}

/** What a team its viewer runs has of a songbook, and asking for it. */
function TeamAskRow({ songbook, team, busy, run }: { songbook: Songbook; team: TeamRow; busy: boolean; run: (action: () => Promise<unknown>) => Promise<boolean> }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [message, setMessage] = useState("");
  const pending = team.request?.status === "PENDING";
  const declined = team.request?.status === "DECLINED";
  // Something to ask for: to read it, or, for a team that uses Songverse, to edit it.
  const askable = team.has !== "edit" && (team.has === null || team.usesSongverse);
  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted/40 px-3 py-2" data-testid="songbook-team" data-team={team.teamName} data-has={team.has ?? ""} data-request={team.request?.status ?? ""}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {t(`organizations.songbookAccess.has.${team.has ?? "none"}`, { team: team.teamName })}
          {declined ? ` · ${team.request?.declineReason ? t("organizations.songbookAccess.declinedBecause", { reason: team.request.declineReason }) : t("organizations.songbookAccess.declined")}` : ""}
        </p>
        {pending ? (
          <div className="flex items-center gap-2">
            <Badge variant="outline">{t("organizations.songbookAccess.asked")}</Badge>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => api.cancelSongbookAccessRequest(songbook.id, team.teamId))} data-testid="songbook-ask-cancel">
              {t("organizations.songbookAccess.takeBack")}
            </Button>
          </div>
        ) : askable && !asking ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setCanEdit(team.has === "read");
              setAsking(true);
            }}
            data-testid="songbook-ask"
          >
            {declined ? t("organizations.songbookAccess.askAgain") : t("organizations.songbookAccess.ask")}
          </Button>
        ) : null}
      </div>
      {asking && !pending ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.askSongbookAccess(songbook.id, { teamId: team.teamId, canEdit, ...(message.trim() ? { message: message.trim() } : {}) })).then((done) => {
              if (done) setAsking(false);
            });
          }}
        >
          <p className="text-sm font-medium">{t("organizations.songbookAccess.askTitle", { songbook: songbook.name, team: team.teamName })}</p>
          {team.usesSongverse ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={canEdit} disabled={team.has === "read"} onChange={(e) => setCanEdit(e.target.checked)} data-testid="songbook-ask-edit" />
              {t("organizations.songbookAccess.askToEdit")}
            </label>
          ) : null}
          <Label htmlFor={`songbook-ask-${songbook.id}-${team.teamId}`} className="sr-only">
            {t("organizations.songbookAccess.message")}
          </Label>
          <Textarea id={`songbook-ask-${songbook.id}-${team.teamId}`} rows={2} maxLength={500} placeholder={t("organizations.songbookAccess.message")} value={message} onChange={(e) => setMessage(e.target.value)} data-testid="songbook-ask-message" />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t("teams.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={busy} data-testid="songbook-ask-send">
              {t("organizations.songbookAccess.send")}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** A team asking for a songbook, for the organisation's admins to give it or decline it. */
function RequestRow({ songbook, request, busy, run }: { songbook: Songbook; request: Request; busy: boolean; run: (action: () => Promise<unknown>) => Promise<boolean> }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-col gap-2 rounded-md border px-3 py-2" data-testid="songbook-request" data-team={request.team.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 text-sm">
          <p className="font-medium">{t(request.canEdit ? "organizations.songbookAccess.requestEdit" : "organizations.songbookAccess.request", { team: request.team.name })}</p>
          <p className="text-xs text-muted-foreground">
            {[request.askedBy ? t("organizations.songbookAccess.askedBy", { name: request.askedBy.displayName }) : null, request.message ? `“${request.message}”` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        {declining ? null : (
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={busy} onClick={() => void run(() => api.acceptSongbookAccessRequest(songbook.id, request.id))} data-testid="songbook-request-give">
              {t("organizations.songbookAccess.give")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeclining(true)} data-testid="songbook-request-decline">
              {t("organizations.songbookAccess.decline")}
            </Button>
          </div>
        )}
      </div>
      {declining ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.declineSongbookAccessRequest(songbook.id, request.id, reason.trim() ? { reason: reason.trim() } : {}));
          }}
        >
          <Label htmlFor={`decline-${request.id}`} className="sr-only">
            {t("organizations.songbookAccess.declineReason")}
          </Label>
          <Input id={`decline-${request.id}`} className="min-w-0 flex-1" maxLength={500} placeholder={t("organizations.songbookAccess.declineReason")} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="songbook-decline-reason" />
          <Button type="button" size="sm" variant="ghost" onClick={() => setDeclining(false)}>
            {t("teams.cancel")}
          </Button>
          <Button type="submit" size="sm" variant="destructive" disabled={busy} data-testid="songbook-decline-send">
            {t("organizations.songbookAccess.decline")}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
