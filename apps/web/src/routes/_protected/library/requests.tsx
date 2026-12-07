import { createFileRoute } from "@tanstack/react-router";
import { SongRequestsPage } from "@oneverse/planning/pages/song-requests";

/** Library > Requests (issue #644): the songs asked for one's teams and organisations, asked, found and reviewed here. */
export const Route = createFileRoute("/_protected/library/requests")({
  component: SongRequestsPage,
});
