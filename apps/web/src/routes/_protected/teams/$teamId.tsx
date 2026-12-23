import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { loadTeamPage } from "@oneverse/planning/loaders";
import { TeamPage } from "@oneverse/planning/pages/team";
import { BibleCard } from "#/components/bible-card";
import { ArchivesCard } from "@oneverse/app/components/archives-card";
import { BrandsCard } from "#/components/brands-card";
import { RepeatLimitCard } from "#/components/repeat-limit-card";
import { SetRecordingsCard } from "#/components/set-recordings-card";
import { ScopedRolesCard } from "#/components/scoped-roles-card";
import { SonicServerCard } from "#/components/sonic-server-card";
import { apiClient } from "#/lib/api-client";

export const Route = createFileRoute("/_protected/teams/$teamId")({
  loader: async ({ context, params }) => {
    const data = await loadTeamPage(apiClient, params.teamId);
    if (!data) throw redirect({ to: "/dashboard" });
    return { userId: context.session.userId, data };
  },
  component: TeamDetail,
});

function TeamDetail() {
  const router = useRouter();
  const { userId, data } = Route.useLoaderData();
  const { team } = data;
  return (
    <TeamPage
      userId={userId}
      data={data}
      adminCards={
        <>
          {/* Its backups (issue #351): what the team owns, as an archive. */}
          {team.usesSongverse !== false ? <ArchivesCard api={apiClient} owner={{ scope: "team", id: team.id }} /> : null}
          {/* Its brands (issue #279), for a team that uses Songverse. */}
          {team.usesSongverse !== false ? <BrandsCard owner={{ teamId: team.id }} /> : null}
          {/* Its own Sonic server for its songs' stems (issue #300). */}
          {team.usesSongverse !== false ? <SonicServerCard owner={{ teamId: team.id }} /> : null}
          {/* Roles its admins give its members, here only (issue #270): the media operator. */}
          {team.usesSongverse !== false ? <ScopedRolesCard owner={{ teamId: team.id }} members={data.members} /> : null}
          {/* Songs played often (issue #335): its window and limit. */}
          {team.usesSongverse !== false ? (
            <RepeatLimitCard
              weeks={team.repeatWeeks ?? 6}
              limit={team.repeatLimit ?? null}
              onSave={async (next) => {
                await apiClient.updateTeam(team.id, next);
                await router.invalidate();
              }}
            />
          ) : null}
          {/* How long its sets' recordings are kept (issue #728). */}
          {team.usesSongverse !== false ? (
            <SetRecordingsCard
              days={team.setRecordingDays ?? 90}
              onSave={async (next) => {
                await apiClient.updateTeam(team.id, next);
                await router.invalidate();
              }}
            />
          ) : null}
          {/* The Bible in its members' sidebar (issue #310), for a team that uses Songverse. */}
          {team.usesSongverse !== false ? (
          <BibleCard
            enabled={!!team.bible}
            fromOrganization={team.organization?.bible ? team.organization.name : null}
            onChange={async (bible) => {
              await apiClient.updateTeam(team.id, { bible });
              await router.invalidate();
            }}
          />
          ) : null}
        </>
      }
    />
  );
}
