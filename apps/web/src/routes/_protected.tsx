import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { oneverseUrl, publicEnvValue } from "@oneverse/app/public-env";
import { TurnOnSongverse } from "@oneverse/app/components/my-songverse";
import { apiClient } from "#/lib/api-client";
import { useEffect, useMemo } from "react";
import { I18nextProvider } from "react-i18next";
import { AppShell } from "#/components/app-shell";
import { ProfilePrompt } from "#/components/profile-prompt";
import { keepAppDataOffline, loadAppData } from "#/lib/app-data";
import { useOfflineSync } from "#/lib/offline-data";
import { useWaitingTakesUpload } from "#/lib/waiting-takes";
import { createI18n, loadLocale } from "@oneverse/app/i18n";
import { WeekStartContext } from "@oneverse/ui/lib/dates";
import { PlanningProvider } from "@oneverse/planning/host";
import { planningHost } from "#/lib/planning-host";
import { AppToaster } from "@oneverse/app/components/app-toaster";
import { useAccountTheme } from "@oneverse/app/components/account-cards";
import { setThemeChoice } from "#/lib/mode";

/**
 * Pathless layout route — gates every route nested under `_protected/` in
 * one place. `beforeLoad` runs on the server during SSR and on the client
 * during a soft navigation.
 */
export const Route = createFileRoute("/_protected")({
  beforeLoad: async ({ location }) => {
    // Runs on every navigation (and hover preload); cached between them in the browser.
    const data = await loadAppData();
    if (!data) {
      // Signed in again, back here (issue #303).
      throw redirect({ to: "/", search: { next: location.href } });
    }
    // Waiting for their organisation's approval (issue #533): Oneverse shows where it stands.
    if (data.session.awaitingApproval) throw redirect({ href: `${oneverseUrl()}/settings/account`, reloadDocument: true });
    await loadLocale(data.session.locale);
    return data;
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { session, teams, songbooks, setlists, offline } = Route.useRouteContext();
  // Upcoming sets downloaded and kept up to date for offline use (issue #51).
  useOfflineSync();
  // Takes kept on the device until they're uploaded (issue #365).
  useWaitingTakesUpload();
  // Kept on the device for an offline launch (issue #49), each time it's confirmed online.
  useEffect(() => {
    if (!offline) keepAppDataOffline({ session, teams, songbooks, setlists });
  }, [session, teams, songbooks, setlists, offline]);
  // Recreated only when the locale actually changes (e.g. after the
  // dashboard's language picker triggers a router.invalidate()), not on
  // every render - see createI18n's own note on why this isn't a
  // module-level singleton.
  const i18n = useMemo(() => createI18n(session.locale), [session.locale]);
  // Edit and Practice light or dark as the account says (issue #540); Live stays dark.
  useAccountTheme(session.theme, setThemeChoice);

  // Songverse isn't theirs (issue #622): its page offers their own, and the apps that are.
  if (session.noSongverse) {
    return (
      <I18nextProvider i18n={i18n}>
        <TurnOnSongverse api={apiClient} oneverse={oneverseUrl()} plan={publicEnvValue("PLANIVERSE_URL") ?? null} onTurnedOn={() => window.location.reload()} />
      </I18nextProvider>
    );
  }

  return (
    <I18nextProvider i18n={i18n}>
      {/* Every calendar's first day of the week (issue #235). */}
      <WeekStartContext.Provider value={session.weekStartsOn}>
        <PlanningProvider host={planningHost}>
          <AppShell session={session} teams={teams} songbooks={songbooks} setlists={setlists}>
            <Outlet />
            {/* "What do you play or do?" (issue #109), while they haven't said. */}
            <ProfilePrompt />
          </AppShell>
        </PlanningProvider>
      </WeekStartContext.Provider>
      <AppToaster />
    </I18nextProvider>
  );
}
