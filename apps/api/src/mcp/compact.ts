/** Fields an agent has no use for: signed picture and file addresses, which expire, and look-only values. */
const DROPPED = new Set(["imageUrl", "avatarUrl", "pictureUrl", "logoUrl", "color", "translations"]);

/** Something answered exactly as it is (issue #860): a slide's elements, whose colours and zeros count. */
export class Exact {
  constructor(readonly value: unknown) {}
}

/**
 * What a service answers, made small for an agent (issue #751): empty,
 * null and false fields left out, and the ones in DROPPED. Every other field
 * stays as the app gets it, so a tool never says less than the app shows.
 */
export function compact(value: unknown): unknown {
  if (value instanceof Exact) return value.value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(compact).filter((one) => one !== undefined);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(value)) {
      if (DROPPED.has(key)) continue;
      const kept = compact(field);
      if (kept === undefined || kept === null || kept === false || kept === "") continue;
      if (Array.isArray(kept) && kept.length === 0) continue;
      if (typeof kept === "object" && !Array.isArray(kept) && Object.keys(kept).length === 0) continue;
      out[key] = kept;
    }
    return out;
  }
  return value;
}
