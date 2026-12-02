import type { OrganizationSummary, OrganizationTeam, PeopleOverview, SongbookShare, TeamSummary } from "@oneverse/core";
import { Link } from "@tanstack/react-router";
import { Building2, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@oneverse/ui/components/dialog";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { apiClient } from "#/lib/api-client";
import { FieldError } from "@oneverse/ui/components/field";

/**
 * Sharing a songbook (issue #211) with one of your people or one of your
 * teams: who and which teams it's shared with, each able to view it - its
 * entries and the songs in it - or edit its entries and details too;
 * changing that, stopping it, adding someone or a team. A personal one can
 * be given to a team one runs, with one's songs in it moved to the team or
 * shared with it. With an organisation (issue #620): shared to view, or
 * given to it by one of its admins; an organisation's own names the teams
 * that edit it.
 */
export function SongbookShareDialog({
  songbookId,
  songbookName,
  personal,
  ownerTeamId = null,
  organization = null,
  editorTeams = [],
  open,
  onOpenChange,
  onGiven,
}: {
  songbookId: string;
  songbookName: string;
  /** A personal songbook, which can be given to a team. */
  personal: boolean;
  /** A team's songbook, which can be given to its organisation (issue #620). */
  ownerTeamId?: string | null;
  /** An organisation's songbook (issue #620): its admins name the teams that edit it. */
  organization?: { id: string; name: string } | null;
  editorTeams?: { id: string; name: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** It's a team's now. */
  onGiven: () => void;
}) {
  const { t } = useTranslation();
  const [shares, setShares] = useState<SongbookShare[] | null>(null);
  const [people, setPeople] = useState<PeopleOverview["people"]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [who, setWho] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [giveTo, setGiveTo] = useState("");
  const [giveSongs, setGiveSongs] = useState<"move" | "share">("move");
  const [confirmingGive, setConfirmingGive] = useState(false);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  // An organisation's songbook: its Songverse teams, and which edit it (issue #620).
  const [organizationTeams, setOrganizationTeams] = useState<OrganizationTeam[]>([]);
  const editorKey = editorTeams.map((team) => team.id).join(",");
  const [editors, setEditors] = useState<string[]>(editorKey ? editorKey.split(",") : []);
  const [giveOrganizationSongs, setGiveOrganizationSongs] = useState<"move" | "keep">("move");
  const [confirmingOrganization, setConfirmingOrganization] = useState<OrganizationSummary | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmingGive(false);
    setConfirmingOrganization(null);
    setEditors(editorKey ? editorKey.split(",") : []);
    Promise.all([
      apiClient.getSongbookShares(songbookId),
      apiClient.getPeople(),
      apiClient.listTeams(),
      apiClient.listMyOrganizations().catch(() => null),
      organization ? apiClient.getOrganization(organization.id).catch(() => null) : Promise.resolve(null),
    ])
      .then(([current, overview, mine, myOrganizations, owner]) => {
        setShares(current);
        setPeople(overview.people);
        setTeams(mine);
        setOrganizations(myOrganizations?.organizations ?? []);
        setOrganizationTeams((owner?.teams ?? []).filter((team) => team.usesSongverse));
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [open, songbookId, organization?.id, editorKey]);

  async function run(action: () => Promise<SongbookShare[] | void>) {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      setShares(next ?? (await apiClient.getSongbookShares(songbookId)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  // "user:<id>", "team:<id>" or "org:<id>", for one select.
  const targetOf = (value: string) => (value.startsWith("team:") ? { teamId: value.slice(5) } : value.startsWith("org:") ? { organizationId: value.slice(4) } : { userId: value.slice(5) });
  const keyOf = (share: SongbookShare) => (share.organization ? `org:${share.organization.id}` : share.team ? `team:${share.team.id}` : `user:${share.user!.id}`);
  const taken = new Set((shares ?? []).map(keyOf));
  const availablePeople = people.filter((person) => !taken.has(`user:${person.id}`));
  const availableTeams = teams.filter((team) => !taken.has(`team:${team.id}`));
  // Shared with a whole organisation to view only (issue #620); not with the one it belongs to.
  const availableOrganizations = organizations.filter((one) => one.id !== organization?.id && !taken.has(`org:${one.id}`));
  const toOrganization = who.startsWith("org:");
  // Given to an organisation by one of its admins: a personal songbook, or a team's to the team's organisation.
  const ownerTeam = ownerTeamId ? teams.find((team) => team.id === ownerTeamId) : null;
  const givableTo = organization
    ? []
    : organizations.filter((one) => one.currentUserRole === "ADMIN" && (personal || (ownerTeam?.currentUserRole === "ADMIN" && ownerTeam.organization?.id === one.id)));

  async function giveToOrganization(organizationId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.giveSongbookToOrganization(songbookId, organizationId, giveOrganizationSongs);
      onOpenChange(false);
      onGiven();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveEditors(next: string[]) {
    setEditors(next);
    setBusy(true);
    setError(null);
    try {
      await apiClient.setSongbookEditorTeams(songbookId, next);
      onGiven();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  const rights = (value: boolean) => (value ? "edit" : "view");
  // Only a team they run takes it in (its admins); others share it with the team instead.
  const adminTeams = teams.filter((team) => team.currentUserRole === "ADMIN" && team.usesSongverse !== false);
  const giveTeam = adminTeams.find((team) => team.id === giveTo);

  async function give(teamId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiClient.giveSongbookToTeam(songbookId, teamId, giveSongs);
      onOpenChange(false);
      onGiven();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("songbookSharing.title")}</DialogTitle>
          <DialogDescription>{t("songbookSharing.description")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {shares && shares.length > 0 ? (
            <ul className="flex flex-col divide-y rounded-md border" data-testid="songbook-shares">
              {shares.map((share) => {
                const name = share.organization?.name ?? share.team?.name ?? share.user!.displayName;
                const target = share.organization ? { organizationId: share.organization.id } : share.team ? { teamId: share.team.id } : { userId: share.user!.id };
                return (
                  <li key={keyOf(share)} className="flex items-center gap-2 px-3 py-2 text-sm" data-share={keyOf(share)}>
                    {share.organization ? <Building2 className="size-4 shrink-0 text-muted-foreground" aria-label={t("songbookSharing.organization")} /> : null}
                    {share.team ? <Users className="size-4 shrink-0 text-muted-foreground" aria-label={t("songbookSharing.team")} /> : null}
                    <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                    {share.organization ? (
                      <span className="text-xs text-muted-foreground">{t("sharing.canView")}</span>
                    ) : (
                    <NativeSelect
                      compact
                      value={rights(share.canEdit)}
                      disabled={busy}
                      aria-label={t("sharing.rightsFor", { name })}
                      onChange={(event) => void run(() => apiClient.shareSongbook(songbookId, target, event.target.value === "edit"))}
                    >
                      <option value="view">{t("sharing.canView")}</option>
                      <option value="edit">{t("sharing.canEdit")}</option>
                    </NativeSelect>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      aria-label={t("sharing.stop", { name })}
                      onClick={() => void run(() => apiClient.unshareSongbook(songbookId, target))}
                    >
                      <X />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : shares ? (
            <p className="text-sm text-muted-foreground">{t("songbookSharing.none")}</p>
          ) : null}

          {availablePeople.length > 0 || availableTeams.length > 0 || availableOrganizations.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect value={who} onChange={(event) => setWho(event.target.value)} aria-label={t("songbookSharing.with")} className="min-w-0 flex-1" data-testid="songbook-share-with">
                <option value="">{t("songbookSharing.choose")}</option>
                {availableOrganizations.length > 0 ? (
                  <optgroup label={t("songbookSharing.organizations")}>
                    {availableOrganizations.map((one) => (
                      <option key={one.id} value={`org:${one.id}`}>
                        {one.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {availableTeams.length > 0 ? (
                  <optgroup label={t("songbookSharing.teams")}>
                    {availableTeams.map((team) => (
                      <option key={team.id} value={`team:${team.id}`}>
                        {team.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {availablePeople.length > 0 ? (
                  <optgroup label={t("songbookSharing.people")}>
                    {availablePeople.map((person) => (
                      <option key={person.id} value={`user:${person.id}`}>
                        {person.displayName}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </NativeSelect>
              <NativeSelect value={rights(canEdit && !toOrganization)} disabled={toOrganization} onChange={(event) => setCanEdit(event.target.value === "edit")} aria-label={t("sharing.rights")} data-testid="songbook-share-rights">
                <option value="view">{t("sharing.canView")}</option>
                <option value="edit">{t("sharing.canEdit")}</option>
              </NativeSelect>
              <Button
                type="button"
                disabled={busy || !who}
                data-testid="songbook-share-add"
                onClick={() =>
                  void run(async () => {
                    const next = await apiClient.shareSongbook(songbookId, targetOf(who), canEdit && !toOrganization);
                    setWho("");
                    return next;
                  })
                }
              >
                {t("sharing.share")}
              </Button>
            </div>
          ) : shares && people.length === 0 && teams.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("songbookSharing.noOne")}{" "}
              <Link to="/people" className="font-medium text-primary hover:underline">
                {t("people.title")}
              </Link>
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("songbookSharing.rightsHint")}</p>
          {toOrganization || availableOrganizations.length > 0 ? <p className="text-xs text-muted-foreground">{t("songbookSharing.organizationHint")}</p> : null}

          {/* An organisation's songbook (issue #620): the teams whose admins edit it, named by the organisation's admins. */}
          {organization ? (
            <div className="flex flex-col gap-2 border-t pt-4" data-testid="songbook-editor-teams">
              <p className="text-sm font-medium">{t("songbookSharing.editorTeams.title")}</p>
              <p className="text-xs text-muted-foreground">{t("songbookSharing.editorTeams.hint", { organization: organization.name })}</p>
              {organizationTeams.length > 0 ? (
                <ul className="flex flex-col gap-1">
                  {organizationTeams.map((team) => (
                    <li key={team.id}>
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={editors.includes(team.id)}
                          disabled={busy}
                          onChange={(event) => void saveEditors(event.target.checked ? [...editors, team.id] : editors.filter((id) => id !== team.id))}
                          data-testid={`songbook-editor-team-${team.id}`}
                        />
                        {team.name}
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("songbookSharing.editorTeams.none")}</p>
              )}
            </div>
          ) : null}

          {/* Giving it to an organisation (issue #620), by one of its admins: confirmed, since it can't be undone by its owner. */}
          {givableTo.length > 0 ? (
            <div className="flex flex-col gap-2 border-t pt-4" data-testid="songbook-give-organization">
              <p className="text-sm font-medium">{t("songbookSharing.giveOrganization.title")}</p>
              <p className="text-xs text-muted-foreground">{t("songbookSharing.giveOrganization.hint")}</p>
              {confirmingOrganization ? (
                <div className="flex flex-col gap-2 rounded-md border border-destructive/40 p-3">
                  <p className="text-sm font-medium">{t("songbookSharing.give.confirm", { songbook: songbookName, team: confirmingOrganization.name })}</p>
                  <p className="text-xs text-muted-foreground">
                    {t(giveOrganizationSongs === "move" ? "songbookSharing.giveOrganization.confirmMove" : "songbookSharing.giveOrganization.confirmKeep", { organization: confirmingOrganization.name })}
                  </p>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void giveToOrganization(confirmingOrganization.id)} data-testid="songbook-give-organization-confirm">
                      {t("songbookSharing.give.button")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirmingOrganization(null)}>
                      {t("sharing.move.cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {givableTo.map((one) => (
                    <Button key={one.id} type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirmingOrganization(one)} data-testid="songbook-give-organization-start">
                      <Building2 />
                      {one.name}
                    </Button>
                  ))}
                  <NativeSelect value={giveOrganizationSongs} onChange={(event) => setGiveOrganizationSongs(event.target.value === "keep" ? "keep" : "move")} aria-label={t("songbookSharing.give.songs")} data-testid="songbook-give-organization-songs">
                    <option value="move">{t("songbookSharing.giveOrganization.songsMove")}</option>
                    <option value="keep">{t("songbookSharing.giveOrganization.songsKeep")}</option>
                  </NativeSelect>
                </div>
              )}
            </div>
          ) : null}

          {/* Giving it to a team (issue #211): a step of its own, confirmed, since its owner can't undo it. */}
          {personal && adminTeams.length > 0 ? (
            <div className="flex flex-col gap-2 border-t pt-4" data-testid="songbook-give">
              <p className="text-sm font-medium">{t("songbookSharing.give.title")}</p>
              <p className="text-xs text-muted-foreground">{t("songbookSharing.give.hint")}</p>
              {confirmingGive && giveTeam ? (
                <div className="flex flex-col gap-2 rounded-md border border-destructive/40 p-3">
                  <p className="text-sm font-medium">{t("songbookSharing.give.confirm", { songbook: songbookName, team: giveTeam.name })}</p>
                  <p className="text-xs text-muted-foreground">{t(giveSongs === "move" ? "songbookSharing.give.confirmMove" : "songbookSharing.give.confirmShare", { team: giveTeam.name })}</p>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void give(giveTeam.id)} data-testid="songbook-give-confirm">
                      {t("songbookSharing.give.button")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirmingGive(false)}>
                      {t("sharing.move.cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <NativeSelect value={giveTo} onChange={(event) => setGiveTo(event.target.value)} aria-label={t("songbookSharing.give.team")} className="min-w-0 flex-1" data-testid="songbook-give-team">
                      <option value="">{t("sharing.move.choose")}</option>
                      {adminTeams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </NativeSelect>
                    <NativeSelect value={giveSongs} onChange={(event) => setGiveSongs(event.target.value === "share" ? "share" : "move")} aria-label={t("songbookSharing.give.songs")} data-testid="songbook-give-songs">
                      <option value="move">{t("songbookSharing.give.songsMove")}</option>
                      <option value="share">{t("songbookSharing.give.songsShare")}</option>
                    </NativeSelect>
                  </div>
                  <Button type="button" variant="outline" className="self-start" disabled={busy || !giveTo} onClick={() => setConfirmingGive(true)} data-testid="songbook-give-start">
                    {t("songbookSharing.give.button")}
                  </Button>
                </>
              )}
            </div>
          ) : null}
          {error ? (
            <FieldError>
              {error}
            </FieldError>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
