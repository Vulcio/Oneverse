import type { MyTeamInvitation, PersonToAdd, TeamMemberInvitationView, TeamRole } from "@oneverse/core";
import { useRouter } from "@tanstack/react-router";
import { Check, UserPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { initials } from "@oneverse/ui/lib/initials";
import { usePlanning } from "../host";

function PersonAvatar({ person }: { person: { displayName: string; avatarUrl: string | null } }) {
  return (
    <Avatar className="size-7 shrink-0">
      {person.avatarUrl ? <AvatarImage src={sizedAvatarUrl(person.avatarUrl, 28)} alt="" /> : null}
      <AvatarFallback className="text-xs">{initials(person.displayName)}</AvatarFallback>
    </Avatar>
  );
}

/**
 * Adding people already on the server to a team (issue #766), for whoever
 * runs it: someone of its organisation or connected with them, found by
 * name, added with a role; they're in once they accept, and wait here till
 * then, to cancel.
 */
export function AddPeopleCard({ teamId, inOrganization, onChanged, onError }: { teamId: string; inOrganization: boolean; onChanged: () => Promise<unknown>; onError: (message: string) => void }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<TeamRole>("MEMBER");
  const [people, setPeople] = useState<PersonToAdd[] | null>(null);
  const [waiting, setWaiting] = useState<TeamMemberInvitationView[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .listTeamMemberInvitations(teamId)
      .then((list) => live && setWaiting(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, teamId, round]);

  // Found as they type, a moment after the last key.
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      api
        .peopleToAdd(teamId, query.trim())
        .then((list) => live && setPeople(list))
        .catch(() => live && setPeople([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, teamId, query, round]);

  async function run(key: string, work: () => Promise<unknown>) {
    setBusy(key);
    try {
      await work();
      setRound((n) => n + 1);
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const roleName = (value: TeamRole) => (value === "ADMIN" ? t("teams.roleAdmin") : t("teams.roleMember"));

  return (
    <Card data-testid="team-add-people">
      <CardHeader>
        <CardTitle className="text-sm">{t("teams.addPeople")}</CardTitle>
        <CardDescription>{inOrganization ? t("teams.addPeopleDescription") : t("teams.addPeopleDescriptionNoOrganization")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-48 flex-1 flex-col gap-1.5">
            <Label htmlFor={`add-people-${teamId}`}>{t("teams.addPeopleSearch")}</Label>
            <Input id={`add-people-${teamId}`} type="search" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} data-testid="add-people-search" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`add-people-role-${teamId}`}>{t("teams.addPersonAs")}</Label>
            <NativeSelect id={`add-people-role-${teamId}`} value={role} onChange={(e) => setRole(e.target.value as TeamRole)} data-testid="add-people-role">
              <option value="MEMBER">{t("teams.roleMember")}</option>
              <option value="ADMIN">{t("teams.roleAdmin")}</option>
            </NativeSelect>
          </div>
        </div>
        {people === null ? null : people.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("teams.addPeopleNone")}</p>
        ) : (
          <ul className="flex max-h-72 flex-col divide-y overflow-y-auto" aria-label={t("teams.addPeople")}>
            {people.map((person) => (
              <li key={person.id} className="flex items-center justify-between gap-3 py-2" data-testid="person-to-add" data-name={person.displayName}>
                <div className="flex min-w-0 items-center gap-2">
                  <PersonAvatar person={person} />
                  <span className="truncate text-sm">{person.displayName}</span>
                </div>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run(person.id, () => api.addTeamMember(teamId, { userId: person.id, role }))} data-testid="person-add">
                  <UserPlus />
                  {t("teams.addPerson")}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {waiting.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="text-xs font-medium text-muted-foreground">{t("teams.waitingToAccept")}</p>
            <ul className="flex flex-col divide-y" aria-label={t("teams.waitingToAccept")}>
              {waiting.map((one) => (
                <li key={one.id} className="flex items-center justify-between gap-3 py-2" data-testid="member-invitation" data-name={one.user.displayName}>
                  <div className="flex min-w-0 items-center gap-2">
                    <PersonAvatar person={one.user} />
                    <div className="min-w-0">
                      <p className="truncate text-sm">{one.user.displayName}</p>
                      <p className="text-xs text-muted-foreground">{roleName(one.role)}</p>
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run(one.id, () => api.cancelTeamMemberInvitation(teamId, one.id))} data-testid="member-invitation-cancel">
                    {t("teams.cancelInvitation")}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * The teams one was added to (issue #766), waiting for one's answer: accept
 * to be in, or decline. Shown only while there are some.
 */
export function MyTeamInvitationsCard() {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const router = useRouter();
  const [invitations, setInvitations] = useState<MyTeamInvitation[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .myTeamInvitations()
      .then((list) => live && setInvitations(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api]);

  async function answer(invitation: MyTeamInvitation, accept: boolean) {
    setBusy(invitation.id);
    setError(null);
    try {
      await (accept ? api.acceptTeamInvitation(invitation.id) : api.declineTeamInvitation(invitation.id));
      setInvitations((list) => list.filter((one) => one.id !== invitation.id));
      // Their teams, now with this one.
      if (accept) await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      // Answered elsewhere, or taken back: read them again.
      setInvitations(await api.myTeamInvitations().catch(() => []));
    } finally {
      setBusy(null);
    }
  }

  if (invitations.length === 0) return null;
  const roleName = (value: TeamRole) => (value === "ADMIN" ? t("teams.roleAdmin") : t("teams.roleMember"));
  return (
    <Card data-testid="my-team-invitations">
      <CardHeader>
        <CardTitle className="text-sm">{t("teams.invitedToTeams")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <ul className="flex flex-col divide-y">
          {invitations.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 py-2 first:pt-0 last:pb-0" data-testid="my-team-invitation" data-team={invitation.team.name}>
              <div className="flex min-w-0 items-center gap-3">
                <EntityAvatar name={invitation.team.name} color={invitation.team.color} avatarUrl={invitation.team.avatarUrl} size={32} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {invitation.team.name}
                    {invitation.team.organization ? <span className="font-normal text-muted-foreground"> · {invitation.team.organization.name}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {invitation.invitedBy ? t("teams.invitedBy", { name: invitation.invitedBy.displayName, role: roleName(invitation.role) }) : t("teams.invitedAs", { role: roleName(invitation.role) })}
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" disabled={busy !== null} onClick={() => void answer(invitation, true)} data-testid="my-team-invitation-accept">
                  <Check />
                  {t("teams.acceptInvitation")}
                </Button>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void answer(invitation, false)} data-testid="my-team-invitation-decline">
                  <X />
                  {t("teams.declineInvitation")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
