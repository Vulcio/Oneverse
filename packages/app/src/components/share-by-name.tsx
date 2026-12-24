import type { ApiClient, OrganizationSummary, Person, ShareByName, ShareTarget, TeamSummary } from "@oneverse/core";
import { Building2, Users, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback, AvatarImage } from "@oneverse/ui/components/avatar";
import { Button } from "@oneverse/ui/components/button";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { sizedAvatarUrl } from "@oneverse/ui/lib/avatar-url";
import { initials } from "@oneverse/ui/lib/initials";

/** Whom one may share with: people, teams and organisations, read once the list is on the page. */
interface Reachable {
  people: Person[];
  teams: TeamSummary[];
  organizations: OrganizationSummary[];
}

/** "user:<id>", "team:<id>" or "organization:<id>", for one select. */
function keyOf(share: ShareByName): string {
  return share.organization ? `organization:${share.organization.id}` : share.team ? `team:${share.team.id}` : `user:${share.user!.id}`;
}

function targetOf(key: string): ShareTarget {
  const id = key.slice(key.indexOf(":") + 1);
  return key.startsWith("team:") ? { teamId: id } : key.startsWith("organization:") ? { organizationId: id } : { userId: id };
}

/**
 * Sharing something by name (issue #921), without a link: who it's shared
 * with, each able to view or to edit it, changed or stopped from there, and
 * one of one's people or teammates, a team or an organisation to add. An
 * organisation views only.
 */
export function ShareByNameList({
  client,
  shares,
  busy,
  ownerTeamId = null,
  onShare,
  onStop,
}: {
  client: Pick<ApiClient, "getPeopleToShareWith" | "listTeams" | "listMyOrganizations">;
  shares: ShareByName[];
  busy: boolean;
  /** The team it belongs to, which it needn't be shared with. */
  ownerTeamId?: string | null;
  /** Whether it went through: the choice is kept to try again otherwise. */
  onShare: (to: ShareTarget, canEdit: boolean) => Promise<boolean>;
  onStop: (to: ShareTarget) => void;
}) {
  const { t } = useTranslation();
  const withId = useId();
  const [reachable, setReachable] = useState<Reachable | null>(null);
  const [failed, setFailed] = useState(false);
  const [who, setWho] = useState("");
  const [canEdit, setCanEdit] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([client.getPeopleToShareWith(), client.listTeams(), client.listMyOrganizations()])
      .then(([people, teams, mine]) => !cancelled && setReachable({ people, teams, organizations: mine.organizations }))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [client]);

  const taken = new Set(shares.map(keyOf));
  const groups = reachable
    ? [
        { label: t("sharing.people"), options: reachable.people.map((person) => ({ key: `user:${person.id}`, name: person.displayName })) },
        { label: t("sharing.teams"), options: reachable.teams.filter((team) => team.id !== ownerTeamId).map((team) => ({ key: `team:${team.id}`, name: team.name })) },
        { label: t("sharing.organizations"), options: reachable.organizations.map((one) => ({ key: `organization:${one.id}`, name: one.name })) },
      ]
        .map((group) => ({ ...group, options: group.options.filter((option) => !taken.has(option.key)) }))
        .filter((group) => group.options.length > 0)
    : [];
  const toOrganization = who.startsWith("organization:");

  return (
    <div className="flex flex-col gap-3" data-testid="share-by-name">
      {shares.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-md border" data-testid="shares-by-name">
          {shares.map((share) => {
            const key = keyOf(share);
            const name = share.organization?.name ?? share.team?.name ?? share.user!.displayName;
            return (
              <li key={key} className="flex items-center gap-2 px-3 py-2 text-sm" data-share={key}>
                {share.user ? (
                  <Avatar className="size-6 shrink-0">
                    {share.user.avatarUrl ? <AvatarImage src={sizedAvatarUrl(share.user.avatarUrl, 24)} alt="" /> : null}
                    <AvatarFallback className="text-[0.625rem]">{initials(name)}</AvatarFallback>
                  </Avatar>
                ) : share.team ? (
                  <Users className="mx-1 size-4 shrink-0 text-muted-foreground" aria-label={t("sharing.team")} />
                ) : (
                  <Building2 className="mx-1 size-4 shrink-0 text-muted-foreground" aria-label={t("sharing.organization")} />
                )}
                <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                {share.organization ? (
                  <span className="text-xs text-muted-foreground">{t("sharing.canView")}</span>
                ) : (
                  <NativeSelect compact value={share.canEdit ? "edit" : "view"} disabled={busy} aria-label={t("sharing.rightsFor", { name })} onChange={(event) => void onShare(targetOf(key), event.target.value === "edit")}>
                    <option value="view">{t("sharing.canView")}</option>
                    <option value="edit">{t("sharing.canEdit")}</option>
                  </NativeSelect>
                )}
                <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={t("sharing.stop", { name })} onClick={() => onStop(targetOf(key))}>
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {groups.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={withId} className="sr-only">
            {t("sharing.with")}
          </label>
          <NativeSelect id={withId} value={who} onChange={(event) => setWho(event.target.value)} className="min-w-40 flex-1" data-testid="share-by-name-with">
            <option value="">{t("sharing.choose")}</option>
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
          <NativeSelect value={canEdit && !toOrganization ? "edit" : "view"} disabled={toOrganization} onChange={(event) => setCanEdit(event.target.value === "edit")} aria-label={t("sharing.rights")} data-testid="share-by-name-rights">
            <option value="view">{t("sharing.canView")}</option>
            <option value="edit">{t("sharing.canEdit")}</option>
          </NativeSelect>
          <Button type="button" disabled={busy || !who} onClick={() => void onShare(targetOf(who), canEdit && !toOrganization).then((done) => done && setWho(""))} data-testid="share-by-name-add">
            {t("sharing.share")}
          </Button>
        </div>
      ) : failed || (reachable && shares.length === 0) ? (
        <p className="text-sm text-muted-foreground">{t(failed ? "sharing.notRead" : "sharing.noOneToChoose")}</p>
      ) : null}
    </div>
  );
}
