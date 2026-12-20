import type { OrganizationSummary, TeamSummary } from "@oneverse/core";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TeamGroups } from "../components/team-list";
import { NewTeamForm } from "../components/team-manage";
import { MyTeamInvitationsCard } from "../components/team-member-invitations";
import { HostLink, usePlanning } from "../host";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";

/**
 * One's teams (issue #550): each organisation with its groups as a tree,
 * then main teams in no organisation with their sub-teams under them, then
 * the teams on their own (TeamGroups). Each opens its page; New team makes
 * one, on its own, inside an organisation one runs or under a main team one
 * runs - here, or in Plan where teams are run there (issue #633). `creating`
 * opens the form at once (Plan's /teams?new=1).
 */
export function TeamsPage({ teams, organizations, creating: startCreating = false }: { teams: TeamSummary[]; organizations: OrganizationSummary[]; creating?: boolean }) {
  const { t } = useTranslation();
  const { links } = usePlanning();
  const [creating, setCreating] = useState(startCreating && !links.newTeam);
  const loose = teams.filter((team) => !team.organization);
  const runOrganizations = organizations.filter((organization) => organization.currentUserRole === "ADMIN").map(({ id, name }) => ({ id, name }));
  const mainTeams = loose.filter((team) => team.currentUserRole === "ADMIN").map(({ id, name }) => ({ id, name }));

  return (
    <div className="flex flex-col gap-6" data-testid="teams-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("teams.pageTitle")}</h1>
        {creating ? null : links.newTeam ? (
          <Button variant="outline" render={<HostLink href={links.newTeam} />} data-testid="teams-new">
            <Plus />
            {t("teams.newTeamInPlan")}
          </Button>
        ) : (
          <Button onClick={() => setCreating(true)} data-testid="teams-new">
            <Plus />
            {t("teams.newTeam")}
          </Button>
        )}
      </div>
      {creating ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("teams.newTeam")}</CardTitle>
          </CardHeader>
          <CardContent>
            <NewTeamForm organizations={runOrganizations} mainTeams={mainTeams} onCancel={() => setCreating(false)} />
          </CardContent>
        </Card>
      ) : null}
      {/* Teams one was added to, waiting for one's answer (issue #766). */}
      <MyTeamInvitationsCard />
      {teams.length === 0 && !creating ? <p className="text-sm text-muted-foreground">{t("hub.noTeams")}</p> : null}
      {teams.length > 0 ? <TeamGroups teams={teams} /> : null}
    </div>
  );
}
