import type { TeamSummary } from "@oneverse/core";
import { Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { HostLink, usePlanning } from "../host";
import { groupTree } from "../organizations";

type Team = TeamSummary & { parentId: string | null };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });

/**
 * One's teams (issue #550), for Oneverse's and Plan's Teams pages: each
 * organisation under its name, then main teams in no organisation with their
 * sub-teams, then the teams on their own; A to Z at every level, a sub-team
 * under its team. Each row opens the team's page, says how many are in it
 * and one's role, and its admins get a way straight to its settings.
 */
export function TeamGroups({ teams }: { teams: TeamSummary[] }) {
  const { t } = useTranslation();
  const all: Team[] = teams.map((team) => ({ ...team, parentId: team.parentId ?? null })).sort(byName);
  const ids = new Set(all.map((team) => team.id));
  // A team's parent one isn't in: shown at the top of its part.
  const shown = all.map((team) => (team.parentId && !ids.has(team.parentId) ? { ...team, parentId: null } : team));

  const byOrganization = new Map<string, { name: string; teams: Team[] }>();
  for (const team of shown) {
    if (!team.organization) continue;
    const entry = byOrganization.get(team.organization.id) ?? { name: team.organization.name, teams: [] };
    entry.teams.push(team);
    byOrganization.set(team.organization.id, entry);
  }
  const organizations = [...byOrganization.entries()].sort(([, a], [, b]) => byName(a, b));
  const loose = shown.filter((team) => !team.organization);
  const parents = new Set(loose.flatMap((team) => (team.parentId ? [team.parentId] : [])));
  const families = loose.filter((team) => team.parentId || parents.has(team.id));
  const single = loose.filter((team) => !team.parentId && !parents.has(team.id));

  return (
    <div className="flex flex-col gap-6" data-testid="teams-list">
      {organizations.map(([id, entry]) => (
        <TeamsPart key={id} title={entry.name} teams={entry.teams} testId={`teams-organization-${id}`} />
      ))}
      {families.length > 0 ? <TeamsPart title={t("teams.noOrganization")} teams={families} testId="teams-families" /> : null}
      {single.length > 0 ? <TeamsPart title={families.length > 0 || organizations.length > 0 ? t("teams.standalone") : null} teams={single} testId="teams-single" /> : null}
    </div>
  );
}

function TeamsPart({ title, teams, testId }: { title: string | null; teams: Team[]; testId: string }) {
  const { t } = useTranslation();
  const { links } = usePlanning();
  const anyAdmin = teams.some((team) => team.currentUserRole === "ADMIN");
  return (
    <Card data-testid={testId}>
      {title ? (
        <CardHeader>
          <CardTitle className="text-sm">{title}</CardTitle>
        </CardHeader>
      ) : null}
      <CardContent>
        <ul className="flex flex-col divide-y">
          {groupTree(teams).map(({ group: team, depth }) => (
            <li key={team.id} data-depth={depth} style={{ paddingLeft: `${depth * 1.5}rem` }} className="flex items-center gap-2" data-testid="teams-row" data-team={team.id}>
              <HostLink href={links.team(team.id)} className="flex min-w-0 flex-1 items-center justify-between gap-4 py-3 hover:text-primary">
                <span className="flex min-w-0 items-center gap-3">
                  <EntityAvatar name={team.name} color={team.color} avatarUrl={team.avatarUrl} size={36} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium" data-testid="teams-row-name">{team.name}</span>
                    {team.description ? <span className="block truncate text-xs text-muted-foreground">{team.description}</span> : null}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end text-xs text-muted-foreground sm:flex-row sm:gap-3">
                  {team.memberCount !== undefined ? <span data-testid="teams-row-members">{t("organizations.members", { count: team.memberCount })}</span> : null}
                  <span>{team.currentUserRole === "ADMIN" ? t("teams.roleAdmin") : t("teams.roleMember")}</span>
                </span>
              </HostLink>
              {team.currentUserRole === "ADMIN" ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0 text-muted-foreground"
                  aria-label={t("teams.editSettingsOf", { name: team.name })}
                  title={t("teams.editSettings")}
                  render={<HostLink href={`${links.team(team.id)}#team-settings`} />}
                  data-testid="teams-row-settings"
                >
                  <Settings />
                </Button>
              ) : anyAdmin ? (
                <span className="size-8 shrink-0" aria-hidden />
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
