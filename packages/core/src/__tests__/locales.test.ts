import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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

  it("has every message the apps ask for by its whole key", () => {
    const root = join(import.meta.dirname, "../../../..");
    const sources = ["apps", "packages"].flatMap((kind) => readdirSync(join(root, kind)).map((name) => join(root, kind, name, "src")));
    const files = sources.flatMap((dir) => {
      try {
        return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx")).map((file) => join(dir, file));
      } catch {
        return []; // A package without a src.
      }
    });
    expect(files.length).toBeGreaterThan(100);
    const known = new Set(keys(en));
    const missing = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/\bt\("(\w+(?:\.[\w-]+)+)"/g)].map((match) => match[1]!).filter((key) => !known.has(key) && !known.has(`${key}_other`)).map((key) => `${key} (${file.slice(root.length + 1)})`),
    );
    expect(missing).toEqual([]);
  });
});
