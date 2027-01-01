import { createFileRoute, redirect } from "@tanstack/react-router";

/** Where Songverse Sonic's page was while it only split recordings (issue #1091). */
export const Route = createFileRoute("/_protected/admin/stem-separation")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/sonic", replace: true });
  },
});
