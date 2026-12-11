import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { LocaleProvider } from "@oneverse/app/components/locale-provider";
import { loadLocale, supportedLocale } from "@oneverse/app/i18n";
import { getVisitorLocale } from "@oneverse/app/server-auth";
import { CodeForm, Shell } from "#/components/quiz-phone";

/** Joining a quiz with the code the screen shows (issue #700), typed. */
export const Route = createFileRoute("/j/")({
  beforeLoad: async () => ({ locale: await loadLocale(await getVisitorLocale().catch(() => supportedLocale(typeof navigator === "undefined" ? null : navigator.language.slice(0, 2)))) }),
  component: CodePage,
});

function CodePage() {
  const { locale } = Route.useRouteContext();
  return (
    <LocaleProvider locale={locale}>
      <Shell>
        <Title />
        <CodeForm />
      </Shell>
    </LocaleProvider>
  );
}

function Title() {
  const { t } = useTranslation();
  return <h1 className="text-center text-2xl font-semibold">{t("screens.quizPhone.title")}</h1>;
}
