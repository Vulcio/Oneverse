import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AdminShell } from "#/components/admin-shell";

/** Everything under /admin (issue #850): the server's settings, for global admins only, whichever app they came from. */
export const Route = createFileRoute("/_protected/admin")({
  beforeLoad: ({ context }) => {
    if (!context.session.isGlobalAdmin) throw redirect({ to: "/" });
  },
  component: () => (
    <AdminShell>
      <Outlet />
    </AdminShell>
  ),
});
