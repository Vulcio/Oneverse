import type { OrganizationDetail, OrganizationTeam, TeamRole } from "@oneverse/core";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { CalendarDays } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { AnnouncementsCard, type AnnouncementsActions } from "../components/announcements-card";
import { InviteLinksCard } from "../components/invite-links-card";
import { TeamApps } from "../components/team-cards";
import { GroupAdminField, groupAdminField, groupAdminReady, inviteGroupAdmin, NO_GROUP_ADMIN, type GroupAdminChoice } from "../components/group-admin-field";
import { LocationsCard } from "../components/locations";
import { MediaLimitsCard } from "../components/media-limits-card";
import { SeriesCard } from "../components/series";
import { ResourcesCard } from "../components/resources";
import { BookingRequestsCard } from "../components/bookings";
import { ScreenRequestsCard } from "../components/screen-requests";
import { OrganizationSongbooksCard } from "../components/organization-songbooks";
import { OrganizationSetupCard } from "../components/organization-setup";
import { OrganizationComingUp } from "../components/organization-coming-up";
import { OrganizationEventTypesButton } from "../components/organization-event-types";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { Badge } from "@oneverse/ui/components/badge";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { Input } from "@oneverse/ui/components/input";
import { Label } from "@oneverse/ui/components/label";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Textarea } from "@oneverse/ui/components/textarea";
import { HostLink, usePlanning } from "../host";
import { loadOrganizationPage } from "../loaders";

export { loadOrganizationPage };
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { initials } from "@oneverse/ui/lib/initials";
import { forgetMyOrganizations, groupTree } from "../organizations";
import { FieldError } from "@oneverse/ui/components/field";

/**
 * An organisation (issue #241): its teams and members for everyone in it;
 * for its admins, its details, roles, invite links, and taking a team or
 * someone out, and the app's own cards (`adminCards`: Songverse's brands).
 */

export function OrganizationPage({
  userId,
  data,
  adminCards,
  setupOnPage = { roles: false, storage: false, sonic: false },
}: {
  userId: string;
  data: NonNullable<Awaited<ReturnType<typeof loadOrganizationPage>>>;
  adminCards?: ReactNode;
  /** Which of the setup checklist's steps the app's own cards (`adminCards`) show on this page (issue #364). */
  setupOnPage?: { roles: boolean; storage: boolean; sonic: boolean };
}) {
  const { api, links } = usePlanning();
  const { t } = useTranslation();
  const router = useRouter();
  const { organization, members, inviteLinks, mode } = data;
  const isAdmin = organization.currentUserRole === "ADMIN";
  const amMember = members.some((member) => member.userId === userId);
  // Its only admin stays until they make someone else one.
  const soleAdmin = members.filter((member) => member.role === "ADMIN").every((member) => member.userId === userId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState(organization.name);
  const [description, setDescription] = useState(organization.description ?? "");
  useEffect(() => {
    setName(organization.name);
    setDescription(organization.description ?? "");
  }, [organization]);

  async function run(key: string, action: () => Promise<unknown>, after?: () => void) {
    setBusy(key);
    setError(null);
    try {
      await action();
      if (after) after();
      else await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const leaveOrDelete = (action: () => Promise<unknown>) =>
    run("leave", action, () => {
      forgetMyOrganizations();
      window.location.href = links.organizations;
    });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <EntityAvatar name={organization.name} color={organization.color} avatarUrl={null} size={48} />
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold break-words">{organization.name}</h1>
            {organization.description ? <p className="text-sm text-muted-foreground">{organization.description}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Its events (issue #241): who hosts each, which groups it needs - in the Calendar section where the app has one (issue #551). */}
          <Button variant="outline" size="sm" render={<HostLink href={links.calendar ? links.calendar(`organization:${organization.id}`) : links.organizationEvents(organization.id)} />} data-testid="organization-events">
            <CalendarDays />
            {t("organizations.events")}
          </Button>
          {/* The event types its groups pick from (issue #528). */}
          {isAdmin && !links.manageEvents?.(`organization:${organization.id}`) ? <OrganizationEventTypesButton organizationId={organization.id} teams={organization.teams} /> : null}
          {isAdmin ? (
            <ConfirmButton
              label={t("organizations.delete")}
              confirmLabel={t("organizations.confirmDelete")}
              busyLabel={t("organizations.deleting")}
              cancelLabel={t("teams.cancel")}
              busy={busy === "leave"}
              onConfirm={() => leaveOrDelete(() => api.deleteOrganization(organization.id))}
            />
          ) : null}
          {/* With one organisation for the server, everyone stays in it. */}
          {amMember && mode === "MULTI" && !(isAdmin && soleAdmin) ? (
            <ConfirmButton
              label={t("organizations.leave")}
              confirmLabel={t("organizations.confirmLeave")}
              busyLabel={t("organizations.leaving")}
              cancelLabel={t("teams.cancel")}
              busy={busy === "leave"}
              onConfirm={() => leaveOrDelete(() => api.leaveOrganization(organization.id))}
            />
          ) : null}
        </div>
      </div>

      {error ? <FieldError>{error}</FieldError> : null}

      {/* A new organisation's setup, for its admins, until they put it away (issue #364). */}
      {isAdmin && organization.setup && !organization.setup.dismissed ? (
        <OrganizationSetupCard setup={organization.setup} onPage={setupOnPage} onDismiss={() => void run("setup", () => api.updateOrganization(organization.id, { onboardingDone: true }))} />
      ) : null}

      {/* Its calendar first (issue #549): the next dates, then the whole calendar. */}
      <OrganizationComingUp organizationId={organization.id} isAdmin={isAdmin} />

      <div className="grid grid-cols-1 items-start gap-6 @6xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card id="groups" className="scroll-mt-20" data-testid="organization-teams">
            <CardHeader>
              <CardTitle className="text-sm">{t("organizations.groups")}</CardTitle>
              {isAdmin ? <CardDescription>{t("organizations.addTeamHint")}</CardDescription> : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {organization.teams.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("organizations.noTeams")}</p>
              ) : (
                <ul className="flex flex-col divide-y">
                  {/* Each group under the one it's in (issue #241). */}
                  {groupTree(organization.teams).map(({ group: team, depth }) => (
                    <li key={team.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0" style={{ paddingInlineStart: `${depth * 1.5}rem` }} data-team={team.id} data-depth={depth} data-joining={team.joining ?? "INVITE"}>
                      <div className="flex min-w-0 items-center gap-3">
                        <EntityAvatar name={team.name} color={team.color} avatarUrl={team.avatarUrl} size={32} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {team.mine ? (
                              <HostLink href={links.team(team.id)} className="text-sm font-medium hover:text-primary">
                                {team.name}
                              </HostLink>
                            ) : (
                              <p className="text-sm font-medium">{team.name}</p>
                            )}
                            {team.usesSongverse ? null : <Badge variant="outline">{t("organizations.onlyPlans")}</Badge>}
                            {/* How it's joined (issue #664): said when it isn't by invitation, as before. */}
                            {team.joining && team.joining !== "INVITE" ? (
                              <Badge variant="muted" data-testid="team-joining-badge">
                                {t(`organizations.joiningBadges.${team.joining}`)}
                              </Badge>
                            ) : null}
                            {team.pendingRequests ? (
                              <HostLink href={`${links.team(team.id)}#join-requests`} data-testid="team-pending-requests">
                                <Badge>{t("organizations.pendingRequests", { count: team.pendingRequests })}</Badge>
                              </HostLink>
                            ) : null}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {t("organizations.members", { count: team.memberCount })}
                            {team.mine ? ` · ${t("organizations.yourTeam")}` : ""}
                          </p>
                        </div>
                      </div>
                      {isAdmin ? (
                        <Button variant="ghost" size="sm" disabled={busy === team.id} onClick={() => void run(team.id, () => api.removeOrganizationTeam(organization.id, team.id))}>
                          {t("organizations.takeOut")}
                        </Button>
                      ) : !team.mine ? (
                        <JoinTeamActions team={team} busy={busy === team.id} run={(action) => run(team.id, action)} />
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {isAdmin ? <NewGroupForm organizationId={organization.id} groups={organization.teams} onError={setError} /> : null}
            </CardContent>
          </Card>

          <Card data-testid="organization-members">
            <CardHeader>
              <CardTitle className="text-sm">{t("organizations.people")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col divide-y">
                {members.map((member) => {
                  const isSelf = member.userId === userId;
                  return (
                    <li key={member.userId} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0" data-member={member.userId}>
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar className="size-8 shrink-0">
                          {member.avatarUrl ? <AvatarImage src={sizedAvatarUrl(member.avatarUrl, 32)} alt="" /> : null}
                          <AvatarFallback className="text-xs">{initials(member.displayName)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            {member.displayName}
                            {isSelf ? ` (${t("teams.you")})` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isAdmin && !isSelf ? (
                          <>
                            <NativeSelect
                              value={member.role}
                              disabled={busy === member.userId}
                              onChange={(e) => void run(member.userId, () => api.updateOrganizationMemberRole(organization.id, member.userId, e.target.value as TeamRole))}
                              compact
                              aria-label={t("teams.roleForInvite")}
                            >
                              <option value="MEMBER">{t("teams.roleMember")}</option>
                              <option value="ADMIN">{t("teams.roleAdmin")}</option>
                            </NativeSelect>
                            <Button variant="ghost" size="sm" disabled={busy === member.userId} onClick={() => void run(member.userId, () => api.removeOrganizationMember(organization.id, member.userId))}>
                              {t("teams.remove")}
                            </Button>
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">{member.role === "ADMIN" ? t("teams.roleAdmin") : t("teams.roleMember")}</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          {/* Its songbooks: who reads each, and teams asking for one (issue #665). */}
          <OrganizationSongbooksCard organizationId={organization.id} />

          {/* Its series: themes its events share (issue #612). */}
          <SeriesCard owner={{ organizationId: organization.id }} />
        </div>

        {isAdmin ? (
          <div className="flex flex-col gap-6">
            {/* The app's own, for its admins (Songverse's: its brands, issue #279). */}
            {adminCards}
            {/* Where its events take place (issue #320). */}
            <LocationsCard owner={{ organizationId: organization.id }} />
            <ResourcesCard owner={{ organizationId: organization.id }} />
            <BookingRequestsCard owner={{ organizationId: organization.id }} />
            <ScreenRequestsCard only={{ organizationId: organization.id }} />
            <SongRequestsCard organizationId={organization.id} perSet={organization.songRequestsPerSet ?? null} />
            <OrganizationMediaLimits organization={organization} />
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{t("organizations.details")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="organization-name">{t("organizations.name")}</Label>
                  <Input id="organization-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="organization-description">{t("organizations.descriptionLabel")}</Label>
                  <Textarea id="organization-description" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
                </div>
                <Button
                  className="self-start"
                  disabled={busy === "details" || name.trim().length < 2}
                  onClick={() =>
                    void run("details", async () => {
                      await api.updateOrganization(organization.id, { name, description });
                      forgetMyOrganizations();
                    })
                  }
                  data-testid="organization-save"
                >
                  {busy === "details" ? t("organizations.saving") : t("organizations.save")}
                </Button>
                {organization.setup?.dismissed ? (
                  <Button variant="link" size="sm" className="self-start px-0" onClick={() => void run("setup", () => api.updateOrganization(organization.id, { onboardingDone: false }))} data-testid="organization-setup-show">
                    {t("organizations.setup.bringBack")}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
            <InviteLinksCard
              name={organization.name}
              links={inviteLinks}
              description={t("organizations.inviteLinksDescription")}
              path={(token) => `/join-organization/${token}`}
              onCreate={(data) => api.createOrganizationInviteLink(organization.id, data)}
              onRevoke={(linkId) => api.revokeOrganizationInviteLink(organization.id, linkId)}
              onChanged={() => router.invalidate()}
              onError={setError}
            />
            {/* News for its members (issue #536). */}
            <OrganizationAnnouncements organizationId={organization.id} groups={organization.teams} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** An organisation's announcements (issue #536), written in its admin's language: to all its members, or to some of its groups'. */
/** What the images and videos its teams add are kept as (issue #910), beside the server's: one's own files follow that one. */
function OrganizationMediaLimits({ organization }: { organization: OrganizationDetail }) {
  const { api } = usePlanning();
  const router = useRouter();
  const [usual, setUsual] = useState<{ side: number; picture: number; video: number } | null>(null);
  useEffect(() => {
    let live = true;
    // Without it, the fields don't say what "the server's" is.
    api.getMediaLimits().then(({ maxSide, maxPictureMb, maxVideoMb }) => live && setUsual({ side: maxSide, picture: maxPictureMb, video: maxVideoMb }), () => undefined);
    return () => {
      live = false;
    };
  }, [api]);
  const { mediaMaxSide = null, mediaMaxPictureMb = null, mediaMaxVideoMb = null } = organization;
  return (
    <MediaLimitsCard
      said={{ mediaMaxSide, mediaMaxPictureMb, mediaMaxVideoMb }}
      usual={usual}
      onSave={async (limits) => {
        await api.updateOrganization(organization.id, limits);
        await router.invalidate();
      }}
    />
  );
}

/**
 * Song requests per set (issue #621): how many songs one of its teams' sets
 * may ask for from its running order - every request on the set counted,
 * answered or not. Empty: no limit; 0: none.
 */
function SongRequestsCard({ organizationId, perSet }: { organizationId: string; perSet: number | null }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const router = useRouter();
  const [value, setValue] = useState(perSet === null ? "" : String(perSet));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const parsed = value.trim() === "" ? null : Number(value);
  const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 0 && parsed <= 100);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.updateOrganization(organizationId, { songRequestsPerSet: parsed });
      setSaved(true);
      await router.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  return (
    <Card data-testid="organization-song-requests">
      <CardHeader>
        <CardTitle className="text-sm">{t("songRequests.settingTitle")}</CardTitle>
        <CardDescription>{t("songRequests.settingHint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="organization-song-requests">{t("songRequests.perSet")}</Label>
          <Input
            id="organization-song-requests"
            type="number"
            min={0}
            max={100}
            className="w-32"
            value={value}
            placeholder={t("songRequests.noLimit")}
            onChange={(event) => {
              setValue(event.target.value);
              setSaved(false);
            }}
            data-testid="organization-song-requests-input"
          />
          <p className="text-xs text-muted-foreground">{parsed === null ? t("songRequests.noLimitHint") : parsed === 0 ? t("songRequests.offHint") : t("songRequests.limitHint", { count: parsed })}</p>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        <Button className="self-start" disabled={busy || !valid} onClick={() => void save()} data-testid="organization-song-requests-save">
          {saved ? t("songRequests.saved") : busy ? t("organizations.saving") : t("organizations.save")}
        </Button>
      </CardContent>
    </Card>
  );
}

function OrganizationAnnouncements({ organizationId, groups }: { organizationId: string; groups: OrganizationTeam[] }) {
  const { api } = usePlanning();
  const { t, i18n } = useTranslation();
  const actions = useMemo<AnnouncementsActions>(
    () => ({
      list: () => api.listOrganizationAnnouncements(organizationId),
      create: (draft) => api.createOrganizationAnnouncement(organizationId, { texts: draft.texts, teamIds: draft.teamIds, withSubgroups: draft.withSubgroups }),
      update: (id, draft) => api.updateOrganizationAnnouncement(organizationId, id, { texts: draft.texts, teamIds: draft.teamIds, withSubgroups: draft.withSubgroups }),
      send: (id) => api.sendOrganizationAnnouncement(organizationId, id),
      remove: (id) => api.deleteOrganizationAnnouncement(organizationId, id),
    }),
    [api, organizationId],
  );
  return (
    <AnnouncementsCard
      actions={actions}
      languages={[i18n.language.startsWith("fr") ? "fr" : "en"]}
      audiences={groups.length > 0 ? ["ORGANIZATION", "TEAMS"] : ["ORGANIZATION"]}
      audienceLabel={(audience) => t(`announcements.organizationAudiences.${audience === "TEAMS" ? "TEAMS" : "ORGANIZATION"}`)}
      teams={groups.map((group) => ({ id: group.id, name: group.name, parentId: group.parentId }))}
      title={t("announcements.organizationTitle")}
      description={t("announcements.organizationDescription")}
    />
  );
}

/**
 * A group of the organisation, that only plans or uses Songverse: for its
 * admins, under another or at the top; for a group's admins, under theirs
 * (`under`, issue #245).
 */
export function NewGroupForm({ organizationId, groups, under, onError }: { organizationId: string; groups: OrganizationTeam[]; under?: { id: string; name: string }; onError: (message: string) => void }) {
  const { api, links } = usePlanning();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [usesSongverse, setUsesSongverse] = useState(false);
  const [usesPlan, setUsesPlan] = useState(true);
  const [parentId, setParentId] = useState(under?.id ?? "");
  const [creating, setCreating] = useState(false);
  // Its first admin (issue #619): someone in the organisation, an invitation by email, or none - the organisation's admins run it.
  const [admin, setAdmin] = useState<GroupAdminChoice>(NO_GROUP_ADMIN);

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="self-start" onClick={() => setOpen(true)} data-testid="organization-new-group">
        {under ? t("organizations.newSubGroup") : t("organizations.newGroup")}
      </Button>
    );
  }

  async function create() {
    setCreating(true);
    try {
      const group = await api.createOrganizationGroup(organizationId, { name, usesSongverse, usesPlan, ...(parentId ? { parentId } : {}), ...groupAdminField(admin) });
      await inviteGroupAdmin(api, group.id, admin);
      await navigate({ to: links.team(group.id) });
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3" data-testid="organization-group-form">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="group-name">{t("organizations.name")}</Label>
        <Input id="group-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
      </div>
      {under ? (
        <p className="text-sm text-muted-foreground">{t("organizations.subGroupOf", { name: under.name })}</p>
      ) : (
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="group-parent">{t("organizations.under")}</Label>
        <NativeSelect id="group-parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">{t("organizations.atTheTop")}</option>
          {groupTree(groups).map(({ group, depth }) => (
            <option key={group.id} value={group.id}>
              {`${"\u00a0\u00a0".repeat(depth)}${group.name}`}
            </option>
          ))}
        </NativeSelect>
      </div>
      )}
      <GroupAdminField organizationId={organizationId} value={admin} onChange={setAdmin} />
      <TeamApps songverse={usesSongverse} plan={usesPlan} onSongverse={setUsesSongverse} onPlan={setUsesPlan} testId="group" />
      <div className="flex gap-2">
        <Button size="sm" disabled={creating || name.trim().length < 2 || !groupAdminReady(admin)} onClick={() => void create()} data-testid="group-create">
          {creating ? t("organizations.creating") : t("organizations.createGroup")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("teams.cancel")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Getting into a team of the organisation one isn't in (issue #664): an open
 * one is joined at once; one that takes requests is asked, with a word for
 * its admins, and the ask taken back while it waits, or made again after a
 * decline (whose reason shows). One by invitation shows nothing to do.
 */
function JoinTeamActions({ team, busy, run }: { team: OrganizationTeam; busy: boolean; run: (action: () => Promise<unknown>) => Promise<void> }) {
  const { api } = usePlanning();
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState("");

  if (team.joining === "OPEN") {
    return (
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => api.joinTeam(team.id, "MEMBER"))} data-testid="team-join-open">
        {t("organizations.joinOpenTeam")}
      </Button>
    );
  }
  if (team.joining !== "REQUEST") return null;
  if (team.myRequest?.status === "PENDING") {
    return (
      <div className="flex items-center gap-2">
        <Badge variant="outline" data-testid="team-asked">
          {t("organizations.asked")}
        </Badge>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => api.cancelTeamJoinRequest(team.id))} data-testid="team-ask-cancel">
          {t("organizations.cancelAsk")}
        </Button>
      </div>
    );
  }
  const declined = team.myRequest?.status === "DECLINED";
  return (
    <div className="flex w-full flex-col items-end gap-2 sm:w-auto">
      {declined ? (
        <p className="text-xs text-muted-foreground" data-testid="team-ask-declined">
          {team.myRequest?.declineReason ? t("organizations.askDeclinedBecause", { reason: team.myRequest.declineReason }) : t("organizations.askDeclined")}
        </p>
      ) : null}
      {asking ? (
        <form
          className="flex w-full flex-col gap-2 sm:w-80"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.askToJoinTeam(team.id, message.trim() ? { message: message.trim() } : {})).then(() => setAsking(false));
          }}
        >
          <p className="text-sm font-medium">{t("organizations.askToJoinTitle", { name: team.name })}</p>
          <p className="text-xs text-muted-foreground">{t("organizations.askToJoinHint")}</p>
          <Label htmlFor={`ask-${team.id}`} className="sr-only">
            {t("organizations.askMessage")}
          </Label>
          <Textarea id={`ask-${team.id}`} rows={2} maxLength={500} placeholder={t("organizations.askMessage")} value={message} onChange={(e) => setMessage(e.target.value)} data-testid="team-ask-message" />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t("teams.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={busy} data-testid="team-ask-send">
              {t("organizations.sendAsk")}
            </Button>
          </div>
        </form>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setAsking(true)} data-testid="team-ask">
          {declined ? t("organizations.askAgain") : t("organizations.askToJoin")}
        </Button>
      )}
    </div>
  );
}
