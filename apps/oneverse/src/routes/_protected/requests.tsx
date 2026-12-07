import { createFileRoute } from "@tanstack/react-router";
import { SongRequestsPage } from "@oneverse/planning/pages/song-requests";

/** Song requests (issue #644), as Songverse's Library > Requests: asked, voted for and followed here, even without Songverse. */
export const Route = createFileRoute("/_protected/requests")({
  component: SongRequestsPage,
});
