import { createFileRoute, redirect } from "@tanstack/react-router";
import { SongverseTeamCard } from "@oneverse/planning/components/team-cards";
import { loadTeamPage } from "@oneverse/planning/loaders";
import { TeamPage } from "@oneverse/planning/pages/team";
import { apiClient } from "#/lib/api-client";
import { appAddresses } from "#/lib/apps";

/**
 * A team's page in Oneverse (issue #550): the team, its members and its
 * dates, joined and left here; run in Plan where it's deployed (issue #633),
 * here otherwise, its Songverse settings a link away.
 */
export const Route = createFileRoute("/_protected/teams/$teamId")({
  loader: async ({ context, params }) => {
    const data = await loadTeamPage(apiClient, params.teamId);
    if (!data) throw redirect({ to: "/teams" });
    return { userId: context.session.userId, data };
  },
  component: function Page() {
    const { userId, data } = Route.useLoaderData();
    const { songverse } = appAddresses();
    return <TeamPage userId={userId} data={data} adminCards={data.team.usesSongverse === false ? null : <SongverseTeamCard href={`${songverse}/teams/${data.team.id}`} />} />;
  },
});
