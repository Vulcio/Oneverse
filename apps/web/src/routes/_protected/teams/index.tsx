import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent } from "@oneverse/ui/components/card";
import { EntityAvatar } from "@oneverse/ui/components/entity-avatar";
import { MyTeamInvitationsCard } from "@oneverse/planning/components/team-member-invitations";

export const Route = createFileRoute("/_protected/teams/")({
  component: TeamsIndex,
});

function TeamsIndex() {
  const { t } = useTranslation();
  const { teams } = Route.useRouteContext();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("teams.myTeams")}</h1>
        <Button render={<Link to="/teams/new" />}>{t("teams.createTeam")}</Button>
      </div>

      {/* Teams one was added to, waiting for one's answer (issue #766). */}
      <MyTeamInvitationsCard />

      <Card>
        <CardContent>
          {teams.length === 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{t("teams.noTeamsYet")}</p>
              <p className="text-sm text-muted-foreground">{t("teams.howToJoin")}</p>
            </div>
          ) : (
            <ul className="flex flex-col divide-y">
              {teams.map((team) => (
                <li key={team.id}>
                  <Link
                    to="/teams/$teamId"
                    params={{ teamId: team.id }}
                    className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0 hover:text-primary"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <EntityAvatar name={team.name} color={team.color} avatarUrl={team.avatarUrl} size={36} />
                      <div className="min-w-0">
                        <p className="font-medium">{team.name}</p>
                        {team.description ? <p className="text-xs text-muted-foreground">{team.description}</p> : null}
                      </div>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {team.currentUserRole === "ADMIN" ? t("teams.roleAdmin") : t("teams.roleMember")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
