import { createFileRoute } from "@tanstack/react-router";
import { LocaleProvider } from "@oneverse/app/components/locale-provider";
import { loadLocale } from "@oneverse/app/i18n";
import { getVisitorLocale } from "@oneverse/app/server-auth";
import { PublicDeckPage } from "#/components/public-deck";

/** A presentation from its public link (issue #905), without signing in: read in the browser, so its name isn't in the page a chat app previews. */
export const Route = createFileRoute("/view/$token")({
  beforeLoad: async () => ({ locale: await loadLocale(await getVisitorLocale()) }),
  // Its address opens it: kept from search engines, and from the sites its links lead to.
  head: () => ({ meta: [{ title: "Oneverse Slides" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
  component: function Page() {
    const { locale } = Route.useRouteContext();
    const { token } = Route.useParams();
    return (
      <LocaleProvider locale={locale}>
        <PublicDeckPage key={token} token={token} />
      </LocaleProvider>
    );
  },
});
