import "i18next";
import type { EnglishMessages } from "@oneverse/core";

// Every text is checked when the types are (issue #915): t() takes only a key
// that's in the locale files, with the {{names}} its English words hold. Each
// app and package includes this file in its tsconfig.json.
declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: EnglishMessages };
  }
}
