import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

/**
 * The review queue for the global catalogue: reviewers and global admins
 * only. One suggestion's page is also for who edits a song they were
 * suggested a change to (issue #754): the API says who may open it.
 */
export const Route = createFileRoute("/_protected/review")({
  beforeLoad: ({ context, location }) => {
    if (!context.session.isGlobalAdmin && !context.session.isReviewer && !location.pathname.startsWith("/review/suggestions/")) {
      throw redirect({ to: "/dashboard" });
    }
  },
  component: () => <Outlet />,
});
