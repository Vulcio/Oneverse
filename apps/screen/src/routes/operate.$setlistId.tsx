import type { TeamMember, TeamPosition } from "@oneverse/core";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { apiToken } from "@oneverse/app/api-client";
import { getApiUrl } from "@oneverse/app/public-env";
import { OperatorConsole } from "@oneverse/operator/components/operator-console";
import { OperatorProvider, type OperatorHost } from "@oneverse/operator/host";
import { createLiveClient } from "@oneverse/operator/lib/live-client";
import { setlistTitle } from "@oneverse/screen/lib/set-items";
import { Button } from "@oneverse/ui/components/button";
import { apiClient } from "#/lib/api-client";

/**
 * A set's console in the screen app (issue #305): what Songverse's
 * operator page has, on a connection that only presents (no metronome, no
 * stems, no lead). `?item=` is the item looked at.
 */
export const Route = createFileRoute("/operate/$setlistId")({
  validateSearch: (search: Record<string, unknown>): { item?: string } => (typeof search.item === "string" && search.item ? { item: search.item } : {}),
  loader: async ({ params }) => {
    // As the screens may show it: its passages where their Bible may be projected (issue #301).
    const copy = await apiClient.getSetlistOffline(params.setlistId, { forScreens: true });
    // A team set's positions and who holds them (issue #275): its notes filtered by them.
    const teamId = copy.set.teamId;
    const [members, positions] = teamId ? await Promise.all([apiClient.listTeamMembers(teamId).catch(() => [] as TeamMember[]), apiClient.listTeamPositions(teamId).catch(() => [] as TeamPosition[])]) : [[], []];
    return { copy, members, positions };
  },
  component: OperatePage,
});

function OperatePage() {
  const { t, i18n } = useTranslation();
  const { setlistId } = Route.useParams();
  const { item: picked } = Route.useSearch();
  const navigate = useNavigate();
  const { copy, members, positions } = Route.useLoaderData();
  const { session: { features } } = Route.useRouteContext();
  const live = useMemo(() => createLiveClient({ apiUrl: getApiUrl(), token: apiToken }), []);
  useEffect(() => {
    live.open(setlistId);
    return () => live.close();
  }, [live, setlistId]);
  // The set's named timers and quick messages, and the screens set to show it (issue #358), through the API.
  const host = useMemo<OperatorHost>(
    () => ({
      ...live.host,
      presets: { load: () => apiClient.getOperatorPresets(setlistId), save: (data) => apiClient.saveOperatorPresets(setlistId, data) },
      quizRuns: { load: () => apiClient.listSetQuizRuns(setlistId), move: (runId, data) => apiClient.moveQuizRun(runId, data), hide: (runId, data) => apiClient.hideQuizWord(runId, data), clock: (runId, data) => apiClient.quizRunClock(runId, data), joining: (runId, data) => apiClient.quizRunJoining(runId, data), removePlayer: (runId, participantId) => apiClient.removeQuizPlayer(runId, participantId) },
      listScreens: () => apiClient.listScreens(setlistId),
      screenLooks: () => apiClient.getSetScreenLooks(setlistId),
      ...(features?.includes("phones") && { phones: { load: () => apiClient.getPhoneLink(setlistId), start: () => apiClient.startPhoneLink(setlistId), setReadAhead: (readAhead: boolean) => apiClient.updatePhoneLink(setlistId, { readAhead }), stop: () => apiClient.stopPhoneLink(setlistId) } }),
      borrowing: {
        list: () => apiClient.listBorrowableScreens(setlistId),
        borrow: (screenId: string, hours: number, takeOver: boolean) => apiClient.borrowScreen(screenId, { setlistId, hours: hours as 1 | 3 | 6 | 12, takeOver }),
        giveBack: (screenId: string) => apiClient.giveBackScreen(screenId),
      },
    }),
    [live, setlistId, features],
  );
  const { session } = live.host.useLive();
  // The item looked at: the one picked, else the one on the screens.
  const itemId = (picked && copy.songs.some((one) => one.item.id === picked) ? picked : null) ?? session?.presenting?.itemId ?? session?.itemId ?? copy.songs[0]?.item.id ?? null;
  const look = (item: string) => void navigate({ to: "/operate/$setlistId", params: { setlistId }, search: { item }, replace: true });
  return (
    <OperatorProvider host={host}>
      <OperatorConsole
        copy={copy}
        members={members as TeamMember[]}
        positions={positions as TeamPosition[]}
        itemId={itemId}
        onLook={look}
        title={setlistTitle(copy.set, t, i18n.language)}
        back={
          <Button variant="ghost" size="icon" render={<Link to="/operate" aria-label={t("screens.operator.back")} />}>
            <ArrowLeft />
          </Button>
        }
      />
    </OperatorProvider>
  );
}
