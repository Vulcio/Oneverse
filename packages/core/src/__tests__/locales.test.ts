import { describe, expect, it } from "vite-plus/test";
import en from "../i18n/locales/en.js";
import fr from "../i18n/locales/fr.js";

// The web app loads only the reader's language, with no English underneath,
// so every language must have every key English has.
const keys = (messages: object, prefix = ""): string[] =>
  Object.entries(messages).flatMap(([key, value]) =>
    value && typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

describe("locales", () => {
  it("French has exactly English's keys", () => {
    const [english, french] = [new Set(keys(en)), new Set(keys(fr))];
    expect([...english].filter((key) => !french.has(key))).toEqual([]);
    expect([...french].filter((key) => !english.has(key))).toEqual([]);
  });

  // The types check what's given to a text against its English words (packages/ui/src/i18next.d.ts), not the French.
  it("French names only values its English text is given", () => {
    const values = (text: unknown) => new Set([...String(text).matchAll(/\{\{\s*([\w.]+)/g)].map((match) => match[1]!));
    const texts = (messages: object, prefix = ""): [string, unknown][] =>
      Object.entries(messages).flatMap(([key, value]) => (value && typeof value === "object" ? texts(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value] as [string, unknown]]));
    const english = new Map(texts(en));
    const unknown = texts(fr).flatMap(([key, text]) => {
      // A plural is always given its count, whether or not its English words say it.
      const given = values(english.get(key)).union(new Set(/_(one|other)$/.test(key) ? ["count"] : []));
      return [...values(text).difference(given)].map((name) => `${key}: {{${name}}}`);
    });
    expect(unknown).toEqual([]);
  });
});
