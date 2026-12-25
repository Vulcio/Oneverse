import { createFileRoute } from "@tanstack/react-router";
import { LocaleProvider } from "@oneverse/app/components/locale-provider";
import { phoneVisitor } from "#/lib/phone-visitor";
import { QuizPhone } from "#/components/quiz-phone";

/**
 * A phone joining a quiz run (issue #700): the address its QR code and the
 * screen show, /j/<code>. Signed in at Oneverse on this phone, they join in
 * one tap; otherwise with a nickname.
 */
export const Route = createFileRoute("/j/$code")({
  beforeLoad: phoneVisitor,
  component: JoinPage,
});

function JoinPage() {
  const { name, locale } = Route.useRouteContext();
  const { code } = Route.useParams();
  return (
    <LocaleProvider locale={locale}>
      <QuizPhone code={code} signedInName={name} />
    </LocaleProvider>
  );
}
