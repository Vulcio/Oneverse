import { loadLocale, supportedLocale } from "@oneverse/app/i18n";
import { getSession, getVisitorLocale } from "@oneverse/app/server-auth";

/** Whoever opens a phone's page (a quiz's, issue #700, or a meeting's, #818): their first name when signed in at Oneverse on it, and their language. */
export async function phoneVisitor() {
  const session = await getSession().catch(() => null);
  const locale = session?.locale ?? (await getVisitorLocale().catch(() => supportedLocale(typeof navigator === "undefined" ? null : navigator.language.slice(0, 2))));
  // The name they play under, as the API gives it: their first name only.
  return { name: session ? (session.displayName.trim().split(/\s+/)[0] ?? session.displayName) : null, locale: await loadLocale(locale) };
}
