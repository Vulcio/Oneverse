export { allOf, childOf, elementsOf, readXml as readOdf, wordsIn, type XmlNode as OdpNode } from "./office-xml.js";

// Values -------------------------------------------------------------------

const UNITS: Record<string, number> = { cm: 360000, mm: 36000, in: 914400, inch: 914400, pt: 12700, pc: 152400, px: 9525 };

/** A length ("1.2cm") in EMU, a .pptx's unit; undefined for anything else. */
export function lengthOf(value: string | undefined): number | undefined {
  const [, number, unit] = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(value ?? "") ?? [];
  const each = UNITS[unit?.toLowerCase() ?? ""];
  if (number === undefined || (each === undefined && Number(number) !== 0)) return undefined;
  // Far past any slide: kept to what a .pptx may say.
  return Math.max(-2e9, Math.min(2e9, Math.round(Number(number) * (each ?? 0))));
}

/** A percentage ("45%") as a share; undefined for anything else. */
export function shareOf(value: string | undefined): number | undefined {
  const [, number] = /^\s*(-?[\d.]+)%\s*$/.exec(value ?? "") ?? [];
  return number === undefined || !Number.isFinite(Number(number)) ? undefined : Number(number) / 100;
}

/** A colour ("#1f3a5f") as RRGGBB; undefined for anything else. */
export const colorOf = (value: string | undefined): string | undefined => /^\s*#([0-9a-f]{6})\s*$/i.exec(value ?? "")?.[1]?.toLowerCase();

/** An angle in degrees: with its unit, or in tenths of one as OpenOffice wrote them. */
export function degreesOf(value: string | undefined): number {
  const [, number, unit] = /^\s*(-?[\d.]+)\s*(deg|rad|grad)?\s*$/.exec(value ?? "") ?? [];
  const said = Number(number ?? 0) || 0;
  return unit === "deg" ? said : unit === "rad" ? (said * 180) / Math.PI : unit === "grad" ? said * 0.9 : said / 10;
}

/** A time ("0.5s", "250ms", "PT4S") in milliseconds; undefined for one that isn't a length of time ("indefinite", "next"). */
export function millisecondsOf(value: string | undefined): number | undefined {
  const plain = /^\s*([\d.]+)\s*(ms|s|min|h)?\s*$/.exec(value ?? "");
  if (plain) return Math.round(Number(plain[1]) * { ms: 1, s: 1000, min: 60_000, h: 3_600_000 }[(plain[2] ?? "s") as "s"]) || 0;
  const long = /^P(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/.exec(value ?? "");
  if (!long || value === "P") return undefined;
  const [days, hours, minutes, seconds] = long.slice(1).map((part) => Number(part ?? 0) || 0) as [number, number, number, number];
  return Math.round((((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000);
}
