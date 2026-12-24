import type en from "./locales/en.js";

/** The same texts, each any words: what another language's file must hold. */
type Translated<T> = T extends string ? string : { readonly [K in keyof T]: Translated<T[K]> };

/** English with its exact words, which i18next's types read the `{{names}}` from (`packages/ui/src/i18next.d.ts`). */
export type EnglishMessages = typeof en;

/** A language's messages; English is the key set every language matches. */
export type Messages = Translated<EnglishMessages>;
