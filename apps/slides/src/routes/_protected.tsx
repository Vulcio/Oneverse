import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { oneverseUrl } from "@oneverse/app/public-env";
import { useMemo } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { createI18n, loadLocale } from "@oneverse/app/i18n";
import { getSession } from "@oneverse/app/server-auth";
import { AppToaster } from "@oneverse/app/components/app-toaster";
import { useAccountTheme } from "@oneverse/app/components/account-cards";
import { Presentation } from "lucide-react";
import { Rail } from "#/components/rail";
import { Link } from "@tanstack/react-router";

/** Every signed-in page (issue #646): signed out, back to signing in. */
export const Route = createFileRoute("/_protected")({
  beforeLoad: async ({ location }) => {
    const session = await getSession();
    if (!session) throw redirect({ to: "/", search: { next: location.href } });
    // Waiting for their organisation's approval (issue #533): Oneverse shows where it stands.
    if (session.awaitingApproval) throw redirect({ href: `${oneverseUrl()}/settings/account`, reloadDocument: true });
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
      {/* Not for everyone yet (Admin > Features): who it isn't open to is told so. Each page has the rail, its items its own (issue #690). */}
      {session.features?.includes("slides") ? <Outlet /> : <NotOpen />}
      <AppToaster />
    </I18nextProvider>
  );
}

function NotOpen() {
  const { t } = useTranslation();
  const { session } = Route.useRouteContext();
  return (
    <div className="flex h-dvh">
      <Rail session={session} items={[{ id: "decks", label: t("slidesApp.decks"), icon: <Presentation />, active: true, element: <Link to="/decks" /> }]} />
      <main className="mx-auto flex max-w-xl flex-col gap-2 px-4 py-16 text-center" data-testid="slides-not-open">
        <h1 className="text-2xl font-semibold">{t("slidesApp.notOpenTitle")}</h1>
        <p className="text-muted-foreground">{t("slidesApp.notOpen")}</p>
      </main>
    </div>
  );
}
