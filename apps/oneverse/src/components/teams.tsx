import type { OrganizationSummary, TeamSummary } from "@oneverse/core";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TeamGroups } from "@oneverse/planning/components/team-list";
import { NewTeamForm } from "@oneverse/planning/components/team-manage";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@oneverse/ui/components/card";

/**
 * One's teams in Oneverse (issue #550): each organisation with its groups as
 * a tree, then main teams in no organisation with their sub-teams under them,
 * then the teams on their own (TeamGroups). Each opens its page here; New team makes one,
 * on its own, inside an organisation one runs or under a main team one runs.
 */
export function TeamsPage({ teams, organizations }: { teams: TeamSummary[]; organizations: OrganizationSummary[] }) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const loose = teams.filter((team) => !team.organization);
  const runOrganizations = organizations.filter((organization) => organization.currentUserRole === "ADMIN").map(({ id, name }) => ({ id, name }));
  const mainTeams = loose.filter((team) => team.currentUserRole === "ADMIN").map(({ id, name }) => ({ id, name }));

  return (
    <div className="flex flex-col gap-6" data-testid="teams-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("teams.pageTitle")}</h1>
        {creating ? null : (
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
      {teams.length === 0 && !creating ? <p className="text-sm text-muted-foreground">{t("hub.noTeams")}</p> : null}
      {teams.length > 0 ? <TeamGroups teams={teams} /> : null}
    </div>
  );
}
