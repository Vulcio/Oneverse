import { createFileRoute } from "@tanstack/react-router";
import { TeamsPage } from "@oneverse/planning/pages/teams";
import { apiClient } from "#/lib/api-client";

/**
 * One's teams and groups (issues #242, #550): by organisation, then main
 * teams with their sub-teams, then the others; and a new one, made here
 * since teams are run in Plan (issue #633). `?new=1` opens the form.
 */
export const Route = createFileRoute("/_protected/teams/")({
  validateSearch: (search: Record<string, unknown>): { new?: boolean } => ({ new: search.new === 1 || search.new === "1" || search.new === true ? true : undefined }),
  // Every one of theirs, groups that only plan too (issue #242), but those that don't use Plan (issue #622).
  loader: async () => {
    const [teams, organizations] = await Promise.all([apiClient.listTeams(true), apiClient.listMyOrganizations().catch(() => null)]);
    return { teams: teams.filter((team) => team.usesPlan !== false), organizations: organizations && organizations.mode !== "NONE" ? organizations.organizations : [] };
  },
  component: function Page() {
    const { teams, organizations } = Route.useLoaderData();
    const { new: creating } = Route.useSearch();
    return <TeamsPage teams={teams} organizations={organizations} creating={!!creating} />;
  },
});
