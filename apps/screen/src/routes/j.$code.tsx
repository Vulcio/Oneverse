import { createFileRoute } from "@tanstack/react-router";
import { LocaleProvider } from "@oneverse/app/components/locale-provider";
import { loadLocale, supportedLocale } from "@oneverse/app/i18n";
import { getSession, getVisitorLocale } from "@oneverse/app/server-auth";
import { QuizPhone } from "#/components/quiz-phone";

/**
 * A phone joining a quiz run (issue #700): the address its QR code and the
 * screen show, /j/<code>. Signed in at Oneverse on this phone, they join in
 * one tap; otherwise with a nickname.
 */
export const Route = createFileRoute("/j/$code")({
  beforeLoad: async () => {
    const session = await getSession().catch(() => null);
    const locale = session?.locale ?? (await getVisitorLocale().catch(() => supportedLocale(typeof navigator === "undefined" ? null : navigator.language.slice(0, 2))));
    return { name: session ? firstName(session.displayName) : null, locale: await loadLocale(locale) };
  },
  component: JoinPage,
});

/** The name they play under, as the API gives it: their first name only. */
function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

function JoinPage() {
  const { name, locale } = Route.useRouteContext();
  const { code } = Route.useParams();
  return (
    <LocaleProvider locale={locale}>
      <QuizPhone code={code} signedInName={name} />
    </LocaleProvider>
  );
}
