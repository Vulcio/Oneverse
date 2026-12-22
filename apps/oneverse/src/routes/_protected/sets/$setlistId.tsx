import { createFileRoute } from "@tanstack/react-router";
import { RunningOrderPage } from "@oneverse/planning/pages/running-order";
import { apiClient } from "#/lib/api-client";

/** A set's running order (issue #521): where Plan, the home and a date's page open a set. */
export const Route = createFileRoute("/_protected/sets/$setlistId")({
  // Oneverse's own session doesn't carry the features turned on for someone (decks, quizzes);
  // the page works without them.
  loader: async () => ({ features: await apiClient.getMe().then((me) => me.features ?? [], () => []) }),
  component: RunningOrder,
});

function RunningOrder() {
  const { setlistId } = Route.useParams();
  const { features } = Route.useLoaderData();
  return <RunningOrderPage key={setlistId} setlistId={setlistId} features={features} />;
}
