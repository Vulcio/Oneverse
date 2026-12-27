import { createFileRoute, Link, Outlet, redirect, useParams } from "@tanstack/react-router";
import { MonitorUp } from "lucide-react";
import { useMemo } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { createI18n, loadLocale } from "@oneverse/app/i18n";
import { getSession } from "@oneverse/app/server-auth";
import { useAccountTheme } from "@oneverse/app/components/account-cards";
import { AppFrame } from "@oneverse/app/components/app-frame";
import type { AppSession } from "@oneverse/app/session";
import { screenAccount } from "#/components/screen-account";
import { apiClient } from "#/lib/api-client";

/**
 * The operator's console (issue #305), at screen.oneverse.top/operate: signed
 * in at Oneverse, as the OAuth client "screen". Signed out, off to sign in,
 * coming back here.
 */
export const Route = createFileRoute("/operate")({
  beforeLoad: async ({ location }) => {
    const session = await getSession();
    if (!session) throw redirect({ href: `/auth/sign-in?${new URLSearchParams({ next: location.href })}`, reloadDocument: true });
    return { session, locale: await loadLocale(session.locale) };
  },
  component: OperateLayout,
});

function OperateLayout() {
  const { session } = Route.useRouteContext();
  // Per locale, not a module-level one (see createI18n).
  const i18n = useMemo(() => createI18n(session.locale), [session.locale]);
  // Light or dark as the account says (issue #1027).
  useAccountTheme(session.theme);
  return (
    <I18nextProvider i18n={i18n}>
      <ScreenFrame session={session} />
    </I18nextProvider>
  );
}

/** The sets in the apps' frame (issue #855); a set's console is the whole window, its tools in the sidebar (issue #1025). */
function ScreenFrame({ session }: { session: AppSession }) {
  const { t } = useTranslation();
  const { setlistId } = useParams({ strict: false });
  if (setlistId) return <Outlet />;
  return (
    <AppFrame
      app="screen"
      api={apiClient}
      session={session}
      items={[{ id: "operator", label: t("nav.operator"), icon: <MonitorUp />, active: true, element: <Link to="/operate" data-testid="nav-operate" /> }]}
      home="/operate"
      account={screenAccount()}
    >
      <Outlet />
    </AppFrame>
  );
}
