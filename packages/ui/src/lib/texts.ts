import type { TFunction } from "i18next";
import type { EnglishMessages } from "@oneverse/core";

type Groups<T, Path extends string = ""> = {
  [K in keyof T & string]: T[K] extends string | readonly unknown[] ? never : `${Path}${K}` | Groups<T[K], `${Path}${K}.`>;
}[keyof T & string];

/** A part of the locale files that holds texts by id, such as "chart.sections". */
export type TextGroup = Groups<EnglishMessages>;

type Plain<T, Path extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? (T[K] extends `${string}{{${string}` ? never : `${Path}${K}`) : T[K] extends readonly unknown[] ? never : Plain<T[K], `${Path}${K}.`>;
}[keyof T & string];

/** The key of a text that needs no values, for a list or a prop that names one: `label: TextKey`. */
export type TextKey = Plain<EnglishMessages>;

/**
 * The text a group of the locale files has for an id only known while the app
 * runs (a section's type, a built-in template's id). With an id the types
 * know, write the key out instead: t(`mode.${mode}`) is checked in full.
 */
export function groupText(t: TFunction, group: TextGroup, id: string | number, values?: Record<string, string | number>): string {
  return (t as unknown as (key: string, values?: Record<string, string | number>) => string)(`${group}.${id}`, values);
}
