// The messages themselves are imported one language at a time, from
// "@oneverse/core/i18n/locales/<locale>", so an app ships only the one its
// reader uses (the web app loads it before rendering; see apps/web/src/lib/i18n.ts).

export type { EnglishMessages, Messages } from "./messages.js";
export * from "./translate.js";
export * from "./accept-language.js";
