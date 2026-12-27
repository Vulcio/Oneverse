import type { TeamMember, TeamPosition } from "@oneverse/core";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AppSwitcher } from "@oneverse/app/components/app-switcher";
import { RailFrame } from "@oneverse/app/components/app-rail";
import { Button } from "@oneverse/ui/components/button";
import { OperatorConsole } from "@oneverse/operator/components/operator-console";
import { OperatorProvider, type OperatorHost } from "@oneverse/operator/host";
import { operatorApiHost } from "@oneverse/operator/lib/api-host";
import { AccountMenu } from "#/components/account-menu";
import { apiClient } from "#/lib/api-client";
import { setMode } from "#/lib/mode";
import { markCurrent, markPlayed } from "#/lib/set-progress";
import { songverseOperatorHost } from "#/lib/operator-host";
import { disableSync, enableSync, syncState, useSync } from "#/lib/sync-client";

export const Route = createFileRoute("/_protected/sets/$setlistId_/operate")({
  // The console is the whole window, its tools in the sidebar's place (issue #1025).
  staticData: { ownFrame: true },
  // The item looked at (issue #277).
  validateSearch: (search: Record<string, unknown>): { item?: string } => (typeof search.item === "string" && search.item ? { item: search.item } : {}),
  loader: async ({ params }) => {
    // As the screens may show it: its passages where their Bible may be projected (issue #301).
    const copy = await apiClient.getSetlistOffline(params.setlistId, { forScreens: true });
    // A team set's positions and who holds them (issue #275): its notes filtered by them.
    const teamId = copy.set.teamId;
    const [members, positions] = teamId ? await Promise.all([apiClient.listTeamMembers(teamId).catch(() => [] as TeamMember[]), apiClient.listTeamPositions(teamId).catch(() => [] as TeamPosition[])]) : [[], []];
    return { copy, members, positions };
  },
  component: OperatorPage,
});

/**
 * The media operator's view of a set (issues #269, #275, #277, #305), in
 * Live mode: the console from @oneverse/operator on Songverse's sync client,
 * in place of the app's own sidebar and page. It follows the set without
 * playing along (no metronome, no stems); it may still take the whole lead.
 */
function OperatorPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const { session } = Route.useRouteContext();
  const { setlistId } = Route.useParams();
  const { item: picked } = Route.useSearch();
  const navigate = useNavigate();
  const { copy, members, positions } = Route.useLoaderData();
  const sync = useSync();
  // Always Live (issue #277), and dark with it.
  useEffect(() => setMode("live"), []);
  useEffect(() => {
    // Turned on here: off again on leaving; already on (from Live), left as it was.
    const wasOn = syncState().setId === setlistId;
    enableSync(setlistId, false, { follow: false });
    return () => {
      if (!wasOn) disableSync();
    };
  }, [setlistId]);
  const { features } = session;
  const host = useMemo<OperatorHost>(() => ({ ...songverseOperatorHost(setlistId), ...operatorApiHost({ api: apiClient, setId: setlistId, features, onSetChanged: () => void router.invalidate() }) }), [setlistId, features, router]);
  const presenting = sync.session?.presenting ?? null;
  // The item looked at: the one picked, else the one on the screens.
  const itemId = (picked && copy.songs.some((one) => one.item.id === picked) ? picked : null) ?? presenting?.itemId ?? sync.session?.itemId ?? copy.songs[0]?.item.id ?? null;
  const look = (item: string) => void navigate({ to: "/sets/$setlistId/operate", params: { setlistId }, search: { item }, replace: true });
  // The sidebar's progress, as in Live: the item on the screens is where the set is, the ones before it played.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const now = presenting?.itemId ?? null;
    if (!now || now === shown.current) return;
    if (shown.current) markPlayed(setlistId, shown.current);
    markCurrent(setlistId, now);
    shown.current = now;
  }, [presenting?.itemId, setlistId]);

  return (
    <OperatorProvider host={host}>
      <OperatorConsole
        copy={copy}
        members={members as TeamMember[]}
        positions={positions as TeamPosition[]}
        itemId={itemId}
        onLook={look}
        renderRail={(items) => <RailFrame items={items} head={<AppSwitcher current="songverse" api={apiClient} admin={session.isGlobalAdmin} home="/library" />} foot={<AccountMenu session={session} />} />}
        back={
          <Button variant="ghost" size="icon" render={<Link to="/sets/$setlistId" params={{ setlistId }} search={{ overview: true }} aria-label={t("screens.operator.back")} />}>
            <ArrowLeft />
          </Button>
        }
      />
    </OperatorProvider>
  );
}
