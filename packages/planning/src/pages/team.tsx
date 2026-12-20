import type { TeamRole } from "@oneverse/core";
import { useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { RoleBadges } from "../components/role-badges";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { HostLink, usePlanning } from "../host";
import { loadTeamPage } from "../loaders";

export { loadTeamPage };
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { initials } from "@oneverse/ui/lib/initials";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Input } from "@oneverse/ui/components/input";
import { CalendarDays, Pencil, Settings2 } from "lucide-react";
import { AnnouncementsCard, type AnnouncementsActions } from "../components/announcements-card";
import { AppearanceCard } from "../components/appearance-card";
import { CalendarFeedCard } from "../components/calendar-feed-card";
import { InvitationsCard, NewTeamForm } from "../components/team-manage";
import { InviteLinksCard } from "../components/invite-links-card";
import { AddPeopleCard } from "../components/team-member-invitations";
import { LocationsCard } from "../components/locations";
import { SeriesCard } from "../components/series";
import { ResourcesCard } from "../components/resources";
import { BookingRequestsCard } from "../components/bookings";
import { ScreenRequestsCard } from "../components/screen-requests";
import { GroupCard, JoinRequestsCard, MemberPositions, PositionsCard, TeamOrganizationCard } from "../components/team-cards";
import { TeamCalendar } from "../components/team-calendar";
import { NewGroupForm } from "./organization";
import { FieldError } from "@oneverse/ui/components/field";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";


/**
 * A team, or an organisation's group (issue #241): its calendar, members and
 * their positions; for its admins, roles, positions, where it sits, invite
 * links, and the app's own cards (`adminCards`: Songverse's look).
 */
export function TeamPage({ userId, data, adminCards }: { userId: string; data: NonNullable<Awaited<ReturnType<typeof loadTeamPage>>>; adminCards?: ReactNode }) {
  const { api, links } = usePlanning();
  const { t } = useTranslation();
  const router = useRouter();
  const { team, members, inviteLinks, customInstruments, organizations, positions, organization } = data;
  // Running it (issue #619): its admin, or an admin of its organisation who needn't be in it - here, unless it's run in Plan (issue #633).
  const runIn = team.canManage ? (links.manageTeam?.(team.id) ?? null) : null;
  const isAdmin = team.canManage && !runIn;
  const isMember = team.currentUserRole !== null;
  const runsFromOrganization = organization?.currentUserRole === "ADMIN";

  const isSoleMember = members.length === 1;
  // An organisation's group needn't keep an admin: its organisation's admins run it.
  const isSoleAdmin = team.currentUserRole === "ADMIN" && !team.organization && members.filter((m) => m.role === "ADMIN").length === 1;
  const otherMembers = members.filter((m) => m.userId !== userId);

  const [error, setError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [joining, setJoining] = useState(false);
  const keepOfferHidden = keepManagingHidden.use().includes(team.id);
  const [promotingBeforeLeave, setPromotingBeforeLeave] = useState(false);
  const [promoteTargetUserId, setPromoteTargetUserId] = useState("");

  const [deleting, setDeleting] = useState(false);
  // Renaming it (issue #244): a team, or an organisation's group.
  const [newName, setNewName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);

  async function rename() {
    if (!newName?.trim()) return;
    setRenaming(true);
    setError(null);
    try {
      await api.updateTeam(team.id, { name: newName.trim() });
      setNewName(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRenaming(false);
    }
  }

  async function refresh() {
    await router.invalidate();
  }

  async function changeRole(userId: string, role: TeamRole) {
    setBusyUserId(userId);
    setError(null);
    try {
      await api.updateTeamMemberRole(team.id, userId, role);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUserId(null);
    }
  }

  async function removeMember(userId: string) {
    setBusyUserId(userId);
    setError(null);
    try {
      await api.removeTeamMember(team.id, userId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUserId(null);
    }
  }

  async function deleteTeam() {
    setDeleting(true);
    try {
      await api.deleteTeam(team.id);
      window.location.href = links.teams;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  }

  async function leaveTeam() {
    setLeaving(true);
    setError(null);
    try {
      await api.leaveTeam(team.id);
      window.location.href = links.home;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLeaving(false);
    }
  }

  // An organisation's admin joins a group they run from outside (issue #619), or leaves it and keeps running it.
  async function join(role: TeamRole) {
    setJoining(true);
    setError(null);
    try {
      await api.joinTeam(team.id, role);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setJoining(false);
    }
  }

  async function leaveKeepManaging() {
    setLeaving(true);
    setError(null);
    try {
      await api.leaveTeam(team.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLeaving(false);
    }
  }

  async function promoteAndLeave() {
    if (!promoteTargetUserId) return;
    setLeaving(true);
    setError(null);
    try {
      await api.updateTeamMemberRole(team.id, promoteTargetUserId, "ADMIN");
      await api.leaveTeam(team.id);
      window.location.href = links.home;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLeaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <EntityAvatar name={team.name} color={team.color} avatarUrl={team.avatarUrl} size={48} />
          <div className="min-w-0">
            {newName !== null ? (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void rename();
                }}
              >
                <Input value={newName} minLength={2} maxLength={100} autoFocus aria-label={t("teams.newName")} className="w-64" onChange={(e) => setNewName(e.target.value)} data-testid="team-name-input" />
                <Button type="submit" size="sm" disabled={renaming || newName.trim().length < 2} data-testid="team-name-save">
                  {t("teams.saveName")}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={renaming} onClick={() => setNewName(null)}>
                  {t("teams.cancel")}
                </Button>
              </form>
            ) : (
              <div className="flex items-center gap-1">
                <h1 className="text-2xl font-semibold break-words">{team.name}</h1>
                {isAdmin ? (
                  <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label={t("teams.rename")} title={t("teams.rename")} onClick={() => setNewName(team.name)} data-testid="team-rename">
                    <Pencil />
                  </Button>
                ) : null}
              </div>
            )}
            {team.description ? <p className="text-sm text-muted-foreground">{team.description}</p> : null}
            {/* What their role here lets them do (issue #350): how people learn it. */}
            <p className="text-xs text-muted-foreground" data-testid="team-your-role" data-role={team.currentUserRole ?? "ORGANIZATION"}>
              {!isMember
                ? t("teams.youRunItFromOrganization", { name: team.organization?.name ?? "" })
                : t(team.currentUserRole === "ADMIN" ? (team.usesSongverse === false ? "teams.youAreAdminGroup" : "teams.youAreAdmin") : team.usesSongverse === false ? "teams.youAreMemberGroup" : "teams.youAreMember")}
            </p>
            {team.organization && team.adminCount === 0 ? (
              <p className="text-xs text-muted-foreground" data-testid="team-run-by-organization">
                {t("teams.runByOrganization")}
              </p>
            ) : null}
            {team.organization && organizations && organizations.mode !== "NONE" ? (
              <HostLink href={links.organization(team.organization.id)} className="text-xs text-muted-foreground hover:text-primary" data-testid="team-organization">
                {t("organizations.partOf", { name: team.organization.name })}
              </HostLink>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {links.calendar ? (
            <Button variant="outline" size="sm" render={<HostLink href={links.calendar(`team:${team.id}`)} />} data-testid="team-open-calendar">
              <CalendarDays />
              {t("calendarSection.title")}
            </Button>
          ) : null}
          {runIn ? (
            <Button variant="outline" size="sm" render={<HostLink href={runIn} />} data-testid="team-manage-in-plan">
              <Settings2 />
              {t("teams.manageInPlan")}
            </Button>
          ) : null}
          {isAdmin ? (
            <ConfirmButton
              label={t("teams.deleteTeam")}
              confirmLabel={t("teams.confirmDeleteTeam")}
              busyLabel={t("teams.deletingTeam")}
              cancelLabel={t("teams.cancel")}
              busy={deleting}
              onConfirm={deleteTeam}
            />
          ) : null}
          {!isMember ? (
            <>
              <Button variant="outline" size="sm" disabled={joining} onClick={() => void join("MEMBER")} data-testid="team-join">
                {t("teams.join")}
              </Button>
              <Button variant="outline" size="sm" disabled={joining} onClick={() => void join("ADMIN")} data-testid="team-join-admin">
                {t("teams.joinAsAdmin")}
              </Button>
            </>
          ) : isSoleMember && !team.organization ? null : isSoleAdmin ? (
            promotingBeforeLeave ? (
              <div className="flex items-center gap-2">
                <NativeSelect
                  value={promoteTargetUserId}
                  onChange={(e) => setPromoteTargetUserId(e.target.value)}
                  disabled={leaving}
                  compact
                >
                  <option value="">{t("teams.chooseMember")}</option>
                  {otherMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </NativeSelect>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => void promoteAndLeave()}
                  disabled={!promoteTargetUserId || leaving}
                >
                  {leaving ? t("teams.leaving") : t("teams.promoteAndLeave")}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setPromotingBeforeLeave(false)} disabled={leaving}>
                  {t("teams.cancel")}
                </Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setPromotingBeforeLeave(true)}>
                {t("teams.leaveTeam")}
              </Button>
            )
          ) : (
            <ConfirmButton
              label={t("teams.leaveTeam")}
              confirmLabel={t("teams.confirmLeave")}
              busyLabel={t("teams.leaving")}
              cancelLabel={t("teams.cancel")}
              busy={leaving}
              onConfirm={leaveTeam}
            />
          )}
        </div>
      </div>
      {promotingBeforeLeave ? (
        <p className="text-sm text-muted-foreground">{t("teams.promoteBeforeLeaveDescription")}</p>
      ) : null}

      {error ? <FieldError>{error}</FieldError> : null}

      {/* In it only because they made it (issue #619): an organisation's admin runs it without being in it. */}
      {runsFromOrganization && team.currentUserRole === "ADMIN" && !keepOfferHidden ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3" data-testid="team-keep-managing">
          <p className="text-sm text-muted-foreground">{t("teams.keepManagingOffer")}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={leaving} onClick={() => void leaveKeepManaging()} data-testid="team-leave-keep-managing">
              {t("teams.leaveKeepManaging")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => keepManagingHidden.set([...keepManagingHidden.get(), team.id])}>
              {t("teams.stayInIt")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Its services and rehearsals, each date with its set (issue #235). */}
      <TeamCalendar teamId={team.id} isAdmin={isAdmin} customInstruments={customInstruments} setsByDefault={team.usesSongverse !== false} positions={positions} organization={team.organization && organizations && organizations.mode !== "NONE" ? team.organization : null} />

      <div className="grid grid-cols-1 items-start gap-6 @6xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("teams.members")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y">
            {members.map((member) => {
              const isSelf = member.userId === userId;
              return (
                <li key={member.userId} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar className="size-8 shrink-0">
                      {member.avatarUrl ? <AvatarImage src={sizedAvatarUrl(member.avatarUrl, 32)} alt="" /> : null}
                      <AvatarFallback className="text-xs">{initials(member.displayName)}</AvatarFallback>
                    </Avatar>
                    <div className="flex min-w-0 flex-col gap-1">
                      <div>
                        <p className="text-sm font-medium">
                          {member.displayName}
                          {isSelf ? ` (${t("teams.you")})` : ""}
                        </p>
                      </div>
                      <RoleBadges instruments={member.instruments} techRoles={member.techRoles} customInstruments={customInstruments} />
                      {/* For its admins (issue #109): who hasn't said what they play yet. */}
                      {isAdmin && member.instruments.length + member.techRoles.length === 0 ? (
                        <p className="text-xs text-muted-foreground" data-testid="member-no-roles">
                          {t(isSelf ? "teams.noRolesYetSelf" : "teams.noRolesYet")}
                        </p>
                      ) : null}
                      {/* The group's own positions they cover (issue #241): they and its admins tick them. */}
                      <MemberPositions teamId={team.id} userId={member.userId} positions={positions} covered={member.positionIds ?? []} editable={isAdmin || isSelf} onChanged={refresh} onError={setError} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isAdmin && !isSelf ? (
                      <NativeSelect
                        value={member.role}
                        disabled={busyUserId === member.userId}
                        onChange={(e) => void changeRole(member.userId, e.target.value as TeamRole)}
                        compact
                      >
                        <option value="MEMBER">{t("teams.roleMember")}</option>
                        <option value="ADMIN">{t("teams.roleAdmin")}</option>
                      </NativeSelect>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {member.role === "ADMIN" ? t("teams.roleAdmin") : t("teams.roleMember")}
                      </span>
                    )}
                    {isAdmin && !isSelf ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void removeMember(member.userId)}
                        disabled={busyUserId === member.userId}
                      >
                        {t("teams.remove")}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
      {/* Beside its members (issue #177): its look and its invite links, for its admins; the Teams page's settings button comes here. */}
      <div id="team-settings" className="flex scroll-mt-20 flex-col gap-6">

      {/* Its look (issue #161) and description, in every app (issue #550). */}
      {isAdmin ? (
        <AppearanceCard
          api={api}
          owner="teams"
          id={team.id}
          name={team.name}
          color={team.color}
          avatarUrl={team.avatarUrl}
          onColor={(color) => api.updateTeam(team.id, { color })}
          description={team.description}
          onDescription={(description) => api.updateTeam(team.id, { description })}
          onChanged={refresh}
        />
      ) : null}

      {/* The app's own, for its own admins (Songverse's: its brands, archives, Sonic server) - not its organisation's from outside (issue #619). */}
      {team.currentUserRole === "ADMIN" && !runIn ? adminCards : null}

      {/* Its calendar link (issue #240): all its dates, for a shared calendar or a website. */}
      <CalendarFeedCard owner={{ teamId: team.id }} canManage={isAdmin} />

      {/* Those asking to join it (issue #664). */}
      {isAdmin && organization ? <JoinRequestsCard teamId={team.id} organizationName={organization.name} onChanged={refresh} onError={setError} /> : null}

      {/* Its series: themes its events share (issue #612). */}
      <SeriesCard owner={{ teamId: team.id }} />

      {/* Where its events take place (issue #320). */}
      {isAdmin ? <LocationsCard owner={{ teamId: team.id }} /> : null}
      {isAdmin ? <ResourcesCard owner={{ teamId: team.id }} /> : null}
      {isAdmin ? <BookingRequestsCard owner={{ teamId: team.id }} /> : null}
      {/* Requests for the organisation's screens it approves (issue #623). */}
      {team.organization ? <ScreenRequestsCard only={{ teamId: team.id }} /> : null}

      {isAdmin || positions.length > 0 ? <PositionsCard teamId={team.id} positions={positions} isAdmin={isAdmin} onChanged={refresh} onError={setError} /> : null}

      {/* Where it sits in its organisation, and whether it uses Songverse (issue #241). */}
      {isAdmin && organization ? <GroupCard team={team} organization={organization} onChanged={refresh} onError={setError} /> : null}
      {/* A group under it, made by its admins (issue #245). */}
      {isAdmin && organization ? <NewGroupForm organizationId={organization.id} groups={organization.teams} under={{ id: team.id, name: team.name }} onError={setError} /> : null}
      {/* In no organisation, a sub-team under it (issue #550): its own members. */}
      {isAdmin && !team.organization ? <NewSubTeam under={{ id: team.id, name: team.name }} /> : null}

      {/* The organisation it's part of (issue #241): its admins choose among those they run. */}
      {isAdmin && organizations && organizations.mode !== "NONE" ? <TeamOrganizationCard teamId={team.id} current={team.organization ?? null} organizations={organizations.organizations} onChanged={refresh} onError={setError} /> : null}

      {/* People already on the server, added and in once they accept (issue #766). */}
      {isAdmin ? <AddPeopleCard teamId={team.id} inOrganization={!!team.organization} onChanged={refresh} onError={setError} /> : null}
      {/* Invitations by email (issue #550), and those waiting. */}
      {isAdmin ? <InvitationsCard teamId={team.id} invitations={inviteLinks} onChanged={refresh} onError={setError} /> : null}
      {isAdmin ? (
        <InviteLinksCard
          name={team.name}
          links={inviteLinks.filter((link) => !link.email)}
          description={t("teams.inviteLinksDescription")}
          path={(token) => `/join/${token}`}
          onCreate={(data) => api.createTeamInviteLink(team.id, data)}
          onRevoke={(linkId) => api.revokeTeamInviteLink(team.id, linkId)}
          onChanged={refresh}
          onError={setError}
        />
      ) : null}
      {/* News for its members (issue #536). */}
      {isAdmin ? <TeamAnnouncements teamId={team.id} /> : null}
      </div>
      </div>
    </div>
  );
}

/** Groups whose "Leave, keep managing" offer was put away on this device (issue #619). */
const keepManagingHidden = createDeviceStore<string[]>("oneverse.keepManagingHidden", {
  fallback: [],
  parse: (raw) => (raw ? (JSON.parse(raw) as string[]) : []),
  format: (ids) => (ids.length ? JSON.stringify(ids) : null),
});

/** A team's announcements to its members (issue #536), written in its admin's language. */
function TeamAnnouncements({ teamId }: { teamId: string }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const actions = useMemo<AnnouncementsActions>(
    () => ({
      list: () => api.listTeamAnnouncements(teamId),
      create: (draft) => api.createTeamAnnouncement(teamId, { texts: draft.texts }),
      update: (id, draft) => api.updateTeamAnnouncement(teamId, id, { texts: draft.texts }),
      send: (id) => api.sendTeamAnnouncement(teamId, id),
      remove: (id) => api.deleteTeamAnnouncement(teamId, id),
    }),
    [api, teamId],
  );
  return <AnnouncementsCard actions={actions} languages={[i18n.language.startsWith("fr") ? "fr" : "en"]} title={t("announcements.teamTitle")} description={t("announcements.teamDescription")} />;
}

/** A sub-team of a team in no organisation (issue #550), opened once made. */
function NewSubTeam({ under }: { under: { id: string; name: string } }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button variant="outline" size="sm" className="self-start" onClick={() => setOpen(true)} data-testid="team-new-sub-team">
        {t("teams.newSubTeam")}
      </Button>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("teams.newSubTeam")}</CardTitle>
      </CardHeader>
      <CardContent>
        <NewTeamForm under={under} onCancel={() => setOpen(false)} />
      </CardContent>
    </Card>
  );
}
