import { createFileRoute } from "@tanstack/react-router";
import { LocaleProvider } from "@oneverse/app/components/locale-provider";
import { phoneVisitor } from "#/lib/phone-visitor";
import { MeetingPhone } from "#/components/meeting-phone";

/**
 * A meeting followed on a phone (issue #818): the address its QR code opens,
 * /m/<code>. No account needed; signed in at Oneverse on this phone, they
 * join its quizzes in one tap.
 */
export const Route = createFileRoute("/m/$code")({
  beforeLoad: phoneVisitor,
  // Its address opens it: kept from search engines, and from the sites its slides link to.
  head: () => ({ meta: [{ title: "Oneverse" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
  component: function Page() {
    const { name, locale } = Route.useRouteContext();
    const { code } = Route.useParams();
    return (
      <LocaleProvider locale={locale}>
        <MeetingPhone key={code} code={code} signedInName={name} />
      </LocaleProvider>
    );
  },
});
