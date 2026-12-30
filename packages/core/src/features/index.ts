import { z } from "zod";

/**
 * Features not ready for everyone yet: each opens to global admins first, then
 * to everyone when an admin says so (Admin > Features), or with
 * FEATURES_FOR_EVERYONE. A feature leaves this list once it's for everyone
 * for good; a new one comes in for admins.
 */
export const FEATURES = {
  /** Oneverse Slides (issue #646): decks of slides, their app and decks in sets. */
  slides: { audience: "admins" },
  /** Quizzes and polls in Oneverse Slides (issue #649): quizzes, their editor, and Quiz slides in decks. */
  quizzes: { audience: "admins" },
  /** Exporting a set (issue #34): a PDF to print or send, and ChordPro files. */
  setExport: { audience: "admins" },
  /** Bars and beats (issue #238): the bars row and the Grid view in Practice and Live, and the Editor's Bars mode, bar lines and beats - for admins while they're reworked. */
  gridView: { audience: "admins" },
  /** The backing band (issue #741): a pad and a bass playing a song's chords with the metronome in Practice - for admins while it's built. */
  backingBand: { audience: "admins" },
  /** Sheet music (issue #1043): a song's MusicXML file shown as a view in Practice and Live - for admins while it's built. */
  sheetMusic: { audience: "admins" },
  /** Sets' public links (issues #818, #933): making one; whoever has a link opens it. */
  phones: { audience: "admins" },
} as const satisfies Record<string, { audience: FeatureAudience }>;

export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];
/** Who has a feature: everyone, or only the server's global admins. */
export const FEATURE_AUDIENCES = ["everyone", "admins"] as const;
export type FeatureAudience = (typeof FEATURE_AUDIENCES)[number];

/** PUT /admin/features: each feature's audience; left out keeps it, null goes back to FEATURES_FOR_EVERYONE, then admins only. */
export const SaveFeatureSettingsSchema = z.strictObject(Object.fromEntries(FEATURE_KEYS.map((key) => [key, z.enum(FEATURE_AUDIENCES).nullable().optional()])) as Record<FeatureKey, z.ZodOptional<z.ZodNullable<z.ZodEnum<{ everyone: "everyone"; admins: "admins" }>>>>);
export type SaveFeatureSettingsRequest = z.input<typeof SaveFeatureSettingsSchema>;

/** Admin > Features: each feature's audience and where it comes from. */
export interface FeatureSettingsSummary {
  features: { key: FeatureKey; audience: FeatureAudience; source: "database" | "env" | "default" }[];
  env: "FEATURES_FOR_EVERYONE";
}
