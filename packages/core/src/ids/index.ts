import { customAlphabet } from "nanoid";

// Unambiguous alphabet (no 0/O/1/I/l) for IDs that may be read aloud or transcribed.
const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
const nano = customAlphabet(alphabet, 16);

/**
 * Generates a stable, prefixed ID for a SongDocument/ArrangementDocument node.
 *
 * These IDs are generated once at creation and must never be regenerated on
 * save — they are referenced by arrangement overrides, notes, ink
 * annotations, rhythm maps, and diffs. See docs/song-document-v2.md and
 * docs/arrangement-document-v2.md.
 */
export function generateId(prefix: IdPrefix): string {
  return `${prefix}${nano()}`;
}

export const ID_PREFIXES = {
  section: "sec_",
  line: "line_",
  segment: "seg_",
  chord: "chd_",
  flowItem: "fi_",
  arrangementItem: "ai_",
  insertedLine: "ins_line_",
  insertedSegment: "ins_seg_",
  insertedChord: "ins_chd_",
  /** A deck's slide and a slide's element (Oneverse Slides, issue #646). */
  slide: "sld_",
  slideElement: "el_",
  /** Elements of a slide that are chosen and moved as one (issue #648). */
  slideGroup: "grp_",
  /** A named run of a deck's slides (issue #690). */
  deckSection: "dsec_",
  /** A deck's own layout, a PowerPoint's slide layout (issue #720). */
  deckLayout: "dlay_",
  /** An element's animation on a slide (issue #652). */
  deckAnimation: "anm_",
  /** A quiz's question and a question's choice (issue #649). */
  quizQuestion: "qst_",
  quizChoice: "qch_",
} as const;

export type IdPrefix = (typeof ID_PREFIXES)[keyof typeof ID_PREFIXES];
