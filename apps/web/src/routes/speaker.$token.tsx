import type { SpeakerUploadPage } from "@oneverse/core";
import { createFileRoute } from "@tanstack/react-router";
import { AuthPage } from "@oneverse/app/components/auth-page";
import { LocaleProvider } from "@oneverse/app/components/locale-provider";
import { SpeakerPage } from "@oneverse/app/components/speaker-page";
import { loadLocale } from "@oneverse/app/i18n";
import { getSession, getVisitorLocale } from "@oneverse/app/server-auth";
import { lazy } from "react";
import { SongverseBrand } from "#/components/brand";
import { SongverseThemeSwitch } from "#/components/theme-choice";
import { apiClient } from "#/lib/api-client";

// The slides' parts, read only by those who look at theirs (issue #835).
const SpeakerSlidesDialog = lazy(() => import("@oneverse/screen/components/speaker-slides").then((module) => ({ default: module.SpeakerSlidesDialog })));

/** Where a speaker without an account sends files for their date (issue #526), from the link they were emailed. */
export const Route = createFileRoute("/speaker/$token")({
  beforeLoad: async ({ params }) => {
    const session = await getSession();
    let page: SpeakerUploadPage | null = null;
    try {
      page = await apiClient.getSpeakerPage(params.token);
    } catch {
      // A link that no longer works: said on the page.
    }
    return { locale: await loadLocale(session?.locale ?? (await getVisitorLocale())), page };
  },
  head: ({ match }) => ({ meta: [{ title: match.context.page?.title ?? "Oneverse" }, { name: "referrer", content: "no-referrer" }] }),
  component: function Page() {
    const { locale, page } = Route.useRouteContext();
    const { token } = Route.useParams();
    return (
      <LocaleProvider locale={locale}>
        <AuthPage brand={<SongverseBrand />} actions={<SongverseThemeSwitch />}>
          <SpeakerPage key={token} token={token} initial={page} api={apiClient} SlidesView={SpeakerSlidesDialog} />
        </AuthPage>
      </LocaleProvider>
    );
  },
});
