import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useMemo } from "react";
import { I18nextProvider } from "react-i18next";
import { createI18n, loadLocale } from "@oneverse/app/i18n";
import { getSession } from "@oneverse/app/server-auth";
import { OneverseFrame } from "#/components/oneverse-frame";
import { AppToaster } from "@oneverse/app/components/app-toaster";
import { useAccountTheme } from "@oneverse/app/components/account-cards";
import { PlanningProvider } from "@oneverse/planning/host";
import { planningHost } from "#/lib/apps";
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
          <OneverseFrame session={session}>
            <Outlet />
          </OneverseFrame>
        </PlanningProvider>
      </WeekStartContext.Provider>
      <AppToaster />
    </I18nextProvider>
  );
}
