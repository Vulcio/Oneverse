import type { AppModeValue, CapoDisplayModeValue, ChartChorusAgainValue, ChartCurrentValue, ChartLookValue, ChartSectionColorsValue, ChordDiagramsValue, ChordNotationValue, ChordRowFontValue, ChordRowNamesValue, ChordRowWeightValue, ControlsLayoutValue, ControlsPositionValue, DiagramPositionValue, DisplayColumnsValue, DisplayFontValue, DisplaySpacingValue, GridBarsPerRowValue, LiveControlValue, LiveViewValue, MetronomeDisplayValue, MetronomeLightUpValue, WordsLabelsValue, WordsLayoutValue, WordsRepeatsValue, WordsSungValue } from "../../constants/index.js";
import type { SecondChordRow } from "../../display/chord-rows.js";
import type { NewNotes, NoteColor, NoteLook, NotePlacement, NoteShow, NoteSize } from "../../notes/index.js";
import type { PdfChart } from "../../pdf-chart/read.js";
import type { ArrangementDocumentV2, ChartPreferences } from "../../schemas/arrangement-document-v2.js";

/** A chart being read by the server (issue #124): waiting, being read (which page), read, or not readable. */
export interface ChartReading {
  state: "waiting" | "reading" | "read" | "failed";
  progress?: { page: number; pages: number } | null;
  result?: (PdfChart & { ocr: boolean }) | null;
}

/** The shape a player chose for a chord of a song (issue #207): theirs only, per instrument and tuning; `frets` as players write it ("320003"). */
export interface ChordShapeChoice {
  instrument: "guitar" | "ukulele" | "piano";
  tuning: string;
  chord: string;
  frets: string;
}

/** A player's own way of reading charts: this chart's preferences, and their settings for every chart. */
export interface ChartViewSettings {
  preferences: ChartPreferences | null;
  chordNotation: ChordNotationValue;
  capoDisplayMode: CapoDisplayModeValue;
  /** How songs read in Live unless chosen for this one (issue #155); left out by an older copy kept offline. */
  liveView?: LiveViewValue;
  /** Chord diagrams beside the chart (issue #207); left out by an older copy kept offline. */
  chordDiagrams?: ChordDiagramsValue;
  /** Chords coloured by family (issue #9); left out by an older copy kept offline. */
  chordColors?: boolean;
  /** Left-handed diagrams and tunings (issue #207); left out by an older copy kept offline. */
  leftHanded?: boolean;
  guitarTuning?: string;
  ukuleleTuning?: string;
  pianoSmooth?: boolean;
  pianoHands?: string;
  pianoNoteNames?: string;
  /** Each mode's display settings (issue #209). Missing from copies kept offline before then. */
  displaySettings?: Partial<Record<AppModeValue, DisplaySettings>>;
  /** What they play, and their places on the set's date (issue #1055): see sheetInstrumentOf(). Left out by an older API or copy. */
  instruments?: string[];
  places?: string[];
}

/** How a player's diagrams are drawn (issue #207 phases 3 and 4): mirrored, in which tunings, and the piano's options. */
export interface DiagramPlayer {
  leftHanded?: boolean;
  guitarTuning?: string;
  ukuleleTuning?: string;
  /** Each chord's inversion nearest the one before (default), or root position. */
  pianoSmooth?: boolean;
  /** "both" hands (default) or "right" only. */
  pianoHands?: string;
  /** Note names on the keys: "card" (default), "all" or "none". */
  pianoNoteNames?: string;
  /** What they play, and in a set their places on its date: the instrument their sheet music is written for (issue #1055). */
  instruments?: string[];
  places?: string[];
}

/** An arrangement of a song, as listed (docs/arrangement-document-v2.md). */
export interface ArrangementSummary {
  id: string;
  songVersionId: string;
  name: string;
  description: string | null;
  /** What the glossary calls its arrangement (issue #557): "String quartet". */
  instrumentation: string | null;
  ownerScope: "USER" | "TEAM" | "GLOBAL";
  teamId: string | null;
  teamName: string | null;
  ownerName: string | null;
  isTeamDefault: boolean;
  /** The song's reference recording it's played along to (issue #346); null: the song's own. */
  linkId: string | null;
  /** The song's multitrack it plays (issue #346); null: the song's own. */
  multitrackId: string | null;
  /** Set when it's one song's own arrangement for one set: that set's id. */
  setlistId: string | null;
  /** The key it's played in, when the song has one. */
  key: string | null;
  transposeSteps: number;
  capo: number | null;
  /** The song changed since the arrangement was last checked against it. */
  needsReview: boolean;
  canEdit: boolean;
  updatedAt: string;
}

export interface ArrangementDetail extends ArrangementSummary {
  document: ArrangementDocumentV2;
  song: { revision: number; key: string | null };
  /** References to the song that no longer match (deleted lines or chords). */
  problems: string[];
}

/** One mode's display settings (issue #209): only what it changes; the rest comes from the account's. */
export interface DisplaySettings {
  textSize?: number;
  /** The chords' own size (issue #225); left out, the same as the lyrics'. */
  chordSize?: number;
  font?: DisplayFontValue;
  spacing?: DisplaySpacingValue;
  columns?: DisplayColumnsValue;
  /** The main row's names (issue #230): a notation, or a diagram on each chord. */
  chordNotation?: ChordRowNamesValue;
  chordColors?: boolean;
  /** The main row's look (issue #230). */
  chordFont?: ChordRowFontValue;
  chordWeight?: ChordRowWeightValue;
  chordColor?: string;
  /** A second row of chords (issue #230). */
  secondRow?: (Partial<SecondChordRow> & { on?: boolean }) | null;
  capoDisplayMode?: CapoDisplayModeValue;
  chordDiagrams?: ChordDiagramsValue;
  /** Where the diagrams sit (issue #212). */
  diagramsPosition?: DiagramPositionValue;
  hideChords?: boolean;
  /** A section sung again straight after, the same way (issue #457): once (×4) or written out. */
  chartRepeats?: WordsRepeatsValue;
  /** How the chart looks (issue #226): a named look and the player's changes to it. */
  chartLook?: ChartLookValue;
  lookSectionColors?: ChartSectionColorsValue;
  lookCurrent?: ChartCurrentValue;
  lookChorusAgain?: ChartChorusAgainValue;
  /** The bars row at the top (issue #238): the chords in bars and beats, following the music. */
  bars?: boolean;
  /** The chord grid's bars a row (issue #408). */
  gridBarsPerRow?: GridBarsPerRowValue;
  /** The sections bar over the Grid and Words views, outside Live (issue #416). */
  structureBar?: boolean;
  /** The Words view (issue #416). */
  wordsSize?: number;
  wordsLayout?: WordsLayoutValue;
  wordsLabels?: WordsLabelsValue;
  wordsRepeats?: WordsRepeatsValue;
  wordsInstrumental?: boolean;
  wordsNext?: boolean;
  wordsSung?: WordsSungValue;
  wordsFill?: boolean;
  wordsChords?: boolean;
  /** The metronome's beat on a song's page (issue #443). */
  metronomeDisplay?: MetronomeDisplayValue;
  metronomeBrightness?: number;
  metronomeLightUp?: MetronomeLightUpValue;
  /** The Drums view (issue #107). */
  drumsWords?: boolean;
  drumsNext?: boolean;
  /** Live's controls (issue #224). */
  controls?: ControlsLayoutValue;
  controlsPosition?: ControlsPositionValue;
  hiddenControls?: LiveControlValue[];
  controlsOpacity?: number;
  /** Notes on the chart (issue #256). */
  notes?: NoteShow;
  /** What a note is on, marked on the chart (issue #263). */
  noteMarks?: boolean;
  /** Someone else's new notes: at once, or on a tap (issue #263). */
  newNotes?: NewNotes;
  /** Where notes go, and how they look (issue #264). */
  notesPlacement?: NotePlacement;
  notesLook?: NoteLook;
  notesSize?: NoteSize;
  notesColor?: NoteColor;
}

/** An instrument an admin added to the list (issue #166): picked by its id. */
export interface CustomInstrument {
  id: string;
  /** In English, and the fallback. */
  label: string;
  /** Per locale, e.g. {"fr": "Nyckelharpa"}. */
  translations: Record<string, string> | null;
}
