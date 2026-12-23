import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import { I18nextProvider } from "react-i18next";
import { createI18n, loadLocale } from "@oneverse/app/i18n";
import { getSession } from "@oneverse/app/server-auth";
import { AppHeader } from "#/components/app-header";
import { AppToaster } from "@oneverse/app/components/app-toaster";
import { useAccountTheme } from "@oneverse/app/components/account-cards";
import { PlanningProvider } from "@oneverse/planning/host";
import { planningHost } from "#/lib/apps";
import { cn } from "@oneverse/ui/lib/utils";
import { WeekStartContext } from "@oneverse/ui/lib/dates";

/** Every signed-in page: signed out, signing in first, then back to it (a notification's link, issue #850). */
export const Route = createFileRoute("/_protected")({
  beforeLoad: async ({ location }) => {
    const session = await getSession();
    if (!session) throw redirect({ to: "/sign-in", search: location.href === "/" ? {} : { return: location.href } });
    // Waiting for their organisation's approval (issue #533): only the account page, where it stands.
    if (session.awaitingApproval && !location.pathname.startsWith("/settings")) throw redirect({ to: "/settings/$section", params: { section: "account" } });
    await loadLocale(session.locale);
    return { session };
  },
  component: ProtectedLayout,
});

function ProtectedLayout() {
  const { session } = Route.useRouteContext();
  // Admin's tables, beside its sections, take the room there is (issue #850).
  const wide = useRouterState({ select: (state) => /^\/admin(\/|$)/.test(state.location.pathname) });
  // Per locale, not a module-level one (see createI18n).
  const i18n = useMemo(() => createI18n(session.locale), [session.locale]);
  // Light or dark as the account says (issue #540).
  useAccountTheme(session.theme);
  return (
    <I18nextProvider i18n={i18n}>
      {/* The planning screens' parts the home shows, and the bell (issue #538). */}
      {/* The person's first day of the week (issue #235), for the month (issue #632) too. */}
      <WeekStartContext.Provider value={session.weekStartsOn}>
        <PlanningProvider host={planningHost()}>
          <AppHeader awaitingApproval={!!session.awaitingApproval} admin={session.isGlobalAdmin && !session.awaitingApproval} wide={wide} />
          <main className={cn("@container mx-auto px-4 py-6", wide ? "max-w-[90rem]" : "max-w-6xl")}>
            <Outlet />
          </main>
        </PlanningProvider>
      </WeekStartContext.Provider>
      <AppToaster />
    </I18nextProvider>
  );
}
