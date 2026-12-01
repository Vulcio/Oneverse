/**
 * What the tuner's page shows of a reading (issue #3): how far off, as it's
 * written, and how it's coloured - in tune, near, or far (more than 30 cents).
 */

/** How far off a reading is, for its colour. */
export type TunerTone = "inTune" | "near" | "far";

export interface TunerReadout {
  inTune: boolean;
  /** Cents off, held within ±50 (0 with no reading). */
  cents: number;
  /** "+3.2", "-12": signed, to a tenth or whole cents; "" with no reading. */
  centsText: string;
  tone: TunerTone;
}

/** More than this far off is "far". */
const FAR_CENTS = 30;

export function tunerReadout(reading: { cents: number; live: boolean } | null, { inTuneCents, precision }: { inTuneCents: number; precision: "tenth" | "whole" }): TunerReadout {
  const inTune = !!reading?.live && Math.abs(reading.cents) < inTuneCents;
  const cents = reading ? Math.max(-50, Math.min(50, reading.cents)) : 0;
  const centsText = reading ? `${cents > 0 ? "+" : ""}${precision === "whole" ? Math.round(cents) : cents.toFixed(1)}` : "";
  const tone: TunerTone = inTune ? "inTune" : Math.abs(cents) > FAR_CENTS ? "far" : "near";
  return { inTune, cents, centsText, tone };
}

/** Keys (0 = C) whose temperament is named in flats. */
const FLAT_KEYS = new Set([1, 3, 5, 8, 10]);

/** Notes are named in flats when the temperament's key is a flat one, or the tuning has flat strings ("Eb4"). */
export function tunerFlats(tonic: number, strings: readonly string[] | null | undefined): boolean {
  return FLAT_KEYS.has(tonic) || !!strings?.some((name) => /b\d/.test(name));
}

/** A string's note without its octave: "Eb4" → "Eb". */
export function stringLetter(name: string): string {
  return name.replace(/-?\d+$/, "");
}

/** The tunings to pick from: the instrument's, and the one tuned to when it's not among them (a player's own). */
export function tuningChoices<T extends { id: string }>(tunings: readonly T[], current: T): T[] {
  return tunings.some((item) => item.id === current.id) ? [...tunings] : [...tunings, current];
}
