/** The user documentation (apps/docs), published in English (at the root) and French (under /fr/). */
export const DOCS_URL = "https://docs.oneverse.top";

/** A named docs page (`sonic`, `sonic#docker`), in their language. */
export function docsPageUrl(page: string, language: string): string {
  const [slug, anchor] = page.split("#");
  return `${DOCS_URL}${language.startsWith("fr") ? "/fr" : ""}/${slug}/${anchor ? `#${anchor}` : ""}`;
}
