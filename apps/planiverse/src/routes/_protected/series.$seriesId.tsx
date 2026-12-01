import { createFileRoute } from "@tanstack/react-router";
import { SeriesPage } from "@oneverse/planning/pages/series";

/** A series' page (issue #612): the same in Plan, Songverse and Oneverse's home. */
export const Route = createFileRoute("/_protected/series/$seriesId")({
  component: Series,
});

function Series() {
  const { seriesId } = Route.useParams();
  return <SeriesPage key={seriesId} seriesId={seriesId} />;
}
