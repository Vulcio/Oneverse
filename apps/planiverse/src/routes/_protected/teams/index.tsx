import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Card, CardContent } from "@oneverse/ui/components/card";
import { TeamGroups } from "@oneverse/planning/components/team-list";
import { apiClient } from "#/lib/api-client";

export const Route = createFileRoute("/_protected/teams/")({
  // Every one of theirs, groups that only plan too (issue #242), but those that don't use Plan (issue #622).
  loader: async () => (await apiClient.listTeams(true)).filter((team) => team.usesPlan !== false),
  component: TeamsPage,
});

/**
 * One's teams and groups, those in no organisation too (issue #242): under
 * their organisation's name, A to Z, a sub-group under its group (issue #246).
 */
function TeamsPage() {
  const { t } = useTranslation();
  const teams = Route.useLoaderData();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{t("nav.teams")}</h1>
      {teams.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">{t("teams.noTeamsYet")}</p>
          </CardContent>
        </Card>
      ) : (
        <TeamGroups teams={teams} />
      )}
    </div>
  );
}
