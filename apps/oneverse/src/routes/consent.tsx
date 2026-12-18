import { createFileRoute, redirect } from "@tanstack/react-router";
import { AuthPage } from "@oneverse/app/components/auth-page";
import { ConsentCard } from "@oneverse/app/components/consent-card";
import { LocaleProvider } from "@oneverse/app/components/locale-provider";
import { ThemeSwitch } from "@oneverse/app/components/theme-switch";
import { loadLocale } from "@oneverse/app/i18n";
import { getSession } from "@oneverse/app/server-auth";
import { OneverseBrand } from "#/components/brand";

/**
 * Where someone allows or refuses an outside app - an AI agent (issue #751) -
 * that asked to use their Oneverse. The OAuth provider sends them here,
 * signed in, with its signed query; signed out, they sign in first and come
 * back through the provider.
 */
export const Route = createFileRoute("/consent")({
  // Kept whole: the provider's signature covers the query (the card sends it back as the page got it).
  validateSearch: (search: Record<string, unknown>) => ({
    ...search,
    client_id: typeof search.client_id === "string" ? search.client_id : undefined,
    scope: typeof search.scope === "string" ? search.scope : undefined,
  }),
  beforeLoad: async ({ location }) => {
    const session = await getSession();
    if (!session) throw redirect({ href: `/sign-in${location.searchStr}` });
    return { session, locale: await loadLocale(session.locale) };
  },
  component: ConsentPage,
});

function ConsentPage() {
  const { locale, session } = Route.useRouteContext();
  const { client_id, scope } = Route.useSearch();
  return (
    <LocaleProvider locale={locale}>
      <AuthPage brand={<OneverseBrand />} actions={<ThemeSwitch />}>
        <ConsentCard clientId={client_id} scope={scope} displayName={session.displayName} />
      </AuthPage>
    </LocaleProvider>
  );
}
