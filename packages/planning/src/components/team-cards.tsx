import { TEAM_JOINING, type OrganizationDetail, type OrganizationSummary, type TeamJoining, type TeamJoinRequestView, type TeamPosition, type TeamSummary } from "@oneverse/core";
import { useEffect, useState } from "react";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { useTranslation } from "react-i18next";
import { usePlanning } from "../host";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Input } from "@oneverse/ui/components/input";
import { ExternalLink, X } from "lucide-react";
import { cn } from "@oneverse/ui/lib/utils";
import { groupTree, withSubgroups } from "../organizations";

/** A team's organisation (issue #241), for its admins: one of those they run, or none. */
export function TeamOrganizationCard({
  teamId,
  current,
  organizations,
  onChanged,
  onError,
}: {
  teamId: string;
  current: { id: string; name: string } | null;
  organizations: OrganizationSummary[];
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [choice, setChoice] = useState(current?.id ?? "");
  const [saving, setSaving] = useState(false);
  const choices = organizations.filter((organization) => organization.currentUserRole === "ADMIN" && organization.id !== current?.id);
  if (!current && choices.length === 0) return null;

  async function save() {
    setSaving(true);
    try {
      await api.setTeamOrganization(teamId, choice || null);
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-testid="team-organization-card">
      <CardHeader>
        <CardTitle className="text-sm">{t("organizations.teamCard")}</CardTitle>
        <CardDescription>{t("organizations.teamCardHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="team-organization">{t("organizations.organization")}</Label>
          <NativeSelect id="team-organization" value={choice} onChange={(e) => setChoice(e.target.value)} data-testid="team-organization-select">
            <option value="">{t("organizations.teamNone")}</option>
            {current ? <option value={current.id}>{current.name}</option> : null}
            {choices.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button disabled={saving || choice === (current?.id ?? "")} onClick={() => void save()} data-testid="team-organization-save">
          {saving ? t("organizations.saving") : t("organizations.save")}
        </Button>
      </CardContent>
    </Card>
  );
}

/** A group's own positions (issue #241): its admins add and remove them. */
export function PositionsCard({ teamId, positions, isAdmin, onChanged, onError }: { teamId: string; positions: TeamPosition[]; isAdmin: boolean; onChanged: () => Promise<void>; onError: (message: string) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="team-positions">
      <CardHeader>
        <CardTitle className="text-sm">{t("organizations.positions")}</CardTitle>
        <CardDescription>{t("organizations.positionsHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {positions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("organizations.noPositions")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {positions.map((position) => (
              <li key={position.id} className="flex items-center gap-1 rounded-md border px-2 py-1 text-sm" data-position={position.name}>
                {position.name}
                {isAdmin ? (
                  <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label={t("organizations.removePosition", { name: position.name })} disabled={busy} onClick={() => void run(() => api.deleteTeamPosition(teamId, position.id))}>
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {isAdmin ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await api.createTeamPosition(teamId, name.trim());
                setName("");
              });
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="position-name">{t("organizations.newPosition")}</Label>
              <Input id="position-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="w-48" />
            </div>
            <Button type="submit" variant="outline" disabled={busy || !name.trim()} data-testid="position-add">
              {t("organizations.addPosition")}
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** The group's positions someone covers: toggled by them or its admins, shown to the others. */
export function MemberPositions({
  teamId,
  userId,
  positions,
  covered,
  editable,
  onChanged,
  onError,
}: {
  teamId: string;
  userId: string;
  positions: TeamPosition[];
  covered: string[];
  editable: boolean;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const { api } = usePlanning();
  const [busy, setBusy] = useState(false);
  const shown = editable ? positions : positions.filter((position) => covered.includes(position.id));
  if (shown.length === 0) return null;

  async function toggle(id: string) {
    setBusy(true);
    try {
      await api.setTeamMemberPositions(teamId, userId, covered.includes(id) ? covered.filter((one) => one !== id) : [...covered, id]);
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-1" data-member-positions={userId}>
      {shown.map((position) => {
        const on = covered.includes(position.id);
        return editable ? (
          <button
            key={position.id}
            type="button"
            aria-pressed={on}
            disabled={busy}
            onClick={() => void toggle(position.id)}
            className={cn("rounded-full border px-2 py-0.5 text-xs", on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {position.name}
          </button>
        ) : (
          <span key={position.id} className="rounded-full border border-primary bg-primary px-2 py-0.5 text-xs text-primary-foreground">
            {position.name}
          </span>
        );
      })}
    </div>
  );
}

/** For a group's admins (issue #241): whether it uses Songverse, and the group it's under. */
export function GroupCard({ team, organization, onChanged, onError }: { team: Pick<TeamSummary, "id" | "usesSongverse" | "usesPlan" | "parentId">; organization: OrganizationDetail; onChanged: () => Promise<void>; onError: (message: string) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [usesSongverse, setUsesSongverse] = useState(team.usesSongverse !== false);
  const [usesPlan, setUsesPlan] = useState(team.usesPlan !== false);
  const [parentId, setParentId] = useState(team.parentId ?? "");
  // Its members' offers wait for an admin to confirm them (issue #559).
  const confirming = organization.teams.find((one) => one.id === team.id)?.confirmOffers ?? false;
  const [confirmOffers, setConfirmOffers] = useState(confirming);
  // How the organisation's members join it (issue #664).
  const joiningNow: TeamJoining = organization.teams.find((one) => one.id === team.id)?.joining ?? "INVITE";
  const [joining, setJoining] = useState<TeamJoining>(joiningNow);
  const [saving, setSaving] = useState(false);
  // Not under itself or a group under it.
  const excluded = withSubgroups(organization.teams, team.id);
  const changed = usesSongverse !== (team.usesSongverse !== false) || usesPlan !== (team.usesPlan !== false) || parentId !== (team.parentId ?? "") || confirmOffers !== confirming || joining !== joiningNow;

  async function save() {
    setSaving(true);
    try {
      await api.updateTeamGroup(team.id, { usesSongverse, usesPlan, parentId: parentId || null, confirmOffers, ...(joining !== joiningNow && { joining }) });
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-testid="team-group-card">
      <CardHeader>
        <CardTitle className="text-sm">{t("organizations.groupCard")}</CardTitle>
        <CardDescription>{t("organizations.groupCardHint", { name: organization.name })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="team-parent">{t("organizations.under")}</Label>
          <NativeSelect id="team-parent" value={parentId} onChange={(e) => setParentId(e.target.value)} data-testid="team-parent">
            <option value="">{t("organizations.atTheTop")}</option>
            {groupTree(organization.teams)
              .filter(({ group }) => !excluded.has(group.id))
              .map(({ group, depth }) => (
                <option key={group.id} value={group.id}>
                  {`${"\u00a0\u00a0".repeat(depth)}${group.name}`}
                </option>
              ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="team-joining">{t("organizations.joiningLabel")}</Label>
          <NativeSelect id="team-joining" value={joining} onChange={(e) => setJoining(e.target.value as TeamJoining)} data-testid="team-joining">
            {TEAM_JOINING.map((mode) => (
              <option key={mode} value={mode}>
                {t(`organizations.joiningOptions.${mode}`)}
              </option>
            ))}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">{t("organizations.joiningHint", { name: organization.name })}</p>
        </div>
        <TeamApps songverse={usesSongverse} plan={usesPlan} onSongverse={setUsesSongverse} onPlan={setUsesPlan} testId="team" />
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 size-4" checked={confirmOffers} onChange={(e) => setConfirmOffers(e.target.checked)} data-testid="team-confirm-offers" />
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">{t("organizations.confirmOffers")}</span>
            <span className="text-xs text-muted-foreground">{t("organizations.confirmOffersHint")}</span>
          </span>
        </label>
        <Button className="self-start" disabled={saving || !changed} onClick={() => void save()} data-testid="team-group-save">
          {saving ? t("organizations.saving") : t("organizations.save")}
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * "This team uses" (issue #622): Songverse - its own songs, songbooks and
 * versions - and Plan, where its calendar, dates and page show.
 */
export function TeamApps({ songverse, plan, onSongverse, onPlan, testId }: { songverse: boolean; plan: boolean; onSongverse: (on: boolean) => void; onPlan: (on: boolean) => void; testId: string }) {
  const { t } = useTranslation();
  return (
    <fieldset className="flex flex-col gap-2" data-testid={`${testId}-apps`}>
      <legend className="mb-1 text-sm font-medium">{t("organizations.teamUses")}</legend>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4" checked={songverse} onChange={(e) => onSongverse(e.target.checked)} data-testid={`${testId}-uses-songverse`} />
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">Songverse</span>
          <span className="text-xs text-muted-foreground">{t("organizations.usesSongverseHint")}</span>
        </span>
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4" checked={plan} onChange={(e) => onPlan(e.target.checked)} data-testid={`${testId}-uses-plan`} />
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">Plan</span>
          <span className="text-xs text-muted-foreground">{t("organizations.usesPlanHint")}</span>
        </span>
      </label>
    </fieldset>
  );
}

/**
 * What only Songverse has for a team (brands, archives, Sonic server, songs
 * played often, the Bible): on its page there, a link away from where the
 * team is run (issues #550, #633).
 */
export function SongverseTeamCard({ href }: { href: string }) {
  const { t } = useTranslation();
  return (
    <Card data-testid="team-songverse-settings">
      <CardHeader>
        <CardTitle className="text-sm">{t("teams.songverseSettingsTitle")}</CardTitle>
        <CardDescription>{t("teams.songverseSettingsDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" size="sm" render={<a href={href} />} data-testid="team-songverse-link">
          <ExternalLink />
          {t("teams.openInSongverse")}
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * Those asking to join a team (issue #664), for whoever runs it: accepted,
 * they're members; declined, they're told why if a reason is given. Shown
 * only while someone waits.
 */
export function JoinRequestsCard({ teamId, organizationName, onChanged, onError }: { teamId: string; organizationName: string; onChanged: () => Promise<void>; onError: (message: string) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [requests, setRequests] = useState<TeamJoinRequestView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // The one being declined, and why.
  const [declining, setDeclining] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    let live = true;
    api
      .listTeamJoinRequests(teamId)
      .then((rows) => live && setRequests(rows))
      .catch(() => live && setRequests([]));
    return () => {
      live = false;
    };
  }, [api, teamId]);

  async function answer(requestId: string, action: () => Promise<void>) {
    setBusy(requestId);
    try {
      await action();
      setRequests((rows) => rows?.filter((row) => row.id !== requestId) ?? null);
      setDeclining(null);
      setReason("");
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  if (!requests || requests.length === 0) return null;
  return (
    <Card id="join-requests" className="scroll-mt-20" data-testid="team-join-requests">
      <CardHeader>
        <CardTitle className="text-sm">{t("organizations.joinRequests")}</CardTitle>
        <CardDescription>{t("organizations.joinRequestsHint", { name: organizationName })}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {requests.map((request) => (
            <li key={request.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0" data-join-request={request.user.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <EntityAvatar name={request.user.displayName} color={null} avatarUrl={request.user.avatarUrl} size={32} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{request.user.displayName}</p>
                    {request.message ? <p className="text-xs text-muted-foreground">{request.message}</p> : null}
                  </div>
                </div>
                {declining === request.id ? null : (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy === request.id} onClick={() => void answer(request.id, () => api.acceptTeamJoinRequest(teamId, request.id))} data-testid="join-request-accept">
                      {t("organizations.acceptRequest")}
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy === request.id} onClick={() => setDeclining(request.id)} data-testid="join-request-decline">
                      {t("organizations.declineRequest")}
                    </Button>
                  </div>
                )}
              </div>
              {declining === request.id ? (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex flex-1 flex-col gap-1.5">
                    <Label htmlFor={`decline-${request.id}`}>{t("organizations.declineReason")}</Label>
                    <Input id={`decline-${request.id}`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-testid="join-request-reason" />
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="destructive" disabled={busy === request.id} onClick={() => void answer(request.id, () => api.declineTeamJoinRequest(teamId, request.id, reason.trim() ? { reason: reason.trim() } : {}))} data-testid="join-request-decline-confirm">
                      {t("organizations.declineRequest")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeclining(null)}>
                      {t("teams.cancel")}
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
