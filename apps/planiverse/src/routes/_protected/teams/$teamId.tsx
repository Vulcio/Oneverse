import { createFileRoute, redirect } from "@tanstack/react-router";
import { SongverseTeamCard } from "@oneverse/planning/components/team-cards";
import { loadTeamPage } from "@oneverse/planning/loaders";
import { TeamPage } from "@oneverse/planning/pages/team";
import { apiClient } from "#/lib/api-client";
import { songverseUrl } from "#/lib/planning-host";

/** A team's page in Plan, where teams are run (issue #633): its Songverse settings a link away, for a team that uses Songverse. */
export const Route = createFileRoute("/_protected/teams/$teamId")({
  loader: async ({ context, params }) => {
    const data = await loadTeamPage(apiClient, params.teamId);
    if (!data) throw redirect({ to: "/calendar" });
    return { userId: context.session.userId, data };
  },
  component: function Page() {
    const { userId, data } = Route.useLoaderData();
    const songverse = songverseUrl();
    return <TeamPage userId={userId} data={data} adminCards={songverse && data.team.usesSongverse !== false ? <SongverseTeamCard href={`${songverse}/teams/${data.team.id}`} /> : null} />;
  },
});
