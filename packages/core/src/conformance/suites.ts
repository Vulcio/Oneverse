import { chordShapes, chordTones, shapeText } from "../chords/shapes.js";
import { pianoVoicings, songVoicings, voicingText } from "../chords/piano.js";
import { effectiveDisplaySettings, mergeDisplaySettings } from "../display/settings.js";
import { chordRowLabel, chordRowShowsShapes } from "../display/chord-rows.js";
import { prettyChord } from "../display/accidentals.js";
import { chartEdgeChords, degreeChord, transitionDegrees, transitionProgressions } from "../chords/transitions.js";
import { checkChartChords } from "../chords/context.js";
import { findProgression, parseProgressionQuery, progressionDegree, progressionGrams, progressionSimilarity, songProgressions } from "../chords/progressions.js";
import { chordBassOptions, chordFamily, diatonicChords, formatChord, keyUsesFlats, nashvilleChord, parseChord, romanChord, sameChord, simplifyChord, transposeChord } from "../chords/chord.js";
import { formatKey, parseKey, semitonesBetween, transposeKey } from "../music-keys/transpose.js";
import { parseArrangementDocumentV2, findArrangementProblems } from "../schemas/arrangement-document-v2.js";
import { chordPositionProblem } from "../schemas/song-document-v2.js";
import { arrangementFromChart, mapChartIds, remapArrangement } from "../song-document/fold.js";
import type { SectionType } from "../constants/index.js";
import { isPlainLabel, passName, sectionNumbers, withoutPlainLabels } from "../song-document/section-names.js";
import { chartChords, chartSeconds, renderChart, sectionChords } from "../song-document/render.js";
import { barAt, barBeatPlaces, barLyrics, barSeconds, beatPlaceRange, chartBars, lineAtPosition, positionAtSeconds, recordingBeatPosition, recordingSecondsAt, scrollStops, secondsAtPosition, type ChartBar } from "../song-document/bars.js";
import { barLinesFromRhythm, rhythmFromBarLines, suggestedBarLines } from "../song-document/bar-lines.js";
import { editableRhythm, insertRhythmBar, keepPlacedBeats, moveRhythmChord, placeRhythmBeat, removeRhythmBar, setRhythmBarBeats } from "../song-document/rhythm-edit.js";
import { copyRhythmPlacement, matchingSections, moveChordInRhythm, nudgeChordInRhythm, pinRhythmChord, setRhythmBarCount } from "../song-document/rhythm-moves.js";
import { followChords, uniquePass, wordDiff } from "../song-document/pass.js";
import type { SectionInstance } from "../schemas/song-document-v2.js";
import { structureOf } from "../song-document/structure.js";
import { flowToChordPro, lineToInlineText, readSongDocument, sectionsFromText, songDocumentFromSections, songDocumentFromText, songFromText, songToChordPro } from "../song-document/text.js";
import { findRepeats, linkRepeats } from "../song-document/repeats.js";
import { sectionHeading } from "../chordpro/section-labels.js";
import { grooveBar } from "../grooves/index.js";
import { arrangeBacking } from "../backing/index.js";
import { beatAt, changeMetronome, clicksBetween, defaultBeats, metronomeForSong, normalizeMetronome, tapTempo } from "../metronome/index.js";
import { applyLayersCommand, applyStageCommand, clockOffset, readSyncLayers, screenLayers, deviceTime, metronomePositionAt, stemsPositionAt } from "../sync/index.js";
import { cuesFromSections } from "../recording/cues.js";
import { readRecordingChords, type RecordingChord } from "../recording/chords.js";
import { cuesFromChords, downbeatShift, recordingBars, recordingChordSymbol, recordingSteps } from "../recording/chord-bars.js";
import { clickGrid, shiftRecordingBeat } from "../recording/click-grid.js";
import { applyLiveOp, cueItem, cueTarget, liveSessionAt, mayCue, mayPresent, mayRoute } from "../live/index.js";
import { formatTimer, orderScreenSets, pickDaySet, timerColors, lyricSlides, lyricSlideLines, screenChordLabel, screenAutoTextSize, screenSectionKind, screenTextEffects, screenShowsChart, screenWidgetShows, screenSectionText, ScreenSectionStyleSchema, slideAtPosition, sungAtPosition, textSlides, passageSlides, slideKey, normalizeScreenCode, screenCodeFromQr, composeScreenTheme, filterScreenTemplates, placeScreenWidget, readScreenEffects, readScreenTemplate, readScreenTimer, resolveScreenTheme, screenBaseColor, splitScreenTheme, screenWidgetLayer, SCREEN_LAYOUT_PRESETS, SCREEN_THEME_TEMPLATES, ScreenWidgetSchema, screenQrPayload, screenSlideCount, screenThemeContrast, sectionEnergy, readIsf, readIsfValues, readScreenReport, screenTier, shaderControlValue, advanceShaderClock, reactionLevel } from "../screens/index.js";
import { captionsAt, readCaptions } from "../slides/captions.js";
import { playedAudio, type VideoTracks } from "../slides/video-tracks.js";
import { deckColor, deckFileIds, deckListMarkers, deckSlideLines, deckSlideName, deckSlides, readDeckDocument, type DeckParagraph } from "../slides/index.js";
import { readSheetMusic } from "../sheet-music/read.js";
import { sheetFollower, sheetSections, sheetStretches, type RecordingBeat } from "../sheet-music/follow.js";
import { loopStretches, sheetClock, sheetLoop, sheetNotes, type SheetLoop } from "../sheet-music/play.js";
import { fitVoices, sheetInstrumentOf, writeSheetMusic, type SheetChoice } from "../sheet-music/arrange.js";
import { lineAfter, rowAhead, rowTurned, sheetRows } from "../sheet-music/pages.js";
import { sheetMusicChart } from "../sheet-music/chart.js";
import { songWithSheetBars } from "../sheet-music/bars.js";
import { chartWithLyrics } from "../sheet-music/lyrics.js";
import { CHORUS_REPEATED, HELD_OVER, HYMN, HYMN_PASSES, TIED, TWO_VOICES, VERSES_AND_CHORUS, pass, signs } from "./sheets.js";
import { rankSongbookHits, songbookReferences } from "../songbook-references/index.js";
import { readCatalogLinks } from "../songbook-catalog-format/index.js";
import { findBibleBook } from "../scriptures/books.js";
import { formatBibleReference, parseBibleReferences, type BibleReference } from "../scriptures/references.js";
import { defaultPassageBooks, suggestPassages } from "../scriptures/suggest.js";
import { lyricsLines, lyricsSearchText, matchLyrics, parseLyricsQuery } from "../search-text/lyrics.js";
import { CreateSongVersionSchema, UpdateSongVersionSchema } from "../requests/songs.js";
import { AddSetlistItemSchema, CreateSetlistSchema } from "../requests/sets.js";
import { UpdateUserSchema } from "../requests/accounts.js";
import { checkRequest } from "../requests/messages.js";
import { AnswerEventDateSchema, CreateAwaySchema, CreateTeamEventSchema } from "../requests/events.js";
import { calendarFeed } from "../calendar/ical.js";
import { isPushEndpoint, notificationEmail, notificationPush, notificationPreferences, notificationUrl, quietHoursEnd, notificationText, withNotificationChanges, type NotificationData, type NotificationKind } from "../notifications/index.js";
import enMessages from "../i18n/locales/en.js";
import frMessages from "../i18n/locales/fr.js";
import { type AssignmentStatus, type EventPart, coversPart, teamsClash, withTeamsClash, missingRequired, leadPart, leadingWaits, peopleOn, peopleWithoutPlace, teamFull, peopleShort, teamOnDate, emptyPlaces, placeAskOrder, placeAsking, emptyPlacesListDue, eventTeamProblem, teamsFromNeeds, withAsks, volunteerOptions, partCoverage, signedUpPeople, swapCandidates, wishOptions, setLeaders, setLeadingKeys, setRight, setEditors, needsFromParts, partsFromNeeds, dayBeforeReminderDue, deadlineReminderDue, effectiveAnswer, eventDates, rehearsalDates, setListing, isPastDate, localDate, zonedInstant, canMoveDate } from "../calendar/index.js";
import { notePasses, notePresetOf, resolveNoteAnchor, shownNotes } from "../notes/index.js";
import { CreateNoteSchema, UpdateNoteSchema } from "../requests/notes.js";
import type { z } from "zod";
import type { StemPart } from "../stems/index.js";
import { readWaveform, waveformPeakBetween, waveformSlices } from "../waveform/index.js";
import { defaultPlaybackSource, filesForSource, playbackSourcesOf, resolvePlaybackSource, type PlaybackSource } from "../playback/index.js";

/** A song with its own chart, as it was before its sheet music came. */
const OWN_CHART: Parameters<typeof songWithSheetBars>[0] = {
  defaults: { key: "G", timeSignature: { numerator: 3, denominator: 4 } },
  sections: [
    {
      id: "s1",
      type: "verse",
      showLabel: true,
      lines: [
        { id: "l1", kind: "lyric", text: "Morning light comes round,", chords: [{ id: "c1", at: 0, raw: "G" }, { id: "c2", at: 14, raw: "D/F#" }, { id: "c3", at: 20, raw: "Em" }] },
        { id: "l2", kind: "lyric", text: "Birds sing out.", chords: [{ id: "c4", at: 0, raw: "C" }] },
      ],
    },
    { id: "s2", type: "chorus", showLabel: true, lines: [{ id: "l3", kind: "lyric", text: "Ring the bells again,", chords: [{ id: "c5", at: 5, raw: "G" }, { id: "c6", at: 15, raw: "D" }, { id: "c7", at: 16, raw: "G" }] }] },
    { id: "s3", type: "bridge", showLabel: true, lines: [{ id: "l4", kind: "lyric", text: "Nobody printed this one", chords: [{ id: "c8", at: 0, raw: "C" }] }] },
  ],
};

/** A chart as sheetMusicChart writes it: words cut and joined as on the sheet, a capital missing, an interlude. */
const SHEET_CHART = "Verse 1\n[|][G] [|][C]\n[|][G]O nuit, aude[D]là des jours l'é[|][C]toile [G]veille, [D]\n\nChorus\n[|][C]Chantez, chan[D]tez en[|][G]core! [|] [|]\n\nVerse 2\n[|][G]O jour, tu re[D]viens sur nous le [|][C]coeur s'é[G]veille.\n\nChorus";

/**
 * The shared test cases (issue #170): what @oneverse/core does, by area,
 * each function with the arguments it's tried with. The answers aren't
 * written here - they're this implementation's, written out by
 * `pnpm --filter @oneverse/core conformance` to conformance/*.json, so a
 * change that alters one shows in the diff, for review. Add a case where
 * the behaviour matters to every client (the web app and the native apps,
 * #165): the song format, chords, the timeline, what the API accepts.
 */

/** A section of a chart for the chord checks: each line's chords, one per word. */
function conformanceSection(id: string, type: string, lines: string[]) {
  return {
    id,
    type,
    lines: lines.map((chords, index) => {
      const raws = chords.split(" ");
      return { id: `${id}_l${index}`, text: raws.map(() => "word").join(" "), chords: raws.map((raw, at) => ({ id: `${id}_l${index}_c${at}`, raw, at: at * 5 })) };
    }),
  };
}

export interface ConformanceFunction {
  about: string;
  params: string[];
  // The arguments come from JSON: each function reads its own.
  // oxlint-disable-next-line no-explicit-any
  run: (...args: any[]) => unknown;
  cases: { name: string; args: unknown[] }[];
}

export interface ConformanceArea {
  area: string;
  about: string;
  functions: Record<string, ConformanceFunction>;
}

// --- Playback (issue #366): a song's audio files.
type PlaybackFileCase = { type: string; stemPart: StemPart | null; filename: string; createdAt: string; multitrackId?: string | null; origin?: "UPLOADED" | "SEPARATED" | "RECORDED" };
const PLAYBACK_MASTER: PlaybackFileCase = { type: "AUDIO", stemPart: null, filename: "Master.opus", createdAt: "2026-01-01T00:00:00Z", origin: "UPLOADED" };
const PLAYBACK_STEMS: PlaybackFileCase[] = [
  { type: "AUDIO", stemPart: "DRUMS", filename: "Drums.opus", createdAt: "2026-01-02T00:00:00Z", origin: "SEPARATED" },
  { type: "AUDIO", stemPart: "BASS", filename: "Bass.opus", createdAt: "2026-01-02T00:00:00Z", origin: "SEPARATED" },
];
const PLAYBACK_TAKE: PlaybackFileCase = { type: "AUDIO", stemPart: "VOCALS", filename: "Ana - Vocals.webm", createdAt: "2026-01-03T00:00:00Z", origin: "RECORDED" };

/** Four lines of music, 100 pixels each. */
const LINES = [0, 100, 200, 300].map((top) => ({ top, bottom: top + 100 }));

// --- A deck (Oneverse Slides, issue #646).
const DECK = {
  $schema: "deck-document/v1",
  revision: 4,
  slides: [
    { id: "sld_welcome", name: "Welcome", background: { color: "#13213c", file: "f_photo", kind: "picture" }, notes: "Welcome newcomers" },
    {
      id: "sld_agenda",
      background: { color: "brand:primary" },
      elements: [
        { id: "el_body", kind: "text", x: 100, y: 400, w: 1700, h: 400, paragraphs: [{ runs: [{ text: "Youth night " }, { text: "Friday", bold: true }] }, { runs: [{ text: "Carols\nby candlelight" }], list: "bullet" }] },
        { id: "el_title", kind: "text", x: 100, y: 80, w: 1700, h: 200, size: 96, paragraphs: [{ runs: [{ text: "Coming  up" }], align: "center" }] },
        { id: "el_logo", kind: "picture", x: 1700, y: 900, w: 160, h: 120, file: "f_logo" },
      ],
    },
    { id: "sld_hidden", hidden: true, background: { color: "#000000", file: "f_photo", kind: "picture" } },
  ],
};

// --- A song and an arrangement of it, the documents most cases use.

const SONG = {
  $schema: "song-document/v2",
  revision: 3,
  defaults: { key: "G", tempo: 72, timeSignature: { numerator: 4, denominator: 4 }, durationSeconds: 180 },
  sections: [
    {
      id: "sec_verse",
      type: "verse",
      label: null,
      showLabel: true,
      lines: [
        {
          id: "line_v1",
          kind: "lyric",
          text: "Amazing grace how sweet the sound",
          chords: [
            { id: "chd_v1", at: 0, raw: "G" },
            { id: "chd_v2", at: 18, raw: "G7" },
            { id: "chd_v3", at: 28, raw: "C" },
          ],
        },
        { id: "line_v2", kind: "note", text: "softly", chords: [] },
        {
          id: "line_v3",
          kind: "lyric",
          text: "That saved a wretch like me",
          chords: [
            { id: "chd_v4", at: 0, raw: "D/F#" },
            { id: "chd_v5", at: 20, raw: "Em7" },
          ],
        },
      ],
    },
    {
      id: "sec_chorus",
      type: "chorus",
      label: null,
      showLabel: true,
      lines: [
        {
          id: "line_c1",
          kind: "lyric",
          text: "I once was lost but now am found",
          chords: [
            { id: "chd_c1", at: 2, raw: "C" },
            { id: "chd_c2", at: 17, raw: "Dsus4" },
            { id: "chd_c3", at: 26, raw: "Bm7b5" },
          ],
        },
      ],
    },
  ],
  flow: [
    { id: "fi_verse", sectionId: "sec_verse" },
    { id: "fi_chorus", sectionId: "sec_chorus" },
    { id: "fi_chorus2", sectionId: "sec_chorus", label: "Chorus 2", keyChange: { steps: 2, key: "A" } },
  ],
};

const ARRANGEMENT = {
  $schema: "arrangement-document/v2",
  songVersionId: "song_1",
  songRevision: 3,
  defaults: { transposeSteps: -2, capo: 3 },
  items: [
    {
      id: "ai_1",
      sectionId: "sec_verse",
      overrides: [
        { type: "chord", chordId: "chd_v3", raw: "Cadd9" },
        { type: "hide_line", lineId: "line_v2" },
      ],
    },
    { id: "ai_2", sectionId: "sec_chorus", note: "all in", overrides: [{ type: "hide_chord", chordId: "chd_c3" }] },
    {
      id: "ai_3",
      sectionId: "sec_verse",
      label: "Verse 2",
      overrides: [
        { type: "lyric", lineId: "line_v1", text: "Twas grace that taught my heart to fear" },
        { type: "insert_line", afterLineId: "line_v3", line: { id: "ins_line_1", kind: "lyric", text: "Tag", chords: [{ id: "ins_chd_1", at: 0, raw: "G" }] } },
        { type: "chord", chordId: "chd_gone", raw: "A" },
      ],
    },
  ],
};

/** The song with passes of its own (issue #205): the verse's last line again, a chorus with its own words and chords, a pass a tone up, and references that are gone. */
const SONG_WITH_PASSES = {
  ...SONG,
  flow: [
    { id: "fi_verse", sectionId: "sec_verse" },
    {
      id: "fi_chorus",
      sectionId: "sec_chorus",
      chords: [
        { chordId: "chd_c1", raw: "Am" },
        { chordId: "chd_c3", raw: null },
      ],
      lyrics: [{ lineId: "line_c1", text: "I once was blind but now I see" }],
    },
    { id: "fi_verse_end", sectionId: "sec_verse", hiddenLines: ["line_v1", "line_v2"] },
    { id: "fi_chorus_up", sectionId: "sec_chorus", transpose: 2 },
    { id: "fi_missing", sectionId: "sec_verse", hiddenLines: ["line_gone"], lyrics: [{ lineId: "line_gone2", text: "x" }], chords: [{ chordId: "chd_gone", raw: "E" }] },
  ],
};

/** A song whose chorus is written out again: the same, a tone up, with one chord different, and its end. */
const REPEATS = {
  $schema: "song-document/v2",
  revision: 1,
  defaults: { key: "G" },
  sections: [
    { id: "sec_v", type: "verse", label: null, lines: [{ id: "l_v1", kind: "lyric", text: "Morning has broken", chords: [{ id: "c_v1", at: 0, raw: "G" }] }] },
    {
      id: "sec_c1",
      type: "chorus",
      label: null,
      lines: [
        { id: "l_c1a", kind: "lyric", text: "Holy, holy", chords: [{ id: "c_c1a", at: 0, raw: "G" }, { id: "c_c1b", at: 7, raw: "D" }] },
        { id: "l_c1b", kind: "lyric", text: "Lord God almighty", chords: [{ id: "c_c1c", at: 0, raw: "Em" }, { id: "c_c1d", at: 9, raw: "C" }] },
        { id: "l_c1c", kind: "lyric", text: "Early in the morning", chords: [{ id: "c_c1e", at: 0, raw: "G" }, { id: "c_c1f", at: 13, raw: "D" }] },
      ],
    },
    {
      id: "sec_c2",
      type: "chorus",
      label: "Chorus 2",
      lines: [
        { id: "l_c2a", kind: "lyric", text: "Holy, holy", chords: [{ id: "c_c2a", at: 0, raw: "G" }, { id: "c_c2b", at: 7, raw: "D" }] },
        { id: "l_c2b", kind: "lyric", text: "Lord God almighty", chords: [{ id: "c_c2c", at: 0, raw: "Em" }, { id: "c_c2d", at: 9, raw: "Am" }] },
        { id: "l_c2c", kind: "lyric", text: "Early in the morning", chords: [{ id: "c_c2e", at: 0, raw: "G" }, { id: "c_c2f", at: 13, raw: "D" }] },
      ],
    },
    {
      id: "sec_c3",
      type: "chorus",
      label: "Last chorus",
      lines: [
        { id: "l_c3a", kind: "lyric", text: "Holy, holy", chords: [{ id: "c_c3a", at: 0, raw: "A" }, { id: "c_c3b", at: 7, raw: "E" }] },
        { id: "l_c3b", kind: "lyric", text: "Lord God almighty", chords: [{ id: "c_c3c", at: 0, raw: "F#m" }, { id: "c_c3d", at: 9, raw: "D" }] },
        { id: "l_c3c", kind: "lyric", text: "Early in the morning", chords: [{ id: "c_c3e", at: 0, raw: "A" }, { id: "c_c3f", at: 13, raw: "E" }] },
      ],
    },
    {
      id: "sec_tag",
      type: "tag",
      label: null,
      lines: [
        { id: "l_t1", kind: "lyric", text: "Lord God almighty", chords: [{ id: "c_t1", at: 0, raw: "Em" }, { id: "c_t2", at: 9, raw: "C" }] },
        { id: "l_t2", kind: "lyric", text: "Early in the morning", chords: [{ id: "c_t3", at: 0, raw: "G" }, { id: "c_t4", at: 13, raw: "D" }] },
      ],
    },
    {
      id: "sec_c4",
      type: "chorus",
      label: null,
      lines: [
        { id: "l_c4a", kind: "lyric", text: "Holy, holy", chords: [{ id: "c_c4a", at: 0, raw: "G" }, { id: "c_c4b", at: 7, raw: "D" }] },
        { id: "l_c4b", kind: "lyric", text: "Lord God almighty", chords: [{ id: "c_c4c", at: 0, raw: "Em" }, { id: "c_c4d", at: 9, raw: "C" }] },
        { id: "l_c4c", kind: "lyric", text: "Early in the morning", chords: [{ id: "c_c4e", at: 0, raw: "G" }, { id: "c_c4f", at: 13, raw: "D" }] },
      ],
    },
  ],
  flow: [
    { id: "f1", sectionId: "sec_v" },
    { id: "f2", sectionId: "sec_c1" },
    { id: "f3", sectionId: "sec_c2", note: "softer" },
    { id: "f4", sectionId: "sec_c3" },
    { id: "f5", sectionId: "sec_tag" },
    { id: "f6", sectionId: "sec_c4" },
  ],
};

/** A song with bars of its own (issue #238): an intro of chords alone, a verse with a rhythm (a change on beat 3, a bar carrying it on), a chorus in 3/4. */
const BARS_SONG = {
  $schema: "song-document/v2",
  revision: 1,
  defaults: { key: "D", tempo: 120, timeSignature: { numerator: 4, denominator: 4 } },
  sections: [
    { id: "sec_intro", type: "intro", label: null, showLabel: true, lines: [{ id: "line_i1", kind: "lyric", text: "", chords: [{ id: "chd_i1", at: 0, raw: "D" }, { id: "chd_i2", at: 0, raw: "G" }] }] },
    {
      id: "sec_verse",
      type: "verse",
      label: null,
      showLabel: true,
      lines: [{ id: "line_v1", kind: "lyric", text: "Every song is like gold", chords: [{ id: "chd_v1", at: 0, raw: "D" }, { id: "chd_v2", at: 14, raw: "A" }, { id: "chd_v3", at: 19, raw: "Bm" }] }],
      rhythm: {
        beatsPerBar: null,
        bars: [
          { chords: [{ chordId: "chd_v1", beat: 1 }, { chordId: "chd_v2", beat: 3 }], lyricAnchor: { lineId: "line_v1", at: 0 } },
          { chords: [] },
          { chords: [{ chordId: "chd_v3", beat: 1 }] },
        ],
      },
    },
    { id: "sec_chorus", type: "chorus", label: null, showLabel: true, lines: [{ id: "line_c1", kind: "lyric", text: "Torn up town", chords: [{ id: "chd_c1", at: 0, raw: "G" }] }] },
  ],
  flow: [
    { id: "p_intro", sectionId: "sec_intro" },
    { id: "p_verse", sectionId: "sec_verse" },
    { id: "p_chorus", sectionId: "sec_chorus", timeSignature: { numerator: 3, denominator: 4 } },
  ],
};

/** A verse to place bar lines in (issue #238): four chords over a sung line, then a line of chords alone. */
/** BARS_SONG with a pickup before its verse and a 2-beat bar in it, placed in the chord grid. */
const ODD_BARS_SONG = {
  ...BARS_SONG,
  sections: BARS_SONG.sections.map((section) =>
    section.id === "sec_verse"
      ? {
          ...section,
          rhythm: {
            beatsPerBar: null,
            bars: [
              { chords: [], beats: 1 },
              { chords: [{ chordId: "chd_v1", beat: 1 }, { chordId: "chd_v2", beat: 2.5 }], lyricAnchor: { lineId: "line_v1", at: 0 } },
              { chords: [], beats: 2 },
              { chords: [{ chordId: "chd_v3", beat: 1 }] },
            ],
          },
        }
      : section,
  ),
};

/** BARS_SONG with its verse's second beat placed by hand on "is", rather than on "song" where it falls by itself. */
const BEAT_SONG = {
  ...BARS_SONG,
  sections: BARS_SONG.sections.map((section) =>
    section.id === "sec_verse" ? { ...section, rhythm: { ...section.rhythm!, bars: section.rhythm!.bars.map((bar, index) => (index === 0 ? { ...bar, beatAnchors: [{ beat: 2, lineId: "line_v1", at: 11 }] } : bar)) } } : section,
  ),
};

const BAR_LINES_SECTION = {
  lines: [
    { id: "line_a", kind: "lyric", text: "Amazing grace how sweet the sound", chords: [{ id: "chd_a1", at: 0, raw: "G" }, { id: "chd_a2", at: 8, raw: "C" }, { id: "chd_a3", at: 18, raw: "G" }, { id: "chd_a4", at: 28, raw: "D" }] },
    { id: "line_n", kind: "note", text: "softly", chords: [] },
    { id: "line_b", kind: "lyric", text: "", chords: [{ id: "chd_b1", at: 0, raw: "Em" }, { id: "chd_b2", at: 0, raw: "C" }, { id: "chd_b3", at: 0, raw: "D" }] },
  ],
};

/** Four 4/4 bars, and recordings' beat maps for them (issue #299): steady at 120 BPM from 2.5 s, slowing down, and with a 2-beat bar. */
const FOUR_BARS = [0, 4, 8, 12].map((start) => ({ start, beats: 4 }));
const STEADY_MAP = { beats: Array.from({ length: 12 }, (_, i) => 2.5 + i * 0.5), downbeats: [2.5, 4.5, 6.5] };
const SLOWING_MAP = { beats: [2.5, 3.0, 3.5, 4.0, 4.6, 5.2, 5.8, 6.4], downbeats: [2.5, 4.6] };
const ODD_BAR_MAP = { beats: Array.from({ length: 12 }, (_, i) => 2.5 + i * 0.5), downbeats: [2.5, 4.5, 5.5] };

const read = (json: unknown) => readSongDocument(json);
const arrangement = (json: unknown) => parseArrangementDocumentV2(json);

/** A request body checked as the API checks it (checkRequest). */
const checked = (schema: z.ZodType) => (body: unknown) => checkRequest(schema, body);

// --- A set's live session and who's in it, for the live cases.

const LIVE_EDITOR = { userId: "u_a", name: "Ana", device: "i:1", canLead: true, canOperate: false };
const LIVE_OPERATOR = { userId: "u_o", name: "Olu", device: "i:3", canLead: false, canOperate: true };
const LIVE_PRESENTER = { userId: "u_p", name: "Pia", device: "i:4", canLead: false, canOperate: false };
const LIVE_SINGER = { userId: "u_s", name: "Sam", device: "i:5", canLead: false, canOperate: false };
const LIVE_SESSION = {
  sessionId: "ls_1",
  epoch: 0,
  rev: 7,
  leader: { id: "u_a", name: "Ana", device: "i:1" },
  metronome: null,
  stems: null,
  itemId: "item_1",
  presenting: { itemId: "item_1", slide: 2, black: false },
  presentingRev: 4,
  presenters: [{ id: "u_p", name: "Pia" }],
  screens: null,
};
const LIVE_LOCKED = { ...LIVE_SESSION, screens: { id: "u_o", name: "Olu", device: "i:3", exclusive: true } };
/** A slide that goes on to the next by itself at 6000 (issue #895), and held since 2000. */
const LIVE_AUTO = { ...LIVE_SESSION, auto: { itemId: "item_1", slide: 2, since: 0, slideSince: 1000, at: 6000, to: { itemId: "item_1", slide: 3, black: false } } };
const LIVE_HELD = { ...LIVE_SESSION, auto: { ...LIVE_AUTO.auto, at: null, pausedAt: 2000, held: true } };
const LIVE_PLAYBACK = { slide: "sld_a", from: 2, to: 3, element: "el_video", playing: false, position: 12.5, at: 900, speed: 1 };
const LIVE_PLAYS = { ...LIVE_SESSION, presenting: { itemId: "item_1", slide: 2, black: false, playback: LIVE_PLAYBACK } };
const LIVE_UNPLANNED = { ...LIVE_SESSION, presenting: { itemId: "item_extra", slide: 0, black: false, from: { itemId: "item_1", slide: 2 } } };
const LIVE_PRESSED = { ...LIVE_SESSION, presenting: { itemId: "item_1", slide: 2, black: false, pressed: { slide: "sld_a", from: 2, to: 3, list: [{ on: "el_button", step: 0 }, { on: "el_piece", step: 0, act: { kind: "input", path: "#key", value: "4" } }] } } };
const LIVE_CUER = { ...LIVE_SINGER, canCue: true };
const LIVE_ROUTER = { ...LIVE_SINGER, canRoute: true };
/** A set of three items as a cue sees it: a song of three sections, a text of one, a passage whose words aren't known. */
const CUE_ITEMS = [
  { id: "item_1", sections: [0, 2, 5], slideKey: "7-aaaa" },
  { id: "item_2", sections: [0], slideKey: "2-bbbb" },
  { id: "item_3", sections: [0] },
];
const CUE = { cueItems: CUE_ITEMS };


// --- A recording's chords (issue #393): 120 BPM in 4/4 from 0:00, a chord a bar.
type ChordBarsCase = { bars: string[]; steps?: number };
const CHORD_ROOTS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function chordRecording({ bars, steps = 0 }: ChordBarsCase) {
  const beats = Array.from({ length: bars.length * 4 }, (_, i) => i * 0.5);
  const chords: RecordingChord[] = [];
  bars.forEach((symbol, i) => {
    if (symbol === "-") return;
    const minor = symbol.endsWith("m");
    chords.push({ start: i * 2, end: i * 2 + 2, root: (CHORD_ROOTS[symbol[0]!]! + steps + 12) % 12, quality: minor ? "min" : "maj" });
  });
  return { map: { beats, downbeats: bars.map((_, i) => i * 2) }, chords };
}
function chordChart(passes: { sectionId: string; bars: string[] }[]): ChartBar[] {
  let start = 0;
  let index = 0;
  return passes.flatMap((pass, passIndex) =>
    pass.bars.map((symbol, barInPass) => {
      const bar = { index: index++, passIndex, passId: `p${passIndex}`, sectionId: pass.sectionId, barInPass, barsInPass: pass.bars.length, beats: 4, start, tempo: 120, chords: [{ id: `${pass.sectionId}-${barInPass}`, beat: 1, label: symbol, sounding: symbol, family: null }], carried: null, lineId: null, lyricAt: null, fromRhythm: false, beatAnchors: [] };
      start += 4;
      return bar;
    }),
  );
}
const CHORD_VERSE = ["G", "C", "G", "D"];
const CHORD_CHORUS = ["C", "G", "D", "Em"];
const CHORD_PASSES = [
  { sectionId: "v", bars: CHORD_VERSE },
  { sectionId: "c", bars: CHORD_CHORUS },
  { sectionId: "v", bars: CHORD_VERSE },
  { sectionId: "c", bars: CHORD_CHORUS },
];

export const CONFORMANCE: ConformanceArea[] = [
  {
    area: "keys",
    about: "Keys as written (\"G\", \"Bb\", \"F#m\"): read, written, moved by semitones.",
    functions: {
      parseKey: {
        about: "A key as written: its semitone from C and whether it's minor; null when it isn't one.",
        params: ["text"],
        run: parseKey,
        cases: ["C", "G", "Bb", "F#m", "Ebm", "Cb", "B#", "  a  ", "H", "", "Gmaj"].map((text) => ({ name: JSON.stringify(text), args: [text] })),
      },
      formatKey: {
        about: "A key from its semitone and mode, spelt as a key signature would.",
        params: ["key"],
        run: formatKey,
        cases: [
          ...[0, 1, 3, 6, 8, 10, 11].map((semitone) => ({ name: `major ${semitone}`, args: [{ semitone, minor: false }] })),
          ...[1, 3, 6, 10].map((semitone) => ({ name: `minor ${semitone}`, args: [{ semitone, minor: true }] })),
        ],
      },
      transposeKey: {
        about: "A key moved by semitones (negative goes down); null when it isn't a key.",
        params: ["key", "steps"],
        run: transposeKey,
        cases: [
          ["G", 2],
          ["G", -2],
          ["F", 1],
          ["Bb", 5],
          ["Em", 3],
          ["C#m", -1],
          ["E", 12],
          ["E", -13],
          ["nope", 1],
        ].map((args) => ({ name: args.join(" by "), args })),
      },
      semitonesBetween: {
        about: "The shortest way from one key to another, -5 to +6; null when either isn't a key.",
        params: ["from", "to"],
        run: semitonesBetween,
        cases: [
          ["G", "A"],
          ["A", "G"],
          ["C", "F#"],
          ["C", "G"],
          ["Em", "Gm"],
          ["G", "?"],
        ].map((args) => ({ name: args.join(" to "), args })),
      },
    },
  },
  {
    area: "chords",
    about: "Chord symbols as written: read, transposed (sharps or flats from the key), simplified, named in letters or solfège.",
    functions: {
      parseChord: {
        about: "A chord symbol read: its root, quality, seventh, extensions, alterations and bass; \"N.C.\" is no chord; null when it isn't a chord.",
        params: ["raw"],
        run: parseChord,
        cases: ["G", "Em7", "D/F#", "Cmaj7", "Bbm7b5", "F#dim7", "Gsus4", "Asus2", "C5", "Eaug", "C7#9", "Cadd9", "G6/B", "(Am)", "N.C.", "Hm", "verse", "",
          // As French books write them (issue #203).
          "G7maj", "C7M", "F#d", "C#7d", "A4", "Am4", "Asus", "Esus7", "F9/6", "C/9", "Ab+", "Bb9maj", "Bm7/5"].map((raw) => ({
          name: JSON.stringify(raw),
          args: [raw],
        })),
      },
      nashvilleChord: {
        about: "A chord as a Nashville number in a key (issue #207): root and bass as degrees of the key, the rest as written; a minor key counts from its own tonic; the chord as written without a key.",
        params: ["raw", "key"],
        run: nashvilleChord,
        cases: [
          ["G", "G"],
          ["Em7", "D"],
          ["D/F#", "D"],
          ["Bb", "C"],
          ["F#m7b5", "G"],
          ["Asus4", "A"],
          ["Em", "Em"],
          ["G", "Em"],
          ["B7", "Em"],
          ["(C)", "G"],
          ["Db", "Ab"],
          ["N.C.", "G"],
          ["G", null],
        ].map((args) => ({ name: `${args[0]} in ${args[1]}`, args })),
      },
      romanChord: {
        about: "A chord as a Roman numeral in a key (issue #220): the root counted from the key's tonic, in capitals when major and lowercase when minor or diminished; ° diminished, ø half-diminished, + augmented; extensions as written; a slash chord's bass as a degree; a minor key counts from its own tonic; the chord as written without a key.",
        params: ["raw", "key"],
        run: romanChord,
        cases: [
          ["D", "D"],
          ["Em7", "D"],
          ["A7", "D"],
          ["D/F#", "D"],
          ["Bb", "C"],
          ["F#m7b5", "G"],
          ["C#dim", "D"],
          ["Bdim7", "C"],
          ["A7sus4", "D"],
          ["Cmaj7", "C"],
          ["G9", "C"],
          ["Caug", "C"],
          ["C6/9", "C"],
          ["G7b9", "C"],
          ["G7maj", "G"],
          ["F#d", "G"],
          ["Em", "Em"],
          ["G", "Em"],
          ["(C)", "G"],
          ["N.C.", "G"],
          ["G", null],
        ].map((args) => ({ name: `${args[0]} in ${args[1]}`, args })),
      },
      chordFamily: {
        about: "A chord's family, for colouring it (issue #9): major, minor, suspended, diminished, augmented or dominant (a major triad with a minor seventh); null for a power chord or something that isn't a chord.",
        params: ["raw"],
        run: chordFamily,
        cases: ["G", "Gmaj7", "G6", "G7", "G13", "Em", "Em7", "Asus4", "A7sus4", "Bdim", "Bm7b5", "Caug", "C5", "N.C.", "verse"].map((raw) => ({ name: JSON.stringify(raw), args: [raw] })),
      },
      chordTones: {
        about: "A chord's notes, each with its interval above the root, its pitch class (C = 0), its role and whether a shape may leave it out; null when it isn't a chord.",
        params: ["chord"],
        run: chordTones,
        cases: ["C", "Am7", "G7", "Bm7b5", "Cmaj9", "A13", "Dsus4", "E7#9", "C/E", "D/C", "F#dim7", "C5", "N.C."].map((chord) => ({ name: JSON.stringify(chord), args: [chord] })),
      },
      chordShapes: {
        about:
          "Shapes for a chord on a guitar (EADGBE unless a tuning is given) or a ukulele (GCEA, high G unless given), easiest and most usual first (issue #207): per string the fret (0 open, null muted), the fingers, barres, the fret the diagram starts at and the MIDI notes it sounds. Every needed note and nothing else; on a guitar the bass is lowest; at most four fingers, a barre counting as one. Each client draws them its own way (docs/chord-diagrams.md).",
        params: ["chord", "instrument", "limit", "tuning"],
        run: chordShapes,
        cases: [
          ...["C", "G", "D", "Em", "F", "Bm", "B7", "Cmaj7", "Asus4", "D/F#", "Ab", "C#m", "A13", "E7#9", "C5"].map((chord) => ({ name: `guitar ${chord}`, args: [chord, "guitar", 3] })),
          ...["C", "F", "G", "Am", "E", "Bb", "Bm7", "D7"].map((chord) => ({ name: `ukulele ${chord}`, args: [chord, "ukulele", 3] })),
          { name: "not a chord", args: ["N.C.", "guitar", 3] },
          // Other tunings (issue #207 phase 3): shapes worked out for their strings.
          { name: "guitar in drop D: D", args: ["D", "guitar", 2, "drop-d"] },
          { name: "guitar in DADGAD: G", args: ["G", "guitar", 2, "dadgad"] },
          { name: "ukulele with a low G: C", args: ["C", "ukulele", 2, "low-g"] },
          { name: "baritone ukulele: G", args: ["G", "ukulele", 2, "baritone"] },
        ],
      },
      pianoVoicings: {
        about:
          "A chord's piano voicings (issue #207 phase 4): the right hand's notes in close position near middle C (MIDI 60), root position first then each inversion; the left hand's bass (the root, or a slash chord's bass) in the octave below - or the right hand only. Optional notes go when there'd be more than four.",
        params: ["chord", "options"],
        run: pianoVoicings,
        cases: [
          ...["C", "Am", "G7", "D/F#", "Cmaj9", "Bm7b5", "Csus4", "N.C."].map((chord) => ({ name: chord, args: [chord, {}] })),
          { name: "G7, right hand only", args: ["G7", { hands: "right" }] },
        ],
      },
      songVoicings: {
        about: "Which voicing of each chord a song plays: smooth, the inversion nearest the chord before (the hand hardly moves), from the first chord's root position; or root position throughout.",
        params: ["chords", "options"],
        run: songVoicings,
        cases: [
          { name: "C G Am F, smooth", args: [["C", "G", "Am", "F"], {}] },
          { name: "C G Am F, root position", args: [["C", "G", "Am", "F"], { smooth: false }] },
          { name: "a ii-V-I in C", args: [["Dm7", "G7", "Cmaj7"], {}] },
        ],
      },
      progressionDegree: {
        about: "A chord as a degree for finding songs by progression (issue #204): its triad only - no 7ths, extensions or slash bass - as a Nashville number in the key.",
        params: ["raw", "key"],
        run: progressionDegree,
        cases: [["G7/B", "G"], ["Em7", "G"], ["Cadd9", "G"], ["Dsus4", "G"], ["F", "G"], ["Bm7b5", "C"], ["(Am)", "C"], ["N.C.", "G"]].map((args) => ({ name: `${args[0]} in ${args[1]}`, args })),
      },
      songProgressions: {
        about: "Each section's progression in the song's key: chord changes in order, repeats collapsed; empty without a key.",
        params: ["song"],
        run: (song: unknown) => songProgressions(read(song)),
        cases: [{ name: "verse and chorus", args: [SONG] }],
      },
      checkChartChords: {
        about:
          "Chords that seem out of context (issue #356): outside the key and what songs in it often borrow, and rare in the song; or the only difference from every other section of its kind. Each with why and a suggestion; a key the chords mostly don't fit said once instead; a song without a key read in the one its chords fit.",
        params: ["chart"],
        run: checkChartChords,
        cases: [
          { name: "a song with its key's chords only", args: [{ key: "G", sections: read(SONG).sections }] },
          {
            name: "a minor chord where the key has a major one",
            args: [{ key: "G", sections: [conformanceSection("s1", "verse", ["G D Em C", "G Dm7 C G"]), conformanceSection("s2", "chorus", ["C D G Em", "C D G"])] }],
          },
          {
            name: "one chorus unlike the three others",
            args: [{ key: "D", sections: ["G D A D", "G Bm A D", "G D A D", "G D A D"].map((chords, index) => conformanceSection(`c${index}`, "chorus", [chords])) }],
          },
          {
            name: "a key the chords don't fit",
            args: [{ key: "Ab", sections: [conformanceSection("s1", "verse", ["D A Bm G", "D A G D"]), conformanceSection("s2", "chorus", ["G D A Bm", "G D A D"])] }],
          },
          { name: "no key: the one the chords fit", args: [{ key: null, sections: [conformanceSection("s1", "verse", ["A E F#m D", "A E D A"]), conformanceSection("s2", "chorus", ["D E A Fm", "D E A"])] }] },
        ],
      },
      progressionGrams: {
        about: "The runs of 3 and 4 chords in a song's sections, each section read as a loop, each run once: what songs are compared by.",
        params: ["sections"],
        run: progressionGrams,
        cases: [
          { name: "1 5 6m 4", args: [[{ degrees: ["1", "5", "6m", "4"] }]] },
          { name: "starting and ending on 1", args: [[{ degrees: ["1", "4", "5", "1"] }]] },
          { name: "back and forth only", args: [[{ degrees: ["1", "4"] }]] },
        ],
      },
      parseProgressionQuery: {
        about: "A progression typed to search with, as degrees: numbers, Roman numerals (lowercase minor), flats and sharps; a plain 2, 3 or 6 is minor. Null when it isn't one.",
        params: ["text"],
        run: parseProgressionQuery,
        cases: ["1 5 6m 4", "I V vi IV", "1-5-6-4", "6 4 1 5", "1 b7 4 1", "2m7 5 1", "ii V I", "1 5sus 5", "Amazing grace", "4"].map((text) => ({ name: JSON.stringify(text), args: [text] })),
      },
      findProgression: {
        about: "The sections whose chords, read as a loop, contain a progression in order.",
        params: ["sections", "query"],
        run: findProgression,
        cases: [
          { name: "in a loop", args: [[{ sectionId: "s1", type: "chorus", label: null, degrees: ["6m", "4", "1", "5"] }], ["1", "5", "6m", "4"]] },
          { name: "not there", args: [[{ sectionId: "s1", type: "verse", label: null, degrees: ["1", "4", "5"] }], ["1", "5", "6m", "4"]] },
        ],
      },
      progressionSimilarity: {
        about: "How alike two songs' runs are, 0 to 1: the shared ones over all, each weighted (here equally).",
        params: ["a", "b"],
        run: (a: string[], b: string[]) => progressionSimilarity(a, b),
        cases: [
          { name: "half shared", args: [["1-5-6m", "5-6m-4"], ["1-5-6m", "4-1-5"]] },
          { name: "nothing shared", args: [["1-4-5"], ["2m-5-1"]] },
        ],
      },
      transitionProgressions: {
        about: "The ways from one song into the next (issues #10, #217, #218), from the song's last chord into the next one's first (its 1 when not given): V7 → I, ii7 V7 → I, V7sus V7 → I (those three recommended), an altered V7, a diminished vii°7, a chord both keys share, a chromatic bass, the backdoor iv7 ♭VII7, and the stacked bass + sus + altered - each with its usual form and variations, as degrees of the next song's key and spelled in it. `fast` keeps the one-chord forms.",
        params: ["fromKey", "toKey", "options"],
        run: transitionProgressions,
        cases: [
          { name: "G into D", args: ["G", "D", {}] },
          { name: "G into A, a step up", args: ["G", "A", {}] },
          { name: "D into Em", args: ["D", "Em", {}] },
          { name: "Bb into F#, sharps", args: ["Bb", "F#", {}] },
          { name: "the same key", args: ["G", "G", {}] },
          { name: "C into Db, fast", args: ["C", "Db", { fast: true }] },
          { name: "from C into D, the eight ways", args: ["C", "D", { lastChord: "C", firstChord: "D" }] },
          { name: "no key", args: [null, "D", {}] },
          { name: "G into D, starting on Bm", args: ["G", "D", { firstChord: "Bm" }] },
          { name: "G into G, starting on its 4", args: ["G", "G", { firstChord: "C" }] },
          { name: "G into D, starting on D/F#", args: ["G", "D", { firstChord: "D/F#" }] },
          { name: "from E♭ into Bm, in D", args: ["Eb", "D", { lastChord: "Eb", firstChord: "Bm" }] },
          { name: "from A into Em, in G", args: ["A", "G", { lastChord: "A", firstChord: "Em" }] },
          { name: "from C into D, a step up", args: ["C", "D", { lastChord: "C", firstChord: "D" }] },
          { name: "from F into Am, minor", args: ["F", "Am", { lastChord: "F", firstChord: "Am" }] },
          { name: "from Gm into Bm, minor to minor, fast", args: ["Dm", "Bm", { lastChord: "Gm", fast: true }] },
          { name: "from C into Bm, minor to minor", args: ["Am", "Bm", { lastChord: "C" }] },
        ],
      },
      chartEdgeChords: {
        about: "A chart's first and last chords as played (sounding), where a set's transition starts and leads; nulls without chords.",
        params: ["chart"],
        run: chartEdgeChords,
        cases: [
          { name: "two passes", args: [{ passes: [{ lines: [{ chords: [{ sounding: "N.C." }, { sounding: "G" }, { sounding: "C" }] }] }, { lines: [{ chords: [{ sounding: "D" }] }, { chords: [] }] }] }] },
          { name: "no chords", args: [{ passes: [{ lines: [{ chords: [] }] }] }] },
        ],
      },
      degreeChord: {
        about: "A degree of a key as a chord: a flat degree spelled with flats, a sharp one with sharps, the others as the key is. Null when it isn't a degree.",
        params: ["degree", "key"],
        run: degreeChord,
        cases: [["2m7", "D"], ["57", "Eb"], ["b6", "D"], ["#4m7b5", "C"], ["1/3", "G"], ["b3", "Em"], ["57sus4", "F#"], ["8", "C"], ["2m", "H"]].map((args) => ({ name: `${args[0]} in ${args[1]}`, args })),
      },
      transitionDegrees: {
        about: "Chords typed for a transition, kept as degrees of the key it goes into; degrees typed are kept. Null when something isn't a chord or a degree.",
        params: ["text", "key"],
        run: transitionDegrees,
        cases: [["Em7 A7", "D"], ["2m7 57", "D"], ["Bb, C", "D"], ["Em7 hello", "D"], ["A7", "not a key"]].map((args) => ({ name: `${JSON.stringify(args[0])} into ${args[1]}`, args })),
      },
      voicingText: {
        about: "A voicing written down to keep a player's choice: left hand | right hand, as MIDI notes.",
        params: ["voicing"],
        run: voicingText,
        cases: [{ name: "C, both hands", args: [{ left: [48], right: [60, 64, 67] }] }, { name: "right hand only", args: [{ left: [], right: [64, 67, 72] }] }],
      },
      shapeText: {
        about: "A shape written as players write it: \"x32010\", a fret past 9 in parentheses.",
        params: ["shape"],
        run: shapeText,
        cases: [
          { name: "open C", args: [{ frets: [null, 3, 2, 0, 1, 0] }] },
          { name: "high up", args: [{ frets: [null, 10, 12, 12, 12, 10] }] },
        ],
      },
      transposeChord: {
        about: "A chord moved by semitones, spelt with sharps or flats as the target key uses; anything that isn't a chord is left as written.",
        params: ["raw", "steps", "targetKey"],
        run: transposeChord,
        cases: [
          ["G", 2, "A"],
          ["D/F#", 2, "A"],
          ["Em7", 1, "F"],
          ["Bb", 1, null],
          ["C", -1, "B"],
          ["C", 1, "Db"],
          ["F#m7b5", -2, "E"],
          ["N.C.", 3, "C"],
          // A key written with a sharp keeps sharps (a guitarist's capo 3 shapes in A).
          ["A", -3, "F#"],
          ["E", -3, "C#"],
          ["(Am)", 5, "D"],
          ["verse", 2, "A"],
          ["G", 0, "G"],
          ["G", 12, "G"],
        ].map((args) => ({ name: `${args[0]} by ${args[1]} to ${args[2]}`, args })),
      },
      keyUsesFlats: {
        about: "Whether chords in this key are spelt with flats.",
        params: ["key"],
        run: keyUsesFlats,
        cases: ["F", "Bb", "Eb", "Dm", "Gm", "G", "D", "Em", "C", "Am", "F#", "C#", "C#m", "Gb", "Db", "Ebm", null].map((key) => ({ name: String(key), args: [key] })),
      },
      formatChord: {
        about: "A chord named in letters (\"english\", as written) or solfège (\"solfege\": Do, Ré, Mi…).",
        params: ["raw", "notation"],
        run: formatChord,
        cases: ["G", "Em7", "D/F#", "Bbmaj7", "C#m", "N.C."].flatMap((raw) => [
          { name: `${raw} in solfège`, args: [raw, "solfege"] },
          { name: `${raw} in letters`, args: [raw, "english"] },
        ]),
      },
      simplifyChord: {
        about: "A chord made easier: only its triad (dropExtensions), without its bass note (dropBass).",
        params: ["raw", "options"],
        run: simplifyChord,
        cases: [
          ["Gmaj7", { dropExtensions: true }],
          ["Em7", { dropExtensions: true }],
          ["Bm7b5", { dropExtensions: true }],
          ["Csus4", { dropExtensions: true }],
          ["Cadd9", { dropExtensions: true }],
          ["D/F#", { dropBass: true }],
          ["Am7/G", { dropExtensions: true, dropBass: true }],
          ["G", {}],
        ].map((args) => ({ name: `${args[0]} ${JSON.stringify(args[1])}`, args })),
      },
      chordBassOptions: {
        about: "A chord's bass notes (issue #228): root position, its inversions spelled from the chord, then the key's other notes walking up from its root.",
        params: ["raw", "key"],
        run: chordBassOptions,
        cases: [
          ["C", "G"],
          ["D", null],
          ["Bb", "F"],
          ["G7/B", "C"],
          ["Bm7b5", "A"],
          ["Dsus4", "D"],
          ["(Am)", "C"],
          ["N.C.", "C"],
        ].map((args) => ({ name: `${args[0]} in ${args[1] ?? "no key"}`, args })),
      },
      sameChord: {
        about: "Whether two symbols are the same chord, however written.",
        params: ["a", "b"],
        run: sameChord,
        cases: [
          ["G", "G"],
          ["Gmaj", "G"],
          ["F#", "Gb"],
          ["Em7", "Emin7"],
          ["G", "G/B"],
          ["C", "Cm"],
        ].map((args) => ({ name: args.join(" and "), args })),
      },
      diatonicChords: {
        about: "The chords of a key, I to vii, for the chord palette.",
        params: ["key"],
        run: diatonicChords,
        cases: ["G", "F", "Em", "Bb", null].map((key) => ({ name: String(key), args: [key] })),
      },
    },
  },
  {
    area: "song-document",
    about: "SongDocument v2 (docs/song-document-v2.md): reading a stored one, and a song after its text or sections were edited - IDs kept for what's still there, the revision moved on.",
    functions: {
      sectionNames: {
        about:
          "How a song's passes are named (issue #344): a label of its own, else its section's label, else the section's type (here in English) - numbered by where the section is written, only when the song has more than one of that type. A pass sung again is named as the section it sings; an unlabelled \"other\" has no name.",
        params: ["song"],
        run: (song: unknown) => {
          const doc = read(song);
          const numbers = sectionNumbers(doc.sections);
          const english = (type: string) => type.split("-").map((word) => word[0]!.toUpperCase() + word.slice(1)).join("-");
          return doc.flow.map((pass) => {
            const section = doc.sections.find((one) => one.id === pass.sectionId)!;
            return { passId: pass.id, number: numbers.get(section.id) ?? null, name: passName(pass, section, numbers.get(section.id), english) };
          });
        },
        cases: [
          {
            name: "two verses, one chorus sung twice, a labelled tag and an unlabelled other",
            args: [
              {
                $schema: "song-document/v2",
                revision: 1,
                defaults: {},
                sections: [
                  { id: "v1", type: "verse", lines: [] },
                  { id: "ch", type: "chorus", lines: [] },
                  { id: "v2", type: "verse", lines: [] },
                  { id: "tg", type: "tag", label: "Last time", lines: [] },
                  { id: "ot", type: "other", lines: [] },
                ],
                flow: [
                  { id: "p1", sectionId: "v1" },
                  { id: "p2", sectionId: "ch" },
                  { id: "p3", sectionId: "v2" },
                  { id: "p4", sectionId: "ch" },
                  { id: "p5", sectionId: "ch", label: "Final chorus" },
                  { id: "p6", sectionId: "tg" },
                  { id: "p7", sectionId: "ot" },
                ],
              },
            ],
          },
          {
            name: "two choruses written out: Chorus 1 and Chorus 2, each repeat named as the one it sings",
            args: [
              {
                $schema: "song-document/v2",
                revision: 1,
                defaults: {},
                sections: [
                  { id: "c1", type: "chorus", lines: [] },
                  { id: "pc", type: "pre-chorus", lines: [] },
                  { id: "c2", type: "chorus", lines: [] },
                ],
                flow: [
                  { id: "p1", sectionId: "c1" },
                  { id: "p2", sectionId: "pc" },
                  { id: "p3", sectionId: "c2" },
                  { id: "p4", sectionId: "c1" },
                ],
              },
            ],
          },
        ],
      },
      isPlainLabel: {
        about:
          "Whether a section's (or a pass's) label only says what its name already would - its type, in a language songs come in, with no number or its own number - so an import leaves it out (issue #344). On a pass, any number goes when the section has none.",
        params: ["label", "section", "number", "pass"],
        run: (label: string, section: { type: SectionType }, number: number | null, pass: boolean) => isPlainLabel(label, section, number, pass),
        cases: [
          { name: "Verse 2 on the second verse", args: ["Verse 2", { type: "verse" }, 2, false] },
          { name: "Refrain on the only chorus", args: ["Refrain", { type: "chorus" }, null, false] },
          { name: "Chorus 1 on the only chorus", args: ["Chorus 1", { type: "chorus" }, null, false] },
          { name: "Strophe 3 on the second verse: kept", args: ["Strophe 3", { type: "verse" }, 2, false] },
          { name: "Verse 2a: kept", args: ["Verse 2a", { type: "verse" }, 2, false] },
          { name: "another type's name: kept", args: ["Bridge", { type: "chorus" }, null, false] },
          { name: "Chorus 2 on a pass of the only chorus", args: ["Chorus 2", { type: "chorus" }, null, true] },
        ],
      },
      withoutPlainLabels: {
        about: "A song imported with its headings as labels: those that only say the section's name are left out, so it's named by the rule in the reader's language; the others stay.",
        params: ["song"],
        run: (song: unknown) => withoutPlainLabels(read(song)),
        cases: [
          {
            name: "Verse 1, Chorus, Verse 2, a pass labelled Chorus 2, and a Big ending",
            args: [
              {
                $schema: "song-document/v2",
                revision: 1,
                defaults: {},
                sections: [
                  { id: "v1", type: "verse", label: "Verse 1", lines: [] },
                  { id: "ch", type: "chorus", label: "Chorus", lines: [] },
                  { id: "v2", type: "verse", label: "Verse 2", lines: [] },
                  { id: "en", type: "outro", label: "Big ending", lines: [] },
                ],
                flow: [
                  { id: "p1", sectionId: "v1" },
                  { id: "p2", sectionId: "ch" },
                  { id: "p3", sectionId: "v2" },
                  { id: "p4", sectionId: "ch", label: "Chorus 2" },
                  { id: "p5", sectionId: "en" },
                ],
              },
            ],
          },
        ],
      },
      readSongDocument: {
        about: "A stored song document, checked and with its defaults filled in; anything else fails.",
        params: ["json"],
        run: read,
        cases: [
          { name: "a song", args: [SONG] },
          {
            name: "lines and sections with what's left out filled in",
            args: [{ $schema: "song-document/v2", revision: 1, defaults: {}, sections: [{ id: "sec_a", type: "verse", lines: [{ id: "line_a", text: "Hello" }] }], flow: [] }],
          },
          { name: "not v2", args: [{ $schema: "song-document/v1", sections: [] }] },
          { name: "nothing", args: [null] },
          {
            name: "a chord past the end of its line",
            args: [{ ...SONG, sections: [{ id: "sec_a", type: "verse", lines: [{ id: "line_a", kind: "lyric", text: "Hi", chords: [{ id: "chd_a", at: 5, raw: "G" }] }] }], flow: [] }],
          },
          {
            name: "a note with a chord",
            args: [{ ...SONG, sections: [{ id: "sec_a", type: "verse", lines: [{ id: "line_a", kind: "note", text: "x2", chords: [{ id: "chd_a", at: 0, raw: "G" }] }] }], flow: [] }],
          },
          { name: "a section type that doesn't exist", args: [{ ...SONG, sections: [{ id: "sec_a", type: "solo-ish", lines: [] }], flow: [] }] },
        ],
      },
      chordPositionProblem: {
        about: "Why a line's chords can't be where they are (past its end, inside a character, out of order), or null.",
        params: ["text", "chords"],
        run: chordPositionProblem,
        cases: [
          { name: "fine", args: ["Amazing grace", [{ at: 0 }, { at: 8 }, { at: 13 }]] },
          { name: "past the end", args: ["Hi", [{ at: 3 }]] },
          { name: "out of order", args: ["Amazing", [{ at: 4 }, { at: 2 }]] },
          { name: "inside an emoji (UTF-16)", args: ["a🎵b", [{ at: 2 }]] },
          { name: "after an emoji", args: ["a🎵b", [{ at: 3 }]] },
        ],
      },
      songDocumentFromText: {
        about:
          "The song after its content was edited as text (CHORDPRO, CHORDS_OVER_LYRICS or RAW_TEXT): IDs kept from the previous song where the content is still there, new ones made for the rest (\"sec_@1\"), the revision moved on.",
        params: ["previous", "change"],
        run: (previous: unknown, change: Parameters<typeof songDocumentFromText>[1]) => songDocumentFromText(previous ? read(previous) : null, change),
        cases: [
          { name: "a new song from ChordPro", args: [null, { content: "{start_of_verse}\n[G]Amazing [C]grace\n{end_of_verse}\n{start_of_chorus}\n[D]I once was lost\n{end_of_chorus}\n{chorus}\n", format: "CHORDPRO", defaults: { key: "G" } }] },
          { name: "chords over lyrics", args: [null, { content: "[Verse]\nG       C\nAmazing grace\n\n[Chorus]\nD\nI once was lost\n", format: "CHORDS_OVER_LYRICS" }] },
          {
            name: "a key change, with no section repeated",
            args: [null, { content: "{key: E}\n{start_of_verse}\n[E]Amazing [B]grace\n{end_of_verse}\n\n{key: F}\n{start_of_chorus}\n[F]I once [C]was lost\n{end_of_chorus}\n", format: "CHORDPRO", defaults: { key: "E" } }],
          },
          {
            name: "imported, a chorus of two halves alike sung again after a key change",
            args: [null, { content: "{key: D}\n{start_of_chorus}\n[D]Praise the [A]Lord\nSing to [D]Him\nPraise the [A]Lord\nSing to [D]Him\n{end_of_chorus}\n\n{key: Eb}\n{start_of_chorus}\n[Eb]Praise the [Bb]Lord\nSing to [Eb]Him\nPraise the [Bb]Lord\nSing to [Eb]Him\n{end_of_chorus}\n", format: "CHORDPRO", defaults: { key: "D" }, mergeRepeats: true }],
          },
          { name: "plain lyrics", args: [null, { content: "Amazing grace\nhow sweet the sound\n\nI once was lost\n", format: "RAW_TEXT" }] },
          {
            name: "one chord changed: every ID kept",
            args: [SONG, { content: "{start_of_verse}\n[G]Amazing grace how [G7]sweet the [Cadd9]sound\n{comment: softly}\n[D/F#]That saved a wretch [Em7]like me\n{end_of_verse}\n{start_of_chorus}\nI [C]once was lost but [Dsus4]now am [Bm7b5]found\n{end_of_chorus}\n", format: "CHORDPRO" }],
          },
          {
            name: "a line added to the chorus",
            args: [SONG, { content: "{start_of_verse}\n[G]Amazing grace how [G7]sweet the [C]sound\n{comment: softly}\n[D/F#]That saved a wretch [Em7]like me\n{end_of_verse}\n{start_of_chorus}\nI [C]once was lost but [Dsus4]now am [Bm7b5]found\nWas [G]blind but now I see\n{end_of_chorus}\n", format: "CHORDPRO" }],
          },
          { name: "only the key changed", args: [SONG, { format: "CHORDPRO", defaults: { key: "A" } }] },
          {
            name: "a repeated chorus: its passes keep their IDs",
            args: [SONG, { content: "{start_of_verse}\n[G]Amazing grace how [G7]sweet the [C]sound\n{end_of_verse}\n{start_of_chorus}\nI [C]once was lost but [Dsus4]now am [Bm7b5]found\n{end_of_chorus}\n{chorus}\n", format: "CHORDPRO" }],
          },
        ],
      },
      songDocumentFromSections: {
        about: "The song after the structured editor changed its sections or flow: taken as they are, the flow following the sections when not given, the revision moved on.",
        params: ["previous", "change"],
        run: (previous: unknown, change: Parameters<typeof songDocumentFromSections>[1]) => songDocumentFromSections(previous ? read(previous) : null, change),
        cases: [
          { name: "the chorus dropped: the flow follows", args: [SONG, { sections: [SONG.sections[0]] }] },
          { name: "a new flow", args: [SONG, { flow: [{ id: "fi_chorus", sectionId: "sec_chorus" }, { id: "fi_verse", sectionId: "sec_verse" }] }] },
        ],
      },
      lineToInlineText: {
        about: "A line with its chords inline, as ChordPro writes it.",
        params: ["line"],
        run: lineToInlineText,
        cases: [
          { name: "a lyric", args: [SONG.sections[0]!.lines[0]] },
          { name: "a note", args: [SONG.sections[0]!.lines[1]] },
          { name: "chords only", args: [{ id: "line_x", kind: "lyric", text: "", chords: [{ id: "chd_x", at: 0, raw: "G" }, { id: "chd_y", at: 0, raw: "C" }] }] },
        ],
      },
    },
  },
  {
    area: "chordpro",
    about: "ChordPro and the other text formats, only for import and export: songs aren't stored that way.",
    functions: {
      sectionsFromText: {
        about: "Pasted or typed text as sections, with new IDs.",
        params: ["text", "format"],
        run: sectionsFromText,
        cases: [
          { name: "ChordPro with a comment and a label", args: ["{start_of_verse: Verse 2}\n[Am]Hello [F]world\n{comment: x2}\n{end_of_verse}\n{soc}\n[C]La la\n{eoc}\n", "CHORDPRO"] },
          { name: "ChordPro's short directives", args: ["{sov}\n[G]One\n{eov}\n{sob}\n[D]Two\n{eob}\n", "CHORDPRO"] },
          { name: "chords over lyrics, chords above the right letters", args: ["Verse 1:\n  G        D/F#   Em\nAmazing grace how sweet\n\nChorus:\nC      G\nI once was lost\n", "CHORDS_OVER_LYRICS"] },
          { name: "a line of chords only", args: ["[Intro]\nG  D  Em  C\n", "CHORDS_OVER_LYRICS"] },
          { name: "an instrumental in bars: a line of chords alone, a bar each (issue #344)", args: ["[Intro]\n| G | C . D . | % |\n", "CHORDS_OVER_LYRICS"] },
          { name: "bars in ChordPro, with repeat signs and x2", args: ["{start_of_instrumental}\n||: [Em] | [C] :|| x2\n{end_of_instrumental}\n", "CHORDPRO"] },
          { name: "bars among words: chords alone, no rhythm", args: ["{start_of_verse}\n[G]Words\n| G | C |\n{end_of_verse}\n", "CHORDPRO"] },
          { name: "bar lines over the words: each starts a bar, its chord on beat 1 (issue #460)", args: ["Verse 1\n|C#m        B          |E/G#       A\n Je veux te louer      Seigneur de tout\n", "CHORDS_OVER_LYRICS"] },
          { name: "a bar line in inline ChordPro: [|] (issue #460)", args: ["{start_of_verse}\n[|][G]Amazing [C]grace [|][D]how sweet\n{end_of_verse}\n", "CHORDPRO"] },
          { name: "a bar line before words with no new chord, an empty bar, the line's closing one (issue #745)", args: ["{start_of_verse}\n[|][G]Amazing grace [|]how [|][C]sweet [|] [|]\n[|][D]the sound\n{end_of_verse}\n", "CHORDPRO"] },
          { name: "a ChordPro grid: margins, shared beats, %%, end bar (issue #460)", args: ['{start_of_grid shape="1+4x2+4"}\nIntro || G . . . | C~D . . . | %% | |\n      | Em . D . |. to the verse\n{end_of_grid}\n', "CHORDPRO"] },
          { name: "plain lyrics: a section per paragraph", args: ["One\nTwo\n\nThree\n", "RAW_TEXT"] },
          { name: "labels in other languages", args: ["Strophe 1\n[G]Un\n\nRefrain\n[C]Deux\n\nPuente:\n[D]Tres\n", "CHORDS_OVER_LYRICS"] },
          { name: "chords of every kind, and the marks a line of chords has (issue #438)", args: ["F#7sus4   G(add9) - Em7b5 / D6/9   B°  Bø  C+  (A)  N.C.  (x2)\nWords under them all here and some more words to fill\n", "CHORDS_OVER_LYRICS"] },
        ],
      },
      songFromText: {
        about:
          "A file imported (mergeRepeats: a section written out again is sung again, not kept twice): its sections, the order they're sung in, the key it starts in, and a copyright line before the first section. A comment naming a section (\"Strophe 2\", \"Refrain\", \"Pont\") sets the type and label of the one after it, and a \"2. \" numbering its first line is dropped; the site's address and a comment saying the key changes are left out.",
        params: ["text", "format", "options"],
        run: songFromText,
        cases: [
          {
            name: "a songbook's file",
            args: [
              "{t: Christ a triomphé}\n{c: © 2020 Rolf Schneider}\n{c: https://www.example.org – 1143}\n{key: C}\n\n{c: Strophe 1}\n{start_of_verse}\n1. Des [C]ténèbres il s'est levé,\n{end_of_verse}\n\n{c: Refrain}\n{start_of_chorus}\nOh ! [F]mort\n{end_of_chorus}\n\n{c: Pont}\n{start_of_verse}\n[Am]Sur son corps\n{end_of_verse}\n\n{c: Strophe 2}\n{start_of_verse}\n2. Après [C]la peur\n{end_of_verse}\n\n{c: Refrain}\n{start_of_chorus}\nOh ! [F]mort\n{end_of_chorus}\n\n{key: D}\n{c: Changement de tonalité : D}\n\n{c: Fin}\n{start_of_chorus}\nOh ! [G]mort\n{end_of_chorus}\n",
              "CHORDPRO",
              { mergeRepeats: true },
            ],
          },
          { name: "a note before a section stays its note", args: ["{c: Softly}\n{start_of_verse}\n[G]One\n{end_of_verse}\n", "CHORDPRO", {}] },
          { name: "without mergeRepeats, a section written twice stays twice", args: ["{soc}\n[C]La\n{eoc}\n{soc}\n[C]La\n{eoc}\n", "CHORDPRO", {}] },
          {
            name: "a chorus again, two semitones up: a pass transposed",
            args: ["{soc}\n[G]Holy, [D]holy\n[Em]Lord God [C]almighty\n{eoc}\n{soc}\n[A]Holy, [E]holy\n[F#m]Lord God [D]almighty\n{eoc}\n", "CHORDPRO", { mergeRepeats: true }],
          },
          {
            name: "a chorus again with one chord different: a pass with that chord",
            args: ["{soc}\n[G]Holy, [D]holy\n[Em]Lord God [C]almighty\n{eoc}\n{soc}\n[G]Holy, [D]holy\n[Em]Lord God [Am]almighty\n{eoc}\n", "CHORDPRO", { mergeRepeats: true }],
          },
          {
            name: "half its chords different: a section of its own",
            args: ["{soc}\n[G]Holy, [D]holy\n{eoc}\n{soc}\n[C]Holy, [D]holy\n{eoc}\n", "CHORDPRO", { mergeRepeats: true }],
          },
          {
            name: "the end of the chorus written out: a pass of its last lines",
            args: ["{soc}\n[G]Holy, [D]holy\n[Em]Lord God [C]almighty\n[G]Early in the [D]morning\n{eoc}\n{soc}\n[Em]Lord God [C]almighty\n[G]Early in the [D]morning\n{eoc}\n", "CHORDPRO", { mergeRepeats: true }],
          },
          // Messy files (issue #438).
          {
            name: "a chord site's page: details on top, chords above the words, a repeat in words",
            args: [
              "Amazing Grace chords by Chris Tomlin\nCapo 2\nKey: G\n\n[Intro]\nG  D/F#  Em  C   x2\n\n[Verse 1]\nG       G7          C        G\nAmazing grace how sweet the sound\n\n[Chorus]\nCadd9     G/B    Dsus4  D\nMy chains are gone\nEm7        C2      G(add9)\nI've been set free\n\n(Repeat Chorus)\n",
              "CHORDS_OVER_LYRICS",
              { mergeRepeats: true },
            ],
          },
          {
            name: "ChordPro with its details, ChordPro 6 labels and a # comment",
            args: [
              "{title: Holy Holy Holy}\n{subtitle: Nicaea}\n{artist: Reginald Heber}\n{composer: John B. Dykes}\n{tempo: 92}\n{time: 3/4}\n{ccli: 1156}\n{meta: album Hymns}\n# for the editor\n{start_of_verse: label=\"Verse 1\"}\n[D]Holy, holy, [Bm]holy\n{end_of_verse}\n{start_of_chorus label=\"Refrain\"}\n[G]Early in the [D]morning\n{end_of_chorus}\n",
              "CHORDPRO",
              { mergeRepeats: true },
            ],
          },
          { name: "ChordPro written as chords above the words", args: ["{t: Blessed Assurance}\n\nVerse 1:\nD            G       D\nBlessed assurance, Jesus is mine\n", "CHORDPRO", { mergeRepeats: true }] },
          { name: "comments as headings, with no blank line between sections, and Chorus x2", args: ["{c: Verse 1}\n[C]When peace like a [F]river\n{c: Chorus}\n[C]It is well\n{c: Verse 2}\n[C]Though Satan should [F]buffet\n{c: Chorus x2}\n", "CHORDPRO", { mergeRepeats: true }] },
          { name: "a heading alone is that section again", args: ["[Verse 1]\nG         C\nLine one here\n\n[Chorus]\nD         G\nLine two here\n\n[Verse 2]\nG         C\nLine three here\n\n[Chorus]\n", "CHORDS_OVER_LYRICS", { mergeRepeats: true }] },
          { name: "a heading and its words on one line", args: ["Intro: G D Em C\nVerse 1: [G]Amazing grace\nChorus: [C]My chains are gone\n", "CHORDPRO", { mergeRepeats: true }] },
          { name: "a hymn's numbered verses", args: ["1. Amazing grace how sweet the sound\nThat saved a wretch like me\n\n2. 'Twas grace that taught my heart to fear\nAnd grace my fears relieved\n", "RAW_TEXT", { mergeRepeats: true }] },
          { name: "chords lined up with tabs", args: ["G\tD\tEm\nAmazing\tgrace\thow\n", "CHORDS_OVER_LYRICS", {}] },
          {
            name: "a file that runs sections together: a chorus headed again for the second verse, chords a letter off, a block sung three times, the chorus twice with no headings",
            args: [
              "{title: Run together}\n{key: Bb}\n\n[Gm]   [Eb]   [Bb]   [F]\n{c: Verse}\n[Gm]Come and fill [Eb]us\nOpen the [Bb]sky, come down on [F]us\n[Gm]Come and fill [Eb]us\nFire of [Bb]old, burn in [F]us\n\n{c: Chorus}\nBe the f[Gm]ire that heals me\nBe the lo[Eb]ve that keeps me\nHere is my [Bb]heart, here is my [F]heart\n\n{c: Chorus}\n[Gm]Come and fill [Eb]us\nBreak through the [Bb]air, come down on [F]us\n[Gm]Come and fill [Eb]us\nLight of the [Bb]world, flood all of [F]us\n\n{c: Chorus}\nBe the [Gm]fire that heals me\nBe the lo[Eb]ve that keeps me\nHere is my [Bb]heart, here is my [F]heart\n\nRain of [Gm]healing\nFor this [Eb]generation\nRain of [Gm]healing\nFor this [Eb]generation\nRain of h[Gm]ealing\nFor this gen[Eb]eration\nBe the fire[Gm] that heals me\nBe the love [Eb]that keeps me\nHere is my [Bb]heart, here is my [F]heart\n",
              "CHORDPRO",
              { mergeRepeats: true },
            ],
          },
          { name: "(x2) on a section's first line: sung twice", args: ["{c: Pre-Chorus}\nYour [G]name is great\nYour [A]name is strong\n\n{c: Chorus}\n[D]Holy\n[G]Holy\n\n{c: Pre-Chorus}\n(x2)\nYour [G]name is great\nYour [A]name is strong\n", "CHORDPRO", { mergeRepeats: true }] },
          {
            name: "an LRC file: its words in the order sung, its tags as details",
            args: [
              "[ti:Amazing Grace]\n[ar:John Newton]\n[length: 03:12]\n[00:12.34]Amazing grace how sweet the sound\n[00:17.80]That saved a wretch like me\n[00:23.10][01:05.00]I once was lost but now am found\n[00:28.50]Was blind but now I see\n[00:40.00]\n[00:52.00]'Twas grace that taught my heart to fear\n[00:58.00]And grace my fears relieved\n",
              "RAW_TEXT",
              { mergeRepeats: true },
            ],
          },
        ],
      },
      findRepeats: {
        about:
          "A song's sections that repeat an earlier one (issue #231), each with the earlier one and how: the same, every chord moved alike (transposed), at most a third of its chords different (its own, written in the song's key), or a run of its lines. With which of the earlier's lines and chords each of its own is.",
        params: ["song"],
        run: (song: unknown) =>
          findRepeats(read(song)).map(({ ids, ...repeat }) => ({ ...repeat, ids: { sections: Object.fromEntries(ids.sections), lines: Object.fromEntries(ids.lines), chords: Object.fromEntries(ids.chords) } })),
        cases: [{ name: "a chorus sung four ways", args: [REPEATS] }],
      },
      linkRepeats: {
        about: "The song with its repeats linked (issue #231): each repeat gone, its passes now passes of the section it repeats - transposed, with its own chords, or its other lines left out.",
        params: ["song"],
        run: (song: unknown) => {
          const doc = read(song);
          return linkRepeats(doc, findRepeats(doc));
        },
        cases: [{ name: "a chorus sung four ways", args: [REPEATS] }],
      },
      sectionHeading: {
        about: "Whether a line only names a section, in the languages songs come in: its type and its number or letter.",
        params: ["text"],
        run: sectionHeading,
        cases: ["Verse 2", "[Chorus]", "Bridge:", "Strophe 2a", "Refrain", "Pont b", "Pré-refrain", "Coro", "Estribillo 2", "Fin", "Introduction", "Amazing grace", "Allemand.1"].map((text) => ({
          name: JSON.stringify(text),
          args: [text],
        })),
      },
      songToChordPro: {
        about: "A song as a ChordPro file, with its details.",
        params: ["song", "details"],
        run: (song: unknown, details: Parameters<typeof songToChordPro>[1]) => songToChordPro(read(song), details),
        cases: [
          { name: "with its details", args: [SONG, { title: "Amazing Grace", artists: ["John Newton"], composers: ["Traditional"], capo: 2, ccli: "4755360", year: 1779, copyright: "Public domain" }] },
          { name: "a title only", args: [SONG, { title: "Amazing Grace" }] },
        ],
      },
      flowToChordPro: {
        about: "The order a song is sung in, as ChordPro: a section again is a reference to it.",
        params: ["song"],
        run: (song: unknown) => flowToChordPro(read(song)),
        cases: [
          { name: "verse, chorus, chorus", args: [SONG] },
          { name: "passes of their own, written out in full", args: [SONG_WITH_PASSES] },
        ],
      },
    },
  },
  {
    area: "chart",
    about:
      "A song played as its arrangement says, seen through a reader's choices: what every client shows. Transposition, capo shapes, solfège, simpler chords, the arrangement's changes; references the song no longer has are kept as problems, never dropped.",
    functions: {
      renderChart: {
        about:
          "The chart: each pass of the flow (or of the arrangement) with its lines and chords - each shown (label), as it sounds and as a guitarist frets it with the capo (for chord diagrams) - its key and whether the arrangement changes it.",
        params: ["song", "arrangement", "view"],
        run: (song: unknown, arr: unknown, view: Parameters<typeof renderChart>[2]) => renderChart(read(song), arr ? arrangement(arr) : null, view),
        cases: [
          { name: "as written", args: [SONG, null, {}] },
          { name: "a set's own transposition, in solfège", args: [SONG, null, { transposeSteps: 3, notation: "solfege" }] },
          { name: "Nashville numbers, the same with a capo", args: [SONG, null, { notation: "nashville", suggestedCapo: 2, capoDisplay: "shapes" }] },
          { name: "Roman numerals, the same with a capo", args: [SONG, null, { notation: "roman", suggestedCapo: 2, capoDisplay: "shapes" }] },
          { name: "the song's capo suggestion, as shapes", args: [SONG, null, { suggestedCapo: 2, capoDisplay: "shapes" }] },
          { name: "simpler chords, no bass notes, a hidden chord", args: [SONG, null, { preferences: { simplifyChords: true, hideBassNotes: true, hiddenChordIds: ["chd_v2"] } }] },
          { name: "an arrangement", args: [SONG, ARRANGEMENT, {}] },
          { name: "passes of their own: lines left out, their own words and chords, a tone up, and references that are gone", args: [SONG_WITH_PASSES, null, {}] },
          { name: "an arrangement with its capo, as shapes", args: [SONG, ARRANGEMENT, { capoDisplay: "shapes" }] },
        ],
      },
      chartBars: {
        about:
          "A song's bars (issue #238), through its order, as a chord row or grid shows them: from a section's own rhythm, else filled in from the chart - a chord a bar, a sung line at least two bars, a line of chords alone a bar a chord, notes none. Each bar's beats come from its pass's time signature (carried on), each chord with the label the reader sees, and the chord carried on into a bar with no change on beat 1.",
        params: ["song", "view"],
        run: (song: unknown, view: Parameters<typeof renderChart>[2]) => {
          const doc = read(song);
          return chartBars(renderChart(doc, null, view), doc);
        },
        cases: [
          { name: "filled in from the chart", args: [SONG, {}] },
          { name: "transposed, in Nashville numbers", args: [SONG, { transposeSteps: 2, notation: "nashville" }] },
          { name: "passes of their own: lines left out, their own chords", args: [SONG_WITH_PASSES, {}] },
          { name: "a section's own rhythm, a 3/4 pass, an intro of chords alone", args: [BARS_SONG, {}] },
          { name: "bars of their own length: a one-beat pickup and a 2-beat bar, a chord on the and of 2", args: [ODD_BARS_SONG, {}] },
        ],
      },
      barAt: {
        about: "Where a position, in beats from the song's start, falls among its bars (issue #238): the bar, the beat in it (0-based), how far through it, and the chord sounding. Null before the start or past the end.",
        params: ["song", "position"],
        run: (song: unknown, position: number) => {
          const doc = read(song);
          return barAt(chartBars(renderChart(doc), doc), position);
        },
        cases: [
          { name: "the first beat", args: [BARS_SONG, 0] },
          { name: "the and of beat 2 in a bar changing on 3", args: [BARS_SONG, 9.5] },
          { name: "on the change", args: [BARS_SONG, 10] },
          { name: "a bar carrying the chord on", args: [BARS_SONG, 13] },
          { name: "in the 3/4 pass", args: [BARS_SONG, 23.5] },
          { name: "past the end", args: [BARS_SONG, 1000] },
          { name: "before the start", args: [BARS_SONG, -1] },
        ],
      },
      barLyrics: {
        about:
          "The words sung in each bar of a song (issue #238), for a chord grid with the lyrics under its bars: a line's words cut where its chords are pinned, each piece in the bar its chord is in, the words before a line's first chord in its first bar; \"\" for a bar where the words carry on, null for a bar under no line.",
        params: ["song"],
        run: (song: unknown) => {
          const doc = read(song);
          const chart = renderChart(doc);
          return barLyrics(chart, chartBars(chart, doc));
        },
        cases: [
          { name: "filled in from the chart", args: [SONG] },
          { name: "a section's own rhythm, a 3/4 pass, an intro of chords alone", args: [BARS_SONG] },
          {
            name: "bar lines in the words: cut where they stand, the words before a line's first one in the bar before",
            args: [
              {
                ...SONG,
                sections: SONG.sections.map((section, index) =>
                  index === 0 ? { ...section, rhythm: rhythmFromBarLines(section as never, { line_v1: [{ at: 0, chordsBefore: 0, bars: 1 }, { at: 14, chordsBefore: 1, bars: 1 }], line_v3: [{ at: 13, chordsBefore: 0, bars: 2 }] }) } : section,
                ),
              },
            ],
          },
        ],
      },
      barBeatPlaces: {
        about:
          "Where each beat of each bar is sung (issue #238), as the chord grid's ticks show it and the screens follow it: a bar's first beat where its words start, a beat placed by hand where it was put, a chord's beat on its word, the others spread evenly between them, each on the word starting nearest - null when none starts there (a word held over the beat), or for a bar with no words.",
        params: ["song"],
        run: (song: unknown) => {
          const doc = read(song);
          const chart = renderChart(doc);
          return barBeatPlaces(chart, chartBars(chart, doc));
        },
        cases: [
          { name: "filled in from the chart", args: [SONG] },
          { name: "a section's own rhythm, a 3/4 pass, an intro of chords alone", args: [BARS_SONG] },
          { name: "a beat placed by hand", args: [BEAT_SONG] },
        ],
      },
      beatPlaceRange: {
        about:
          "Where a beat of a bar may be put in the lyrics in the chord grid (issue #238), as parts of lines: the first beat moves the bar line within its line, after the bar before's and before the next one's and this bar's chords'; another stays in its bar's words between the beats fixed before and after it. Empty when nowhere.",
        params: ["song", "bar", "beat"],
        run: (song: unknown, bar: number, beat: number) => {
          const doc = read(song);
          const chart = renderChart(doc);
          return beatPlaceRange(chart, chartBars(chart, doc), bar, beat);
        },
        cases: [
          { name: "a beat between the bar line and a chord", args: [BEAT_SONG, 2, 2] },
          { name: "a bar line, before its bar's next chord", args: [BEAT_SONG, 2, 1] },
          { name: "a bar line after the line's first", args: [BEAT_SONG, 4, 1] },
          { name: "a bar under no words: nowhere", args: [BEAT_SONG, 0, 1] },
          { name: "a beat the bar hasn't got", args: [BEAT_SONG, 2, 5] },
        ],
      },
      lineAtPosition: {
        about: "The lyric line sung at a position, in beats from the song's start (issue #238): the last beat placed in the words at or before it in the same pass. Null before its pass's first words, or outside the song.",
        params: ["song", "position"],
        run: (song: unknown, position: number) => {
          const doc = read(song);
          const chart = renderChart(doc);
          const bars = chartBars(chart, doc);
          return lineAtPosition(bars, barBeatPlaces(chart, bars), position);
        },
        cases: [
          { name: "the first words", args: [SONG, 0] },
          { name: "the verse's second line", args: [SONG, 13] },
          { name: "the chorus", args: [SONG, 21] },
          { name: "an intro of chords alone", args: [BARS_SONG, 2] },
          { name: "words held on", args: [BARS_SONG, 14] },
          { name: "past the end", args: [SONG, 1000] },
        ],
      },
      slideAtPosition: {
        about:
          "The slide showing the words sung at a position (issue #238), as lyricSlides cuts the chart, two lines a slide: Follow the music on the screens. The slide of the line sung, else its pass's first (an intro, an instrumental); null outside the song.",
        params: ["song", "position"],
        run: (song: unknown, position: number) => {
          const doc = read(song);
          const chart = renderChart(doc);
          const bars = chartBars(chart, doc);
          return slideAtPosition(chart, bars, barBeatPlaces(chart, bars), position);
        },
        cases: [
          { name: "the first words", args: [SONG, 0] },
          { name: "the verse's second line: the same slide", args: [SONG, 13] },
          { name: "the chorus: its slide", args: [SONG, 21] },
          { name: "an intro of chords alone: its own slide", args: [BARS_SONG, 2] },
          { name: "the chorus", args: [BARS_SONG, 22] },
          { name: "past the end", args: [SONG, 1000] },
        ],
      },
      sungAtPosition: {
        about:
          "How far the words are sung at a position (issue #395), for a screen filling them in: the line, and the place in its text as a lyrics screen shows it (spaces evened out), moving from the letter placed on the beat before to the next one placed in the line (or its end) through the beats between. Null when no line is sung.",
        params: ["song", "position"],
        run: (song: unknown, position: number) => {
          const doc = read(song);
          const chart = renderChart(doc);
          const bars = chartBars(chart, doc);
          return sungAtPosition(chart, bars, barBeatPlaces(chart, bars), position);
        },
        cases: [
          { name: "the first words, on the beat", args: [SONG, 0] },
          { name: "half a beat on", args: [SONG, 0.5] },
          { name: "the verse's second line", args: [SONG, 13.25] },
          { name: "an intro of chords alone", args: [BARS_SONG, 2] },
          { name: "words held on", args: [BARS_SONG, 14] },
          { name: "past the end", args: [SONG, 1000] },
        ],
      },
      rhythmFromBarLines: {
        about:
          "A section's rhythm from bar lines placed in its lyrics (issue #238), as the editor saves them: each bar line starts a bar where it stands (its lyricAnchor), more bars after it when it says so, and the chords up to the next bar line fall in them on the beats their words reach, rounded to the beat and half a beat apart at least; between chords with no words, evenly. Words or chords before the first bar line get a bar of their own. Null without bar lines.",
        params: ["section", "barLines", "beatsPerBar"],
        run: rhythmFromBarLines,
        cases: [
          { name: "a bar line before each chord, the last word held two bars", args: [BAR_LINES_SECTION, { line_a: [{ at: 0, chordsBefore: 0, bars: 1 }, { at: 8, chordsBefore: 1, bars: 1 }, { at: 18, chordsBefore: 2, bars: 1 }, { at: 28, chordsBefore: 3, bars: 2 }], line_b: [{ at: 0, chordsBefore: 0, bars: 1 }] }, 4] },
          { name: "two chords in a bar: the second on the beat its words reach", args: [BAR_LINES_SECTION, { line_a: [{ at: 0, chordsBefore: 0, bars: 1 }, { at: 18, chordsBefore: 2, bars: 1 }] }, 4] },
          { name: "words before the first bar line: a bar of their own; three chords alone in one bar, evenly, in 3/4", args: [BAR_LINES_SECTION, { line_a: [{ at: 8, chordsBefore: 1, bars: 1 }], line_b: [{ at: 0, chordsBefore: 0, bars: 1 }] }, 3] },
          { name: "no bar lines", args: [BAR_LINES_SECTION, {}, 4] },
        ],
      },
      barLinesFromRhythm: {
        about: "A section's bar lines from its rhythm (issue #238), to show and move them in the editor: a bar with a place in the lyrics starts one, the bars after it with none add to its count, and a bar line is placed among chords on the same character by the chords in the bars before it.",
        params: ["section"],
        run: barLinesFromRhythm,
        cases: [
          { name: "a rhythm with a bar carrying the chord on", args: [BARS_SONG.sections[1]] },
          {
            name: "from rhythmFromBarLines: the same bar lines back",
            args: [{ ...BAR_LINES_SECTION, rhythm: rhythmFromBarLines(BAR_LINES_SECTION as never, { line_a: [{ at: 0, chordsBefore: 0, bars: 1 }, { at: 18, chordsBefore: 2, bars: 1 }], line_b: [{ at: 0, chordsBefore: 0, bars: 1 }, { at: 0, chordsBefore: 2, bars: 2 }] }) }],
          },
          { name: "no rhythm", args: [BAR_LINES_SECTION] },
        ],
      },
      suggestedBarLines: {
        about: "Bar lines where the chart's own bars would be (issue #238), a start to move them from: one before each chord, a sung line with one chord or none taking two bars, a line of chords alone a bar a chord, notes none.",
        params: ["section"],
        run: suggestedBarLines,
        cases: [{ name: "a sung line and a line of chords alone", args: [BAR_LINES_SECTION] }],
      },
      recordingBeatPosition: {
        about:
          "Where the music is among a song's bars, in beats from its start, at a moment of a recording (issue #299), from the recording's own beats and downbeats (its bars, as the stem separation's analysis finds them) rather than one tempo. Each of the recording's bars starts one of the song's; between beats it moves evenly; before the first beat and past the last at the nearest beats' pace. Negative before bar 1; null without two beats and a downbeat.",
        params: ["map", "seconds", "bars"],
        run: recordingBeatPosition,
        cases: [
          { name: "steady 120 BPM, bar 2 beat 3", args: [STEADY_MAP, 2.5 + 0.5 * 6, FOUR_BARS] },
          { name: "halfway between two beats", args: [STEADY_MAP, 2.5 + 0.25, FOUR_BARS] },
          { name: "before bar 1: the intro, counted back", args: [STEADY_MAP, 1.5, FOUR_BARS] },
          { name: "slowing down: the same beat, later", args: [SLOWING_MAP, 4.1 + 0.6, FOUR_BARS] },
          { name: "the recording's 2-beat bar: the song's next bar starts with the recording's", args: [ODD_BAR_MAP, 2.5 + 0.5 * 6, FOUR_BARS] },
          { name: "past the last downbeat: bars as long as the last", args: [STEADY_MAP, 2.5 + 0.5 * 13, FOUR_BARS] },
          { name: "past the song's last bar", args: [STEADY_MAP, 2.5 + 0.5 * 20, FOUR_BARS] },
          { name: "one beat: nothing to follow", args: [{ beats: [1], downbeats: [1] }, 2, FOUR_BARS] },
        ],
      },
      recordingSecondsAt: {
        about:
          "Where in a recording a position among the song's bars (in beats from its start) is first heard, from the recording's own beats and downbeats (issue #299): recordingBeatPosition the other way round, to play from a bar of the chord grid. In seconds, to the millisecond; null without two beats and a downbeat.",
        params: ["map", "position", "bars"],
        run: recordingSecondsAt,
        cases: [
          { name: "steady 120 BPM: bar 2 starts a bar after the first downbeat", args: [STEADY_MAP, 4, FOUR_BARS] },
          { name: "slowing down: bar 2, later", args: [SLOWING_MAP, 4, FOUR_BARS] },
          { name: "the recording's 2-beat bar: bar 3 starts at its next downbeat", args: [ODD_BAR_MAP, 8, FOUR_BARS] },
          { name: "the song's start", args: [STEADY_MAP, 0, FOUR_BARS] },
          { name: "one beat: nothing to follow", args: [{ beats: [1], downbeats: [1] }, 4, FOUR_BARS] },
        ],
      },
      editableRhythm: {
        about:
          "A section's rhythm to edit in the chord grid (issue #238): its own, else the bars chartBars fills in from the chart written as a rhythm - each chord a bar on beat 1, a sung line at least two bars, a line of chords alone a bar a chord, two empty bars without lines - each line's first bar placed at its start and the others where their chord's word starts, so the grid shows the same bars and words.",
        params: ["section"],
        run: editableRhythm,
        cases: [
          { name: "filled in from the chart: a sung line and a line of chords alone", args: [BAR_LINES_SECTION] },
          { name: "its own rhythm, as it is", args: [BARS_SONG.sections[1]] },
          { name: "no lines: two empty bars", args: [{ lines: [] }] },
        ],
      },
      moveRhythmChord: {
        about:
          "A chord placed on a beat of a bar in the chord grid (issue #238): 1-based beats, 2.5 the and of 2, kept in order in its bar. Null when the beat isn't in the bar or the chord would pass the one before or after it in the chart.",
        params: ["section", "rhythm", "chordId", "bar", "beat", "beatsPerBar"],
        run: moveRhythmChord,
        cases: [
          { name: "to the and of 2 of its bar", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 0, 2.5, 4] },
          { name: "into the empty bar after", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 1, 3, 4] },
          { name: "past the next chord: refused", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 2, 2, 4] },
          { name: "onto the chord before: refused", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 0, 1, 4] },
          { name: "past the bar's end: refused", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 0, 5, 4] },
          { name: "into the bar before: the bar that started at its word no longer does", args: [BAR_LINES_SECTION, editableRhythm(BAR_LINES_SECTION as never), "chd_a2", 0, 3, 4] },
          { name: "in a bar of 3 beats, the and of 3", args: [BARS_SONG.sections[1], { beatsPerBar: 3, bars: BARS_SONG.sections[1]!.rhythm!.bars }, "chd_v3", 2, 3.5, 4] },
        ],
      },
      moveChordInRhythm: {
        about:
          "A chord dragged to a beat in the chord grid (issue #462). Ripple: it and every chord after it in its section move as much, bars added or taken off at the end, the words' bar lines following their chords. In place: only the chords between the key chords on either side move, spread evenly (whole beats, else halves), the bars staying. Key chords are pinned, or on beat 1 unless unpinned; a chord moved becomes one. Refused with the reason and the chord in the way.",
        params: ["section", "rhythm", "chordId", "bar", "beat", "mode", "beatsPerBar"],
        run: moveChordInRhythm,
        cases: [
          { name: "in place: A to beat 4, alone", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 0, 4, "inPlace", 4] },
          { name: "in place: past the key chord Bm, refused", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 2, 2, "inPlace", 4] },
          { name: "in place: D (a key chord) to beat 2, A spread up to Bm", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v1", 0, 2, "inPlace", 4] },
          { name: "in place: Bm unpinned, D to beat 2: A, with no key chord after it and not in the way, stays", args: [BARS_SONG.sections[1], pinRhythmChord(BARS_SONG.sections[1]!.rhythm!, "chd_v3", false), "chd_v1", 0, 2, "inPlace", 4] },
          { name: "ripple: A a beat later, Bm with it, a bar added", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 0, 4, "ripple", 4] },
          { name: "ripple: onto the chord before, refused", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v2", 0, 1, "ripple", 4] },
        ],
      },
      nudgeChordInRhythm: {
        about: "A chord moved by the arrows in the chord grid (issue #462): by a beat or a bar's length, ripple or in place as moveChordInRhythm. In place can't leave the section; ripple adds bars.",
        params: ["section", "rhythm", "chordId", "by", "mode", "beatsPerBar"],
        run: nudgeChordInRhythm,
        cases: [
          { name: "ripple: Bm a bar later, a bar added", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v3", 4, "ripple", 4] },
          { name: "in place: Bm past the end, refused", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, "chd_v3", 4, "inPlace", 4] },
        ],
      },
      setRhythmBarCount: {
        about: "A section given a number of bars in the chord grid (issue #462): empty bars added at its end, or the last taken off; with chords in them and the section given (issue #475), its chords shared out again over the bars left, in proportion, on whole beats else halves, the words following.",
        params: ["rhythm", "count", "section", "beatsPerBar"],
        run: setRhythmBarCount,
        cases: [
          { name: "two more bars", args: [BARS_SONG.sections[1]!.rhythm, 5] },
          { name: "the bar with Bm taken off, without the section: refused", args: [BARS_SONG.sections[1]!.rhythm, 2] },
          { name: "the bar with Bm taken off: the chords shared out over two bars", args: [BARS_SONG.sections[1]!.rhythm, 2, BARS_SONG.sections[1], 4] },
        ],
      },
      matchingSections: {
        about: "The sections with the same chords in the same order as one (issue #462): with the same words too (a copy, changed with it) or other words (another verse, offered).",
        params: ["sections", "sectionId"],
        run: matchingSections,
        cases: [
          { name: "a verse, its copy and another verse", args: [[BARS_SONG.sections[1], { ...BARS_SONG.sections[1], id: "sec_copy" }, { ...BARS_SONG.sections[1], id: "sec_verse2", lines: [{ ...BARS_SONG.sections[1]!.lines[0]!, id: "line_w1", text: "Other words to sing here" }] }, BARS_SONG.sections[2]], "sec_verse"] },
        ],
      },
      copyRhythmPlacement: {
        about: "One section's bars given to another with the same chords (issue #462): its chords where the first's are, bars of the same lengths, its words placed line for line when the lines match. Null when the chords differ.",
        params: ["from", "rhythm", "to"],
        run: copyRhythmPlacement,
        cases: [
          { name: "to another verse", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, { lines: [{ id: "line_w1", kind: "lyric", text: "Other words to sing here", chords: [{ id: "chd_w1", at: 0, raw: "D" }, { id: "chd_w2", at: 12, raw: "A" }, { id: "chd_w3", at: 20, raw: "Bm" }] }] }] },
          { name: "other chords: null", args: [BARS_SONG.sections[1], BARS_SONG.sections[1]!.rhythm, BARS_SONG.sections[2]] },
        ],
      },
      setRhythmBarBeats: {
        about: "A bar's own length in beats in the chord grid (issue #238): a pickup, a 2/4 bar; null gives it the section's again (and drops the field). Null when one of its chords would fall past its end.",
        params: ["rhythm", "bar", "beats", "beatsPerBar"],
        run: setRhythmBarBeats,
        cases: [
          { name: "an empty bar of 2 beats", args: [BARS_SONG.sections[1]!.rhythm, 1, 2, 4] },
          { name: "a chord on beat 3: 2 beats refused", args: [BARS_SONG.sections[1]!.rhythm, 0, 2, 4] },
          { name: "back to the section's length", args: [{ beatsPerBar: null, bars: [{ chords: [], beats: 2 }] }, 0, null, 4] },
        ],
      },
      insertRhythmBar: {
        about: "An empty bar added in the chord grid (issue #238), before the bar given (at the end with the rhythm's length): the chord before carries on through it.",
        params: ["rhythm", "at"],
        run: insertRhythmBar,
        cases: [
          { name: "before the first: a pickup to give a length", args: [BARS_SONG.sections[1]!.rhythm, 0] },
          { name: "after the last", args: [BARS_SONG.sections[1]!.rhythm, 3] },
        ],
      },
      removeRhythmBar: {
        about: "A bar removed in the chord grid (issue #238): only one with no chord changes, never the last left; its place in the lyrics goes to the bar after when that one has none.",
        params: ["rhythm", "bar"],
        run: removeRhythmBar,
        cases: [
          { name: "the empty bar", args: [BARS_SONG.sections[1]!.rhythm, 1] },
          { name: "a bar with chords: refused", args: [BARS_SONG.sections[1]!.rhythm, 0] },
          { name: "an empty bar placed in the lyrics: the next takes its place", args: [{ beatsPerBar: null, bars: [{ chords: [], lyricAnchor: { lineId: "line_a", at: 0 } }, { chords: [] }] }, 0] },
        ],
      },
      placeRhythmBeat: {
        about:
          "A beat placed in the lyrics in the chord grid (issue #238), or placed by the grid again (null): the first beat moves the bar line (its lyricAnchor) and is never unplaced; another is kept in the bar's beatAnchors, in order. Null when the bar hasn't got that beat.",
        params: ["rhythm", "bar", "beat", "place", "beatsPerBar"],
        run: placeRhythmBeat,
        cases: [
          { name: "beat 2 on a word", args: [BARS_SONG.sections[1]!.rhythm, 0, 2, { lineId: "line_v1", at: 11 }, 4] },
          { name: "beat 4 placed again by the grid", args: [{ beatsPerBar: null, bars: [{ chords: [], beatAnchors: [{ beat: 2, lineId: "line_v1", at: 6 }, { beat: 4, lineId: "line_v1", at: 14 }] }] }, 0, 4, null, 4] },
          { name: "beat 1: the bar line moved", args: [BARS_SONG.sections[1]!.rhythm, 2, 1, { lineId: "line_v1", at: 17 }, 4] },
          { name: "beat 1 can't be unplaced", args: [BARS_SONG.sections[1]!.rhythm, 2, 1, null, 4] },
          { name: "a beat the bar hasn't got", args: [BARS_SONG.sections[1]!.rhythm, 0, 5, { lineId: "line_v1", at: 11 }, 4] },
        ],
      },
      keepPlacedBeats: {
        about:
          "A rhythm worked out again from moved bar lines, keeping what the chord grid placed (issue #238): a bar at the same place in the lyrics (or as many bars after it) with the same chords keeps their beats and its own length.",
        params: ["previous", "next"],
        run: keepPlacedBeats,
        cases: [
          {
            name: "the first bar kept, the moved one worked out again",
            args: [
              { beatsPerBar: null, bars: [{ chords: [{ chordId: "chd_a1", beat: 1 }, { chordId: "chd_a2", beat: 4.5 }], lyricAnchor: { lineId: "line_a", at: 0 }, beats: 5 }, { chords: [{ chordId: "chd_a3", beat: 2 }], lyricAnchor: { lineId: "line_a", at: 18 } }] },
              { beatsPerBar: null, bars: [{ chords: [{ chordId: "chd_a1", beat: 1 }, { chordId: "chd_a2", beat: 3 }], lyricAnchor: { lineId: "line_a", at: 0 } }, { chords: [{ chordId: "chd_a3", beat: 1 }], lyricAnchor: { lineId: "line_a", at: 14 } }] },
            ],
          },
          { name: "nothing placed before", args: [null, BARS_SONG.sections[1]!.rhythm] },
        ],
      },
      effectiveDisplaySettings: {
        about: "A mode's display settings (issue #209): what the Display panel changed for that mode, else the account's chord settings, else a default (Live's text bigger).",
        params: ["account", "saved", "mode"],
        run: effectiveDisplaySettings,
        cases: [
          { name: "nothing changed: the account's, Live bigger", args: [{ chordNotation: "SOLFEGE", chordDiagrams: "GUITAR" }, {}, "LIVE"] },
          { name: "Practice changed its names and size", args: [{ chordNotation: "SOLFEGE" }, { PRACTICE: { chordNotation: "NASHVILLE", textSize: 1.25 }, LIVE: { font: "sans" } }, "PRACTICE"] },
          { name: "chords set apart from the lyrics", args: [null, { LIVE: { textSize: 1.25, chordSize: 2 } }, "LIVE"] },
          { name: "a second row of chords, the capo's shapes, the rest by default", args: [null, { LIVE: { secondRow: { source: "FINGERED", position: "beside" } } }, "LIVE"] },
          { name: "the main row in Nashville numbers, in its own colour and font", args: [{ chordColors: true }, { PRACTICE: { chordNotation: "NASHVILLE", chordColor: "#ff8800", chordFont: "sans", chordWeight: "normal" } }, "PRACTICE"] },
          { name: "a second row side by side, with a wider gap", args: [null, { LIVE: { secondRow: { names: "ROMAN", position: "right", gap: 0.5 } } }, "LIVE"] },
          { name: "a second row turned off keeps its settings", args: [null, { LIVE: { secondRow: { on: false, names: "ROMAN", position: "above" } } }, "LIVE"] },
          { name: "colours by chord type from the account", args: [{ chordColors: true }, null, "LIVE"] },
          { name: "Live shows new notes at once, nothing marked (issue #263)", args: [null, { LIVE: { newNotes: "SHOW", noteMarks: false } }, "LIVE"] },
          { name: "notes in the margin, plain, large, in blue (issue #264)", args: [null, { PRACTICE: { notesPlacement: "margin", notesLook: "plain", notesSize: "L", notesColor: "blue" } }, "PRACTICE"] },
          { name: "diagrams docked at the bottom", args: [{ chordDiagrams: "GUITAR" }, { LIVE: { diagramsPosition: "bottom" } }, "LIVE"] },
          { name: "the bars row turned off in Live (issue #238)", args: [null, { LIVE: { bars: false } }, "LIVE"] },
          { name: "Live's controls floating, some hidden", args: [null, { LIVE: { controls: "floating", controlsPosition: "right", hiddenControls: ["metronome", "transpose"], controlsOpacity: 0.4 } }, "LIVE"] },
          { name: "the Words view line by line, repeats once, small chords, no sections bar (issue #416)", args: [null, { PRACTICE: { wordsSize: 2, wordsLayout: "lines", wordsLabels: "heading", wordsRepeats: "once", wordsInstrumental: false, wordsNext: false, wordsSung: "hide", wordsFill: false, wordsChords: true, structureBar: false } }, "PRACTICE"] },
          { name: "no account settings", args: [null, null, "EDIT"] },
        ],
      },
      mergeDisplaySettings: {
        about: "Changes merged into a user's display settings, mode by mode: a value replaces, null goes back to the account's, a field left out stays.",
        params: ["saved", "changes"],
        run: mergeDisplaySettings,
        cases: [
          { name: "one field changed, one cleared", args: [{ LIVE: { textSize: 2, font: "sans" } }, { LIVE: { textSize: 2.5, font: null } }] },
          { name: "the last one cleared: the mode gone", args: [{ EDIT: { hideChords: true } }, { EDIT: { hideChords: null }, PRACTICE: { columns: "2" } }] },
        ],
      },
      chartChords: {
        about: "The chords a chart plays, each once, in the order they first come (a strip of chord diagrams): as a guitarist frets them with the capo, or as they sound.",
        params: ["song", "view", "as"],
        run: (song: unknown, view: Parameters<typeof renderChart>[2], as: "fretted" | "sounding") => chartChords(renderChart(read(song), null, view), as),
        cases: [
          { name: "as they sound", args: [SONG, {}, "sounding"] },
          { name: "fretted with the capo on 2", args: [SONG, { suggestedCapo: 2 }, "fretted"] },
        ],
      },
      wordDiff: {
        about: "How a linked copy's words differ from its section's (issue #205), word by word: kept, removed (shown greyed out) or added.",
        params: ["before", "after"],
        run: wordDiff,
        cases: [
          { name: "a word replaced", args: ["I once was lost but now am found", "I once was blind but now am found"] },
          { name: "words removed", args: ["My chains are gone, I've been set free", "My chains are gone"] },
          { name: "a word added", args: ["Amazing grace", "Amazing, amazing grace"] },
          { name: "the same", args: ["Grace", "Grace"] },
        ],
      },
      followChords: {
        about: "A line's chords over a copy's new words: on their character where the word is kept, at the start of what replaced their word, or at the next kept word when theirs is removed.",
        params: ["before", "after", "chords"],
        run: followChords,
        cases: [
          { name: "a word replaced before a chord", args: ["I once was lost but now am found", "I once was blind but now am found", [{ id: "a", at: 2 }, { id: "b", at: 17 }, { id: "c", at: 26 }]] },
          { name: "a chord on a replaced word", args: ["I once was lost but now am found", "I once was blind but now am found", [{ id: "a", at: 11 }]] },
          { name: "a chord on a removed word", args: ["My chains are gone now", "My chains now", [{ id: "a", at: 14 }]] },
        ],
      },
      uniquePass: {
        about: "A linked copy made unique: a section of its own with new IDs, its lines left out, its words and chords written in, its chords moved by its transposition (spelt in the key it reaches).",
        params: ["section", "pass", "key"],
        run: (section: unknown, pass: SectionInstance, key: string | null) => {
          let n = 0;
          return uniquePass(read({ ...SONG, sections: [section], flow: [] }).sections[0]!, pass, key, (kind) => `${kind}_new${++n}`);
        },
        cases: [
          {
            name: "words, a chord and a line, a tone up",
            args: [
              SONG.sections[0],
              { id: "fi_x", sectionId: "sec_verse", transpose: 2, hiddenLines: ["line_v2"], lyrics: [{ lineId: "line_v1", text: "Amazing love how sweet the sound" }], chords: [{ chordId: "chd_v2", raw: "Em" }, { chordId: "chd_v5", raw: null }] },
              "G",
            ],
          },
        ],
      },
      sectionChords: {
        about: "Each pass's chords, once each, in the order they come (issue #212): diagrams beside a section, or docked for the section being played.",
        params: ["song", "view", "as"],
        run: (song: unknown, view: Parameters<typeof renderChart>[2], as: "fretted" | "sounding") => renderChart(read(song), null, view).passes.map((pass) => sectionChords(pass, as)),
        cases: [
          { name: "as they sound", args: [SONG, {}, "sounding"] },
          { name: "fretted with the capo on 2", args: [SONG, { suggestedCapo: 2 }, "fretted"] },
        ],
      },
      structureOf: {
        about: "The structure bar: each pass's type, its number among those of its type, and its group.",
        params: ["song", "arrangement"],
        run: (song: unknown, arr: unknown) => structureOf(renderChart(read(song), arr ? arrangement(arr) : null)),
        cases: [
          { name: "the song's flow", args: [SONG, null] },
          { name: "an arrangement", args: [SONG, ARRANGEMENT] },
        ],
      },
      chartSeconds: {
        about: "How long the chart lasts, for autoscroll: the song's duration, or its bars at each pass's tempo (issue #414).",
        params: ["song", "durationSeconds"],
        run: (song: unknown, duration: number | null) => {
          const doc = read(song);
          return chartSeconds(renderChart(doc), duration, doc);
        },
        cases: [
          { name: "a duration given", args: [SONG, 200] },
          { name: "none given", args: [SONG, null] },
          { name: "none given, a section's own rhythm and a 3/4 pass", args: [BARS_SONG, null] },
        ],
      },
      barSeconds: {
        about:
          "How long each bar lasts, in seconds, to pace autoscroll (issue #414): its beats at its pass's tempo (90 BPM without one), the tempo counting its own note, the whole stretched to the song's duration when it has one.",
        params: ["song", "durationSeconds"],
        run: (song: unknown, duration: number | null) => {
          const doc = read(song);
          const chart = renderChart(doc);
          return barSeconds(chart, chartBars(chart, doc), duration);
        },
        cases: [
          { name: "at the tempo", args: [SONG, null] },
          { name: "stretched to a duration", args: [SONG, 200] },
          { name: "a section's own rhythm and a 3/4 pass", args: [BARS_SONG, null] },
        ],
      },
      positionAtSeconds: {
        about: "Where autoscroll is, in beats from the song's start, some seconds into it (issue #414): 0 before, the song's length past its end; secondsAtPosition goes back.",
        params: ["song", "durationSeconds", "seconds"],
        run: (song: unknown, duration: number | null, at: number) => {
          const doc = read(song);
          const chart = renderChart(doc);
          const bars = chartBars(chart, doc);
          const seconds = barSeconds(chart, bars, duration);
          const position = positionAtSeconds(bars, seconds, at);
          return { position, back: secondsAtPosition(bars, seconds, position) };
        },
        cases: [
          { name: "the start", args: [SONG, 200, 0] },
          { name: "partway", args: [SONG, 200, 37.5] },
          { name: "past the end", args: [SONG, 200, 1000] },
          { name: "in the 3/4 pass, at its tempo", args: [BARS_SONG, null, 15] },
        ],
      },
      scrollStops: {
        about: "The song's bars as the lines they're played under, in order (issue #414): what autoscroll keeps in view in turn - a line's bars, or a pass's bars without words.",
        params: ["song"],
        run: (song: unknown) => {
          const doc = read(song);
          return scrollStops(chartBars(renderChart(doc), doc));
        },
        cases: [
          { name: "filled in from the chart", args: [SONG] },
          { name: "a section's own rhythm, an intro of chords alone", args: [BARS_SONG] },
        ],
      },
    },
  },
  {
    area: "arrangements",
    about: "Arrangements following a song: checked against it, and pointed at another song's IDs when one song is folded into another (issue #75).",
    functions: {
      findArrangementProblems: {
        about: "What an arrangement refers to that the song doesn't have.",
        params: ["arrangement", "song"],
        run: (arr: unknown, song: unknown) => findArrangementProblems(arrangement(arr), read(song)),
        cases: [{ name: "a chord that's gone", args: [ARRANGEMENT, SONG] }],
      },
      mapChartIds: {
        about: "One song's section, line and chord IDs mapped to another's: the same ID where both have it, otherwise by content.",
        params: ["from", "to"],
        run: (from: unknown, to: unknown) => mapChartIds(read(from), read(to)),
        cases: [
          { name: "the same song", args: [SONG, SONG] },
          {
            name: "a copy with other IDs",
            args: [
              SONG,
              {
                ...SONG,
                sections: SONG.sections.map((section, s) => ({
                  ...section,
                  id: `sec_copy${s}`,
                  lines: section.lines.map((line, l) => ({ ...line, id: `line_copy${s}${l}`, chords: line.chords.map((chord, c) => ({ ...chord, id: `chd_copy${s}${l}${c}` })) })),
                })),
                flow: [],
              },
            ],
          },
        ],
      },
      remapArrangement: {
        about: "An arrangement pointed at another song through a map (as mapChartIds gives, its Maps as objects); what doesn't map is left, and songRevision 0 asks for a review.",
        params: ["arrangement", "map", "songVersionId"],
        run: (arr: unknown, map: Record<"sections" | "lines" | "chords", Record<string, string>>, songVersionId: string) =>
          remapArrangement(arrangement(arr), { sections: new Map(Object.entries(map.sections)), lines: new Map(Object.entries(map.lines)), chords: new Map(Object.entries(map.chords)) }, songVersionId),
        cases: [
          {
            name: "to a copy",
            args: [ARRANGEMENT, { sections: { sec_verse: "sec_copy0", sec_chorus: "sec_copy1" }, lines: { line_v1: "line_copy00", line_v2: "line_copy01", line_v3: "line_copy02" }, chords: { chd_v3: "chd_copy002", chd_c3: "chd_copy102" } }, "song_2"],
          },
        ],
      },
      arrangementFromChart: {
        about: "How one song is sung, as an arrangement of another (its owner's version, kept when folded): the key difference as transposeSteps, chords and lines changed as overrides, IDs mapped with mapChartIds; null when sung the same.",
        params: ["from", "to", "songVersionId"],
        run: (from: unknown, to: unknown, songVersionId: string) => {
          const a = read(from);
          const b = read(to);
          return arrangementFromChart(a, b, mapChartIds(a, b), songVersionId);
        },
        cases: [
          { name: "the same song", args: [SONG, SONG, "song_2"] },
          {
            name: "in A, with a chord changed",
            args: [
              {
                ...SONG,
                defaults: { ...SONG.defaults, key: "A" },
                sections: [
                  {
                    ...SONG.sections[0],
                    lines: [{ ...SONG.sections[0]!.lines[0], chords: [{ id: "chd_v1", at: 0, raw: "A" }, { id: "chd_v2", at: 18, raw: "A7" }, { id: "chd_v3", at: 28, raw: "Dmaj7" }] }, ...SONG.sections[0]!.lines.slice(1)],
                  },
                  SONG.sections[1],
                ],
              },
              SONG,
              "song_2",
            ],
          },
        ],
      },
    },
  },
  {
    area: "timeline",
    about:
      "The metronome and sync play's timeline (issue #13): only \"beat N at server time T\" crosses the network, and each device plays it on its own clock. Positions are in beats from the start, count-in included; times in ms.",
    functions: {
      applyStageCommand: {
        about:
          "The media operator's timers and message for a set's screens (issues #269, #358): a new timer stopped at its start, reset, started or paused, a minute more or less, then the message. A command is for the timer `timerId` names, else the main one; `timers` lists them all, the main one first, `timer` is the main one alone. Null: a command that can't be read, refused.",
        params: ["stage", "command", "now", "presenting"],
        run: applyStageCommand,
        cases: [
          { name: "a new 5-minute countdown, started", args: [null, { timer: { kind: "countdown", duration: 300 }, run: true }, 10_000] },
          { name: "paused: the time it ran is kept", args: [{ rev: 1, timer: { kind: "countdown", duration: 300, startedAt: 10_000, elapsed: 0 }, message: null }, { run: false }, 70_000] },
          { name: "started again after a pause", args: [{ rev: 2, timer: { kind: "countdown", duration: 300, startedAt: null, elapsed: 60_000 }, message: null }, { run: true }, 100_000] },
          { name: "a minute more on a countdown", args: [{ rev: 2, timer: { kind: "countdown", duration: 300, startedAt: null, elapsed: 60_000 }, message: null }, { add: 60 }, 100_000] },
          { name: "reset while running: from its start, now", args: [{ rev: 3, timer: { kind: "count-up", duration: 0, startedAt: 10_000, elapsed: 5_000 }, message: null }, { reset: true }, 50_000] },
          { name: "a message, then cleared", args: [{ rev: 1, timer: null, message: { text: "Wrap up", at: 1 } }, { message: "  " }, 9_000] },
          { name: "a message sent, the timer kept", args: [{ rev: 1, timer: { kind: "count-up", duration: 0, startedAt: 5, elapsed: 0 }, message: null }, { message: " Next: announcements " }, 9_000] },
          { name: "a duration out of range: refused", args: [null, { timer: { kind: "countdown", duration: 100_000 } }, 0] },
          { name: "a message too long: refused", args: [null, { message: "x".repeat(201) }, 0] },
          { name: "the media hidden on every screen (issue #280), the rest kept", args: [{ rev: 4, timer: null, message: null }, { layers: { show: { media: false } } }, 1_000] },
          { name: "the content cleared on the slide on screen", args: [{ rev: 5, timer: null, message: null }, { layers: { clear: ["content"] } }, 1_000, { itemId: "i1", slide: 2 }] },
          { name: "a layer that can't be read: refused", args: [null, { layers: { show: { logo: false } } }, 0] },
          { name: "a named timer started beside the main one (issue #358)", args: [{ rev: 1, timer: { kind: "count-up", duration: 0, startedAt: 5, elapsed: 0 }, message: null }, { timerId: "t-sermon", timer: { kind: "countdown", duration: 1800, name: " Sermon " }, run: true }, 9_000] },
          {
            name: "a named timer paused, the main one running on",
            args: [{ rev: 2, timer: { kind: "count-up", duration: 0, startedAt: 5, elapsed: 0 }, timers: [{ id: "main", name: "", kind: "count-up", duration: 0, startedAt: 5, elapsed: 0 }, { id: "t-sermon", name: "Sermon", kind: "countdown", duration: 1800, startedAt: 9_000, elapsed: 0 }], message: null }, { timerId: "t-sermon", run: false }, 69_000],
          },
          {
            name: "the main timer taken away, the named one kept",
            args: [{ rev: 3, timer: { kind: "count-up", duration: 0, startedAt: 5, elapsed: 0 }, timers: [{ id: "main", name: "", kind: "count-up", duration: 0, startedAt: 5, elapsed: 0 }, { id: "t-sermon", name: "Sermon", kind: "countdown", duration: 1800, startedAt: null, elapsed: 60_000 }], message: null }, { timer: null }, 70_000],
          },
          { name: "a new main timer goes first", args: [{ rev: 4, timer: null, timers: [{ id: "t-sermon", name: "Sermon", kind: "countdown", duration: 1800, startedAt: null, elapsed: 0 }], message: null }, { timer: { kind: "countdown", duration: 300 } }, 1_000] },
          { name: "a timer id that can't be read: refused", args: [null, { timerId: "a b", timer: { kind: "countdown", duration: 60 } }, 0] },
          { name: "a name too long: refused", args: [null, { timerId: "t-1", timer: { kind: "countdown", duration: 60, name: "x".repeat(41) } }, 0] },
          {
            name: "one timer too many: refused",
            args: [{ rev: 1, timer: null, timers: Array.from({ length: 8 }, (_, i) => ({ id: `t-${i}`, name: `T${i}`, kind: "count-up", duration: 0, startedAt: null, elapsed: 0 })), message: null }, { timerId: "t-9", timer: { kind: "count-up", duration: 0, name: "T9" } }, 0],
          },
        ],
      },
      applyLayersCommand: {
        about:
          "The operator's change to the screens' layers (issues #280, #287): for every screen, or one with `screen`; layers shown or hidden, the title card on or off, layers cleared until the slide on screen changes, or all back to normal (`reset`). A change for every screen applies to the ones with layers of their own too. Null: refused.",
        params: ["layers", "command", "presenting"],
        run: applyLayersCommand,
        cases: [
          { name: "the video and the media hidden on every screen", args: [null, { show: { video: false, media: false } }, null] },
          { name: "the title card on, the media back", args: [{ hidden: ["media"], title: false, cleared: null }, { show: { media: true }, title: true }, null] },
          { name: "the content cleared on slide 2, then the overlays on the same slide", args: [{ hidden: [], title: false, cleared: { layers: ["content"], itemId: "i1", slide: 2 } }, { clear: ["overlays"] }, { itemId: "i1", slide: 2 }] },
          { name: "a clear from another slide is over when the next comes", args: [{ hidden: [], title: false, cleared: { layers: ["content"], itemId: "i1", slide: 1 } }, { clear: ["media"] }, { itemId: "i1", slide: 2 }] },
          { name: "one screen: its own layers, from every screen's", args: [{ hidden: ["video"], title: true, cleared: null }, { screen: "s1", show: { media: false } }, null] },
          { name: "every screen: the ones with their own too", args: [{ hidden: [], title: false, cleared: null, screens: { s1: { hidden: ["media"], title: false, cleared: null } } }, { show: { content: false } }, null] },
          { name: "one screen back to every screen's", args: [{ hidden: [], title: false, cleared: null, screens: { s1: { hidden: ["media"], title: false, cleared: null } } }, { screen: "s1", reset: true }, null] },
          { name: "all back to normal", args: [{ hidden: ["media", "content"], title: true, cleared: null, screens: { s1: { hidden: ["media"], title: false, cleared: null } } }, { reset: true }, null] },
          { name: "a layer that can't be read: refused", args: [null, { show: { base: false } }, null] },
          { name: "a cleared layer that can't be read: refused", args: [null, { clear: ["words"] }, null] },
        ],
      },
      readSyncLayers: {
        about: "A stage's layers as a client reads them (issue #280): anything it can't read left out; the words, background and overlay kept before layers (issue #275) read as the content, the media and the title card.",
        params: ["input"],
        run: readSyncLayers,
        cases: [
          { name: "nothing: every layer, no title card", args: [null] },
          { name: "before layers: the words hidden, the title card on", args: [{ words: false, background: true, overlay: "title" }] },
          { name: "a layer from a later version: left out", args: [{ hidden: ["media", "hologram"], title: false, cleared: null }] },
        ],
      },
      screenLayers: {
        about:
          "What a screen draws now (issue #287): its own layers if the operator gave it some, else every screen's; less what the screen itself never shows (its settings win), less what was cleared while the same slide is on.",
        params: ["layers", "presenting", "screen"],
        run: screenLayers,
        cases: [
          { name: "nothing set: every layer", args: [null, null, null] },
          { name: "cleared on this slide: hidden", args: [{ hidden: [], title: false, cleared: { layers: ["content"], itemId: "i1", slide: 2 } }, { itemId: "i1", slide: 2 }, null] },
          { name: "cleared on the slide before: back", args: [{ hidden: [], title: false, cleared: { layers: ["content"], itemId: "i1", slide: 2 } }, { itemId: "i1", slide: 3 }, null] },
          { name: "a screen with its own layers", args: [{ hidden: [], title: true, cleared: null, screens: { s1: { hidden: ["overlays"], title: false, cleared: null } } }, null, { id: "s1" }] },
          { name: "a screen that never shows the media: not even when the operator shows it", args: [{ hidden: [], title: false, cleared: null }, null, { id: "s2", hidden: ["media"] }] },
        ],
      },
      clockOffset: {
        about: "The server's clock less the device's, from the ping with the shortest round trip; null with none usable.",
        params: ["samples"],
        run: clockOffset,
        cases: [
          { name: "the quickest of three", args: [[{ sent: 1000, at: 5060, received: 1100 }, { sent: 2000, at: 6015, received: 2020 }, { sent: 3000, at: 7090, received: 3200 }]] },
          { name: "a sample from the future is left out", args: [[{ sent: 1000, at: 5000, received: 900 }, { sent: 2000, at: 6010, received: 2020 }]] },
          { name: "none", args: [[]] },
        ],
      },
      deviceTime: {
        about: "A server time on this device's clock.",
        params: ["serverTime", "offset"],
        run: deviceTime,
        cases: [
          { name: "server ahead", args: [10_000, 4_000] },
          { name: "server behind", args: [10_000, -250.5] },
        ],
      },
      metronomePositionAt: {
        about:
          "Where the leader's metronome is at a server time: on from its anchor at the tempo while playing. The tempo counts its note (tempoUnit, issue #377), left out the time signature's default (6/8, 9/8, 12/8: dotted quarters; no time signature: 4/4).",
        params: ["metronome", "serverTime"],
        run: metronomePositionAt,
        cases: [
          { name: "120 bpm, 1.5 s on", args: [{ settings: { tempo: 120 }, playing: true, anchorAt: 10_000, anchorPosition: 4 }, 11_500] },
          { name: "72 bpm, before its anchor", args: [{ settings: { tempo: 72 }, playing: true, anchorAt: 10_000, anchorPosition: 8 }, 9_000] },
          { name: "stopped", args: [{ settings: { tempo: 120 }, playing: false, anchorAt: 0, anchorPosition: 6 }, 99_999] },
          { name: "6/8 at 60, its dotted quarters by default: three beats a second", args: [{ settings: { tempo: 60, numerator: 6, denominator: 8 }, playing: true, anchorAt: 0, anchorPosition: 0 }, 2_000] },
          { name: "6/8 at 60 eighths", args: [{ settings: { tempo: 60, tempoUnit: "1/8", numerator: 6, denominator: 8 }, playing: true, anchorAt: 0, anchorPosition: 0 }, 2_000] },
          { name: "4/4 at 60 half notes", args: [{ settings: { tempo: 60, tempoUnit: "1/2", numerator: 4, denominator: 4 }, playing: true, anchorAt: 0, anchorPosition: 0 }, 2_000] },
        ],
      },
      stemsPositionAt: {
        about: "Seconds into the leader's recording at a server time: on from its anchor at its speed while playing, in the recording's own time.",
        params: ["stems", "serverTime"],
        run: stemsPositionAt,
        cases: [
          { name: "at full speed", args: [{ playing: true, position: 30, anchorAt: 10_000 }, 12_500] },
          { name: "at 80%", args: [{ playing: true, position: 30, anchorAt: 10_000, speed: 0.8 }, 12_500] },
          { name: "paused", args: [{ playing: false, position: 42.5, anchorAt: 0 }, 12_500] },
        ],
      },
      normalizeMetronome: {
        about:
          "Metronome settings made whole and within bounds: the tempo 20-300, a beat level per beat of the bar (accent, medium, normal, mute; issue #384), the player's patterns per time signature, the note the tempo counts (the time signature's own, quarters in 6/8, 9/8, 12/8, eighths in 6/16, 9/16, 12/16).",
        params: ["input"],
        run: normalizeMetronome,
        cases: [
          { name: "nothing", args: [null] },
          { name: "6/8", args: [{ tempo: 90, numerator: 6, denominator: 8 }] },
          { name: "too fast, beats missing", args: [{ tempo: 999, numerator: 3, beats: ["accent"] }] },
          { name: "6/8 in eighths, as asked", args: [{ tempo: 180, tempoUnit: "1/8", numerator: 6, denominator: 8 }] },
          { name: "3/8", args: [{ numerator: 3, denominator: 8 }] },
          { name: "2/2", args: [{ numerator: 2, denominator: 2 }] },
          { name: "12/16", args: [{ numerator: 12, denominator: 16 }] },
          { name: "a note it doesn't know", args: [{ tempoUnit: "1/3" }] },
          { name: "6/8 with the player's own pattern for it", args: [{ numerator: 6, denominator: 8, patterns: { "6/8": ["accent", "mute", "normal", "medium", "mute", "normal"], "4/4": ["accent"] } }] },
          { name: "kept before patterns per time signature", args: [{ numerator: 3, beats: ["accent", "medium", "mute"] }] },
        ],
      },
      defaultBeats: {
        about: "A bar's usual pattern (issue #384): its first beat accented, the first of each other group medium, the rest normal. Compound time (6/8, 9/8, 12/8) in threes, 5 as 3+2, 7 as 2+2+3, other bars one group.",
        params: ["timeSignature"],
        run: defaultBeats,
        cases: [
          { name: "4/4", args: [{ numerator: 4, denominator: 4 }] },
          { name: "3/4", args: [{ numerator: 3, denominator: 4 }] },
          { name: "6/8", args: [{ numerator: 6, denominator: 8 }] },
          { name: "6/4", args: [{ numerator: 6, denominator: 4 }] },
          { name: "12/8", args: [{ numerator: 12, denominator: 8 }] },
          { name: "5/4", args: [{ numerator: 5, denominator: 4 }] },
          { name: "7/8", args: [{ numerator: 7, denominator: 8 }] },
        ],
      },
      changeMetronome: {
        about: "A change to the player's settings (issue #384): a new pattern is kept for its time signature (the usual one forgotten); a new time signature brings the player's pattern for it, else its usual one.",
        params: ["current", "change"],
        run: (current: unknown, change: unknown) => changeMetronome(normalizeMetronome(current as never), change as never),
        cases: [
          { name: "a pattern for 6/8", args: [{ numerator: 6, denominator: 8 }, { beats: ["accent", "mute", "normal", "medium", "mute", "normal"] }] },
          { name: "back to the usual pattern", args: [{ numerator: 6, denominator: 8, patterns: { "6/8": ["accent", "mute", "normal", "medium", "mute", "normal"] } }, { beats: ["accent", "normal", "normal", "medium", "normal", "normal"] }] },
          { name: "6/8 to 6/4", args: [{ numerator: 6, denominator: 8, patterns: { "6/8": ["accent", "mute", "normal", "medium", "mute", "normal"] } }, { denominator: 4 }] },
          { name: "to a time signature with a pattern of the player's", args: [{ patterns: { "3/4": ["accent", "mute", "normal"] } }, { numerator: 3 }] },
        ],
      },
      metronomeForSong: {
        about: "A song's tempo, the note it counts and time signature on top of the player's settings; the pattern is the version's own when it fits the bar, else the player's for that time signature (issue #384).",
        params: ["current", "song"],
        run: (current: unknown, song: unknown) => metronomeForSong(normalizeMetronome(current as never), song as never),
        cases: [
          { name: "a 6/8 song at 71", args: [{}, { tempo: 71, timeSignature: { numerator: 6, denominator: 8 } }] },
          { name: "a 7/8 version's own grouping", args: [{}, { tempo: 90, timeSignature: { numerator: 7, denominator: 8 }, beats: ["accent", "normal", "normal", "medium", "normal", "medium", "normal"] }] },
          { name: "a version's pattern that doesn't fit the bar", args: [{ patterns: { "4/4": ["accent", "normal", "medium", "normal"] } }, { tempo: 120, timeSignature: { numerator: 4, denominator: 4 }, beats: ["accent", "normal", "normal"] }] },
        ],
      },
      beatAt: {
        about: "The bar (negative in the count-in), beat and fraction at a position.",
        params: ["settings", "position"],
        run: beatAt,
        cases: [
          { name: "the start", args: [{ numerator: 4, countIn: 0 }, 0] },
          { name: "bar 2, beat 3 and a half", args: [{ numerator: 4, countIn: 0 }, 6.5] },
          { name: "in a bar of count-in", args: [{ numerator: 4, countIn: 1 }, 2] },
          { name: "after the count-in", args: [{ numerator: 3, countIn: 2 }, 7] },
        ],
      },
      grooveBar: {
        about: "What a bar's drum groove plays (issue #105): its section's style and variation as hits (step, drum, MIDI velocity), the fill on the section's last bar when asked, a crash as a later section starts; nothing in a bar of another time signature.",
        params: ["groove", "bar", "timeSignature"],
        run: (groove: unknown, bar: unknown, timeSignature: unknown) => {
          const played = grooveBar(groove as never, bar as never, timeSignature as never);
          return played && { styleId: played.style.id, steps: played.style.steps, variant: played.variant, fill: played.fill, hits: played.hits };
        },
        cases: [
          { name: "pop-rock, simple, a verse's first bar", args: [{ styleId: "pop-rock", variant: "simple" }, { index: 0, barInPass: 0, barsInPass: 4, beats: 4 }, { numerator: 4, denominator: 4 }] },
          { name: "a chorus starting: the crash", args: [{ styleId: "pop-rock", variant: "full" }, { index: 8, barInPass: 0, barsInPass: 4, beats: 4 }, { numerator: 4, denominator: 4 }] },
          { name: "6/8 ballad, the fill on the last bar", args: [{ styleId: "ballad-6-8", variant: "simple", fill: true }, { index: 7, barInPass: 3, barsInPass: 4, beats: 6 }, { numerator: 6, denominator: 8 }] },
          { name: "a 4/4 style in a 6/8 bar: nothing", args: [{ styleId: "pop-rock", variant: "simple" }, { index: 0, barInPass: 0, barsInPass: 4, beats: 6 }, { numerator: 6, denominator: 8 }] },
        ],
      },
      arrangeBacking: {
        about:
          "The backing band's notes (issue #738): the pad holds each chord to the next change or the section's end, voiced close between G3 and D5 and moved to the nearest notes; the bass plays the chord's bass note (the slash's, else the root) in the octave above E1 on each change, and with the kick where the bar has a groove (held in a ballad or a Light section), on 1 and the middle of the bar without one; the keys (issue #739) play the chord between C4 and G5, moved to the nearest notes, with its bass note between G2 and F#3 on a change - once a bar in a Light or Half-time section, on 1 and the middle in a Simple one or without a groove, every beat in a Full one. A pushed chord is held through the beat it anticipates. Silent before the first chord and on N.C.",
        params: ["bars", "grooves"],
        run: (bars: unknown, grooves: { groove: unknown; bar: unknown; timeSignature: unknown }[] = []) =>
          arrangeBacking(
            bars as never,
            grooves.map((one) => one && grooveBar(one.groove as never, one.bar as never, one.timeSignature as never)),
          ),
        cases: [
          {
            name: "no groove: C, then F and G sharing a bar",
            args: [
              [
                { index: 0, passIndex: 0, start: 0, beats: 4, chords: [{ beat: 1, sounding: "C" }] },
                { index: 1, passIndex: 0, start: 4, beats: 4, chords: [{ beat: 1, sounding: "F" }, { beat: 3, sounding: "G/B" }] },
              ],
            ],
          },
          {
            name: "pop-rock full: the bass with the kick, a push on the and of 4",
            args: [
              [
                { index: 0, passIndex: 0, start: 0, beats: 4, chords: [{ beat: 1, sounding: "Am7" }, { beat: 4.5, sounding: "Fmaj7" }] },
                { index: 1, passIndex: 0, start: 4, beats: 4, chords: [] },
              ],
              [
                { groove: { styleId: "pop-rock", variant: "full" }, bar: { index: 0, barInPass: 0, barsInPass: 2, beats: 4 }, timeSignature: { numerator: 4, denominator: 4 } },
                { groove: { styleId: "pop-rock", variant: "full" }, bar: { index: 1, barInPass: 1, barsInPass: 2, beats: 4 }, timeSignature: { numerator: 4, denominator: 4 } },
              ],
            ],
          },
          {
            name: "6/8, a chord carried into the next section, N.C.",
            args: [
              [
                { index: 0, passIndex: 0, start: 0, beats: 6, chords: [{ beat: 1, sounding: "D" }] },
                { index: 1, passIndex: 1, start: 6, beats: 6, chords: [{ beat: 4, sounding: "N.C." }] },
              ],
            ],
          },
        ],
      },
      clicksBetween: {
        about:
          "The clicks from one position (included) to another (not): each beat at its level (accent, medium, normal; issue #384), muted beats, subdivisions, count-in (the pattern, a muted beat normal). Every beat of the time signature clicks (six in 6/8), split into the subdivision; the tempo's note only sets the speed (issue #377).",
        params: ["settings", "from", "to", "bars"],
        run: (settings: unknown, from: number, to: number, bars?: unknown) => clicksBetween(normalizeMetronome(settings as never), from, to, bars as never),
        cases: [
          { name: "a bar of 4/4", args: [{ tempo: 100, numerator: 4 }, 0, 4] },
          { name: "eighths, a muted beat", args: [{ tempo: 100, numerator: 4, subdivision: 2, beats: ["accent", "mute", "normal", "normal"] }, 0, 2] },
          { name: "a bar of count-in, count-in only", args: [{ tempo: 100, numerator: 2, countIn: 1, countInOnly: true }, 0, 4] },
          { name: "6/8 in dotted quarters: every eighth", args: [{ tempo: 71, tempoUnit: "1/4.", numerator: 6, denominator: 8 }, 0, 6] },
          { name: "6/8 in dotted quarters, the eighths in triplets", args: [{ tempo: 71, tempoUnit: "1/4.", numerator: 6, denominator: 8, subdivision: 3 }, 0, 6] },
          { name: "6/8 in eighths, a bar of count-in", args: [{ tempo: 180, tempoUnit: "1/8", numerator: 6, denominator: 8, countIn: 1 }, 0, 12] },
          { name: "4/4 in half notes", args: [{ tempo: 60, tempoUnit: "1/2" }, 0, 4] },
          { name: "6/8 in quarters: the speed only, every eighth", args: [{ tempo: 71, tempoUnit: "1/4", numerator: 6, denominator: 8 }, 0, 12] },
          { name: "6/8 in dotted eighths: the speed only, every eighth", args: [{ tempo: 71, tempoUnit: "1/8.", numerator: 6, denominator: 8 }, 0, 12] },
          { name: "4/4 in eighths, the second beat muted", args: [{ tempo: 60, tempoUnit: "1/8", beats: ["accent", "mute", "normal", "normal"] }, 0, 3] },
          { name: "4/4 in dotted quarters: the speed only, every quarter", args: [{ tempo: 60, tempoUnit: "1/4." }, 3, 9] },
          { name: "6/8 at 71, its usual pattern: 4 medium", args: [{ tempo: 71, numerator: 6, denominator: 8 }, 0, 6] },
          { name: "a bar of count-in plays the pattern, a muted beat small", args: [{ tempo: 100, numerator: 4, countIn: 1, beats: ["accent", "mute", "medium", "normal"] }, 0, 8] },
          {
            name: "the song's bars: a 6-beat bar in 4/4, the next bar's 1 in step (issue #736)",
            args: [{ tempo: 100, numerator: 4 }, 0, 16, [{ start: 0, beats: 4 }, { start: 4, beats: 6 }, { start: 10, beats: 4 }]],
          },
          {
            name: "the song's bars: a 2-beat bar, a bar of count-in before them, plain bars after the last",
            args: [{ tempo: 100, numerator: 4, countIn: 1 }, 0, 18, [{ start: 0, beats: 4 }, { start: 4, beats: 2 }]],
          },
        ],
      },
      cuesFromSections: {
        about:
          "A recording's sections as an analyser labels them (issue #175), placed on the song's: each label on the next pass of that kind in the flow; one sung more often than written on the last of its kind placed; two choruses in a row two cues; labels it can't place left out.",
        params: ["found", "song"],
        run: (found: Parameters<typeof cuesFromSections>[0], song: unknown) => cuesFromSections(found, read(song)),
        cases: [
          {
            name: "verse, chorus, the chorus again",
            args: [[{ start: 0, label: "start" }, { start: 1.234, label: "verse" }, { start: 20, label: "chorus" }, { start: 35, label: "chorus" }, { start: 50, label: "chorus" }, { start: 60, label: "end" }], SONG],
          },
          { name: "labels in capitals, out of order, an instrumental the song hasn't", args: [[{ start: 30, label: "Chorus" }, { start: 2, label: "VERSE" }, { start: 15, label: "inst" }], SONG] },
          { name: "nothing it can place", args: [[{ start: 0, label: "start" }, { start: 5, label: "bridge" }], SONG] },
        ],
      },
      tapTempo: {
        about: "The tempo from taps (ms); null with too few.",
        params: ["taps"],
        run: tapTempo,
        cases: [
          { name: "steady at 120", args: [[0, 500, 1000, 1500, 2000]] },
          { name: "uneven", args: [[0, 480, 1010, 1490]] },
          { name: "one tap", args: [[0]] },
        ],
      },
    },
  },
  {
    area: "screens",
    about:
      "A set on a big screen (issue #186): the leader and each screen cut a song into the same slides, so only \"this song, slide N\" crosses the network; and the code a screen is paired by.",
    functions: {
      lyricSlides: {
        about: "A chart's sung lines, `size` at a time, pass by pass: no notes, no line without words; a pass without words is one empty slide.",
        params: ["song", "arrangement", "size"],
        run: (song: unknown, arr: unknown, size: number) => lyricSlides(renderChart(read(song), arr ? arrangement(arr) : null), size),
        cases: [
          { name: "two lines at a time, as written", args: [SONG, null, 2] },
          { name: "one at a time", args: [SONG, null, 1] },
          { name: "an arrangement: changed words, an inserted line", args: [SONG, ARRANGEMENT, 2] },
        ],
      },
      lyricSlideLines: {
        about:
          "Every slide's lines with their chords (issue #395), cut as lyricSlides cuts them: each line's words with runs of spaces made one and its ends trimmed, each chord at the character it falls on in those words (on the last one when past the end); each slide's section type.",
        params: ["song", "arrangement", "size"],
        run: (song: unknown, arr: unknown, size: number) =>
          lyricSlideLines(renderChart(read(song), arr ? arrangement(arr) : null), size).map((slide) => ({
            sectionType: slide.sectionType,
            lines: slide.lines.map((line) => ({ text: line.text, chords: line.chords.map((one) => [one.at, one.chord.label]) })),
          })),
        cases: [
          { name: "two lines at a time, as written", args: [SONG, null, 2] },
          { name: "an arrangement: changed words, an inserted line", args: [SONG, ARRANGEMENT, 2] },
        ],
      },
      screenAutoTextSize: {
        about:
          "The words' size when a theme says auto (issue #395): one for the whole song, from its longer lines - the 90th percentile of their lengths, at least 8 - in % of the screen's shorter side: 208 / (length x width x capitals), width 0.72 for condensed and display, 1.2 for mono, capitals 1.15; between 3.2 and 8.5 (8 in capitals), to 2 decimals.",
        params: ["lines", "text"],
        run: screenAutoTextSize,
        cases: [
          { name: "short lines", args: [["Holy", "Holy, holy"], { font: "sans", upperCase: false }] },
          { name: "a song's lines, one very long: it doesn't set the size", args: [["Amazing grace how sweet the sound", "That saved a wretch like me", "I once was lost but now am found", "Was blind but now I see", "Through many dangers, toils and snares, I have already come, and grace will lead me home"], { font: "sans", upperCase: false }] },
          { name: "condensed capitals", args: [["Amazing grace how sweet the sound", "That saved a wretch like me"], { font: "condensed", upperCase: true }] },
          { name: "no words", args: [[], { font: "sans", upperCase: false }] },
        ],
      },
      screenSectionKind: {
        about: "Which kind of section a pass is, for its look (issue #395): chorus for a chorus, pre-chorus or post-chorus; bridge for a bridge; a section typed other by its label; null for the rest.",
        params: ["type", "label"],
        run: screenSectionKind,
        cases: [
          { name: "a chorus", args: ["chorus", null] },
          { name: "a pre-chorus is styled as the chorus", args: ["pre-chorus", "Pre"] },
          { name: "a bridge", args: ["bridge", null] },
          { name: "a verse called Chorus stays a verse", args: ["verse", "Chorus"] },
          { name: "other, labelled Refrain", args: ["other", "Refrain"] },
          { name: "other, labelled Pont", args: ["other", "Pont"] },
          { name: "other, no label", args: ["other", null] },
        ],
      },
      screenWidgetShows: {
        about: "Whether a Song title or Credits widget (issue #398) shows on a song's slide: on every one, the first, the last, or the first and the last.",
        params: ["when", "index", "count"],
        run: screenWidgetShows,
        cases: [
          { name: "every slide", args: ["every", 2, 5] },
          { name: "the first, on the first", args: ["first", 0, 5] },
          { name: "the first, on another", args: ["first", 1, 5] },
          { name: "the last, on the last", args: ["last", 4, 5] },
          { name: "first and last, in the middle", args: ["first-and-last", 2, 5] },
          { name: "first and last, a song of one slide", args: ["first-and-last", 0, 1] },
        ],
      },
      screenShowsChart: {
        about: "Whether a content theme shows the chord chart (issue #398): its Charts display mode, or - as themes before it said - shows set to chart.",
        params: ["theme"],
        run: (theme: unknown) => screenShowsChart(resolveScreenTheme(theme)),
        cases: [
          { name: "the default: the words", args: [{}] },
          { name: "the Charts display mode", args: [{ display: { mode: "chart", chart: { next: 3 } } }] },
          { name: "shows chart, from before the mode", args: [{ shows: "chart", display: { mode: "slides" } }] },
          { name: "a mode from a later version: the words", args: [{ display: { mode: "hologram" } }] },
        ],
      },
      screenTextEffects: {
        about: "A text's effects as drawn (issue #395): its own presets (shadow, outline, glow); none of them set, those its effect stands for - shadow a soft black shadow, outline a thin black outline, glow a soft glow.",
        params: ["text"],
        run: screenTextEffects,
        cases: [
          { name: "before presets: a shadow", args: [{ effect: "shadow", shadow: null, outline: null, glow: null }] },
          { name: "before presets: an outline", args: [{ effect: "outline", shadow: null, outline: null, glow: null }] },
          { name: "presets set: effect ignored", args: [{ effect: "shadow", shadow: { style: "strong", color: "#3b2470" }, outline: { width: "medium", color: "#ffffff" }, glow: null }] },
        ],
      },
      screenChordLabel: {
        about: "A chord over a lyrics screen's words (issue #395): as it sounds, simpler when asked (the triad, no bass), in letters, numbers from the key there, or solfège.",
        params: ["chord", "options"],
        run: screenChordLabel,
        cases: [
          { name: "letters", args: [{ sounding: "Gmaj7/B", key: "D" }, { notation: "letters", simple: false }] },
          { name: "letters, simpler", args: [{ sounding: "Gmaj7/B", key: "D" }, { notation: "letters", simple: true }] },
          { name: "numbers in D", args: [{ sounding: "A7sus4", key: "D" }, { notation: "numbers", simple: false }] },
          { name: "numbers without a key: letters", args: [{ sounding: "Em7", key: null }, { notation: "numbers", simple: false }] },
          { name: "solfège, simpler", args: [{ sounding: "F#m7", key: "D" }, { notation: "solfege", simple: true }] },
        ],
      },
      screenSectionText: {
        about: "A section's text (issue #395): the template's, with what the section's style sets over it - each field its own or the template's; effects set on the section stand with the template's others as presets.",
        params: ["text", "style"],
        run: (text: unknown, style: unknown) => screenSectionText(resolveScreenTheme({ text }).text, style ? ScreenSectionStyleSchema.parse(style) : null),
        cases: [
          { name: "no style: the template's", args: [{ font: "serif", color: "#ffffff" }, null] },
          { name: "a colour and heavier: the rest the template's", args: [{ font: "serif", color: "#ffffff", effect: "shadow" }, { text: { color: "#fde68a", weight: 800 } }] },
          { name: "an outline on the section, the template's shadow kept", args: [{ effect: "shadow" }, { text: { outline: { width: "medium", color: "#3b2470" } } }] },
        ],
      },
      textSlides: {
        about: "A text item's slides (issue #305): its paragraphs, split by a blank line, each one slide of its lines as written, labelled with its title; an empty body is one empty slide.",
        params: ["text"],
        run: textSlides,
        cases: [
          { name: "three paragraphs", args: [{ title: "Welcome", body: "Welcome to church!\nCoffee after the service.\n\nKids go to the hall\n\n\n  Wi-Fi: guests  " }] },
          { name: "Windows line ends, a line of spaces between", args: [{ title: "", body: "One\r\n  \r\nTwo\r\nthree" }] },
          { name: "an empty body", args: [{ title: "Pause", body: "  " }] },
        ],
      },
      slideKey: {
        about:
          "What an item's slides say, in a few characters (issue #247): their count, then a 32-bit FNV-1a hash (base 36) of their lines - each slide's joined by a line feed, the slides by a form feed, hashed as UTF-16 code units. Labels don't count.",
        params: ["slides"],
        run: slideKey,
        cases: [
          { name: "no slides", args: [[]] },
          { name: "two slides", args: [[{ lines: ["Amazing grace", "how sweet the sound"] }, { lines: ["That saved a wretch", "like me"] }]] },
          { name: "a word changed", args: [[{ lines: ["Amazing grace", "how sweet the sound"] }, { lines: ["That saved a soul", "like me"] }]] },
          { name: "the same lines cut differently", args: [[{ lines: ["Amazing grace"] }, { lines: ["how sweet the sound"] }, { lines: ["That saved a wretch", "like me"] }]] },
          { name: "accents and an instrumental", args: [[{ lines: ["Gloire à Dieu"] }, { lines: [] }]] },
        ],
      },
      passageSlides: {
        about:
          "A passage item's slides (issues #301, #310): each verse on slides of its own, or as many together as its template says (never across chapters, each starting with its number), its words on lines of at most 44 characters, 4 lines a slide for one verse and up to 10 for several, labelled with its place; none when its Bible may not be shown on screens.",
        params: ["passage"],
        run: passageSlides,
        cases: [
          {
            name: "verses across two chapters, one printed with the next",
            args: [
              {
                bookName: "John",
                projection: true,
                chapters: [
                  { book: 43, chapter: 3, verses: [{ number: 16, text: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life." }, { number: 17, endNumber: 18, text: "For God sent not his Son." }] },
                  { book: 43, chapter: 4, verses: [{ number: 1, text: "When therefore the Lord knew" }] },
                ],
              },
            ],
          },
          { name: "a word longer than a line", args: [{ bookName: "Psalms", projection: true, chapters: [{ book: 19, chapter: 1, verses: [{ number: 1, text: "Blessed supercalifragilisticexpialidociousandsomewhatlonger man" }] }] }] },
          { name: "its Bible may not be projected", args: [{ bookName: "John", projection: false, chapters: [{ book: 43, chapter: 3, verses: [{ number: 16, text: "For God so loved the world" }] }] }] },
          { name: "no verses", args: [{ bookName: "John", projection: true, chapters: [] }] },
          {
            name: "a template's two verses a slide (issue #310): not across chapters, the last alone",
            args: [
              {
                bookName: "John",
                projection: true,
                template: { id: null, builtIn: "scripture", name: null, versesPerSlide: 2 },
                chapters: [
                  { book: 43, chapter: 3, verses: [{ number: 16, text: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life." }, { number: 17, endNumber: 18, text: "For God sent not his Son." }, { number: 19, text: "And this is the condemnation." }] },
                  { book: 43, chapter: 4, verses: [{ number: 1, text: "When therefore the Lord knew" }, { number: 2, text: "Though Jesus himself baptized not" }] },
                ],
              },
            ],
          },
          {
            name: "filling each slide with whole verses, 5 lines at most (issue #485)",
            args: [{ bookName: "John", projection: true, template: { id: null, builtIn: null, name: "Fill", versesPerSlide: 1, passages: { split: "fill", lines: 5, lineLength: 44, verseLines: false, sentences: false, numbers: "several" } }, chapters: [{ book: 43, chapter: 3, verses: [{ number: 16, text: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life." }, { number: 17, text: "For God sent not his Son into the world to condemn the world; but that the world through him might be saved." }, { number: 18, endNumber: 19, text: "He that believeth on him is not condemned." }, { number: 20, text: "For every one that doeth evil hateth the light." }] }] }],
          },
          {
            name: "numbers always, each verse on its own lines, 30 characters a line (issue #485)",
            args: [{ bookName: "John", projection: true, template: { id: null, builtIn: null, name: "Lines", versesPerSlide: 2, passages: { split: "verses", lines: null, lineLength: 30, verseLines: true, sentences: false, numbers: "always" } }, chapters: [{ book: 43, chapter: 3, verses: [{ number: 16, text: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life." }, { number: 17, text: "For God sent not his Son into the world to condemn the world; but that the world through him might be saved." }, { number: 18, endNumber: 19, text: "He that believeth on him is not condemned." }, { number: 20, text: "For every one that doeth evil hateth the light." }] }] }],
          },
          {
            name: "a long verse going on at a sentence's end, numbers never (issue #485)",
            args: [
              {
                bookName: "Romans",
                projection: true,
                template: { id: null, builtIn: null, name: "Sentences", versesPerSlide: 1, passages: { split: "verses", lines: 3, lineLength: 30, verseLines: false, sentences: true, numbers: "never" } },
                chapters: [{ book: 45, chapter: 8, verses: [{ number: 38, text: "For I am persuaded. That neither death, nor life, nor angels, nor principalities, nor powers, nor things present, nor things to come, nor height, nor depth." }] }],
              },
            ],
          },
        ],
      },
      resolveScreenTheme: {
        about:
          "A screen theme as every client reads it (issue #194, docs/screen-theme-v1.md): what it says over the defaults; a part it can't read falls back to that part's defaults, a field it doesn't know is ignored, and anything that isn't a theme is the default look.",
        params: ["input"],
        run: resolveScreenTheme,
        cases: [
          { name: "nothing: the default look", args: [{}] },
          { name: "a few fields: the rest default", args: [{ text: { font: "elegant", upperCase: true }, motion: { transition: "blur", reveal: "words" } }] },
          { name: "a bad colour: that part's defaults, the rest kept", args: [{ text: { color: "red", font: "serif" }, background: { kind: "aurora", colors: ["#000000", "#6d28d9"] } }] },
          { name: "a font from a later version: the sans (issue #395)", args: [{ text: { font: "some-new-font", weight: 700 }, chords: { font: "jetbrains" } }] },
          { name: "a field from a later version: ignored", args: [{ background: { kind: "waves", shimmer: true }, future: { x: 1 } }] },
          { name: "not a theme", args: ["concert"] },
          {
            name: "a grid (issue #268): a widget of a kind from a later version, or that can't be read, leaves its cells empty",
            args: [{ grid: { columns: 6, rows: 4, widgets: [{ id: "a", kind: "clock", x: 4, y: 0, w: 2, h: 1, options: { seconds: true } }, { id: "b", kind: "weather", x: 0, y: 0, w: 2, h: 2 }, { id: "c", kind: "text", x: 0, y: 3, w: 9, h: 1, style: { color: "blue" } }] } }],
          },
          { name: "a grid that can't be read: none, the words fill the screen", args: [{ grid: { columns: 99 }, text: { font: "serif" } }] },
          {
            name: "layers (issue #280): a base colour, the camera, a widget moved to the overlays, masks - one that can't be read left out",
            args: [{ base: { color: "#102030" }, video: { source: "camera", fit: "contain" }, grid: { widgets: [{ id: "s", kind: "song", layer: "overlays", x: 0, y: 0, w: 4, h: 1 }] }, masks: [{ id: "m1", kind: "window", shape: "ellipse", x: 60, y: 10, w: 30, h: 40, feather: 2 }, { id: "m2", shape: "star" }] }],
          },
        ],
      },
      pickDaySet: {
        about:
          "The set a screen following its owner's schedule shows (issue #274): among today's, the one going on (started within 3 hours, the latest), else the next to start, else the latest that started; none today: null.",
        params: ["sets", "today", "now"],
        run: pickDaySet,
        cases: [
          { name: "none today", args: [[{ id: "a", eventDate: "2026-10-17", startTime: "10:00" }], "2026-10-16", "09:00"] },
          { name: "the only one today, before it starts", args: [[{ id: "a", eventDate: "2026-10-16", startTime: "10:00" }, { id: "b", eventDate: "2026-10-17", startTime: "10:00" }], "2026-10-16", "08:00"] },
          { name: "morning and evening, during the morning one", args: [[{ id: "am", eventDate: "2026-10-16", startTime: "10:00" }, { id: "pm", eventDate: "2026-10-16", startTime: "18:00" }], "2026-10-16", "10:45"] },
          { name: "morning and evening, in the afternoon: the evening one", args: [[{ id: "am", eventDate: "2026-10-16", startTime: "10:00" }, { id: "pm", eventDate: "2026-10-16", startTime: "18:00" }], "2026-10-16", "15:00"] },
          { name: "late at night: the evening one, the latest started", args: [[{ id: "am", eventDate: "2026-10-16", startTime: "10:00" }, { id: "pm", eventDate: "2026-10-16", startTime: "18:00" }], "2026-10-16", "23:30"] },
          { name: "without a time: as if at midnight", args: [[{ id: "a", eventDate: "2026-10-16", startTime: null }], "2026-10-16", "11:00"] },
        ],
      },
      orderScreenSets: {
        about: "The owner's sets as a screen offers them (issue #274): upcoming by date and time, then undated, then the archive, the latest first.",
        params: ["sets", "today"],
        run: (sets: Parameters<typeof orderScreenSets>[0], today: string) => {
          const { upcoming, undated, archive } = orderScreenSets(sets, today);
          return { upcoming: upcoming.map((set) => set.id), undated: undated.map((set) => set.id), archive: archive.map((set) => set.id) };
        },
        cases: [
          {
            name: "a mix",
            args: [
              [
                { id: "next-week", eventDate: "2026-10-23", startTime: "10:00" },
                { id: "today-pm", eventDate: "2026-10-16", startTime: "18:00" },
                { id: "today-am", eventDate: "2026-10-16", startTime: "10:00" },
                { id: "draft", eventDate: null, startTime: null },
                { id: "last-week", eventDate: "2026-10-09", startTime: "10:00" },
                { id: "yesterday", eventDate: "2026-10-15", startTime: null },
              ],
              "2026-10-16",
            ],
          },
        ],
      },
      composeScreenTheme: {
        about:
          "What a screen draws (issue #281): a template's content theme, background theme, effects and layout made into one screen theme; with effects off, none - the background doesn't answer the words. A part it can't read falls back to its defaults.",
        params: ["parts", "options"],
        run: composeScreenTheme,
        cases: [
          {
            name: "elegant words over waves, a pulse with each slide, a clock",
            args: [
              {
                content: { text: { font: "elegant" }, motion: { transition: "fade" } },
                background: { background: { kind: "waves", colors: ["#1e1b4b", "#f97316"] }, reacts: { hue: 0.8 } },
                effects: { reactions: [{ on: "slide", target: "pulse", amount: 0.7 }], text: { animation: "breathe" } },
                template: { tags: ["audience", "lyrics"], grid: { widgets: [{ id: "c", kind: "clock", x: 9, y: 0, w: 3, h: 1 }] } },
              },
              {},
            ],
          },
          { name: "the same, effects off on the screen", args: [{ content: {}, background: { background: { kind: "waves" } }, effects: { reactions: [{ on: "slide", target: "pulse" }] } }, { effects: false }] },
          { name: "the chord chart, for the band", args: [{ content: { shows: "chart", chords: { color: "#facc15" } }, background: {} }, {}] },
          { name: "parts that can't be read: their defaults", args: [{ content: { text: { color: "red" } }, background: "nothing", effects: null }, {}] },
          {
            name: "a template's tweaks over its parts (issue #428): the settings it names, the rest the parts'",
            args: [
              {
                content: { text: { font: "elegant", color: "#fff7e6" } },
                background: { background: { kind: "waves", colors: ["#1e1b4b", "#f97316"], motion: 0.8 } },
                effects: { reactions: [{ on: "slide", target: "pulse", amount: 0.7 }] },
                template: { tweaks: { content: { text: { color: "#ffffff" } }, background: { background: { motion: 0.2 }, reacts: { hue: 1 } }, effects: { reactions: [] } } },
              },
              {},
            ],
          },
          { name: "a part the template kept from when it was saved (issue #428): drawn whatever the part is now", args: [{ content: {}, background: { background: { kind: "waves" } }, template: { look: { background: { background: { kind: "aurora", colors: ["#0b1026", "#22d3ee"] } } } } }, {}] },
          { name: "tweaks that can't be read: left out, the parts as they are", args: [{ content: {}, background: {}, template: { tweaks: { content: "bold", background: { background: { kind: "nope" } } } } }, {}] },
        ],
      },
      splitScreenTheme: {
        about: "A screen theme made before parts (issue #281), split into its content theme, background theme, effects and layout; a background that moved with the song gets effects that pulse with each slide and brighten in a chorus. Composing them again gives the same look.",
        params: ["theme"],
        run: splitScreenTheme,
        cases: [
          { name: "the default look", args: [{}] },
          { name: "a moving background that answers the song, and a grid", args: [{ text: { font: "rounded" }, background: { kind: "aurora", colors: ["#000000", "#6d28d9"], reactive: true }, grid: { widgets: [{ id: "s", kind: "stage", x: 0, y: 0, w: 12, h: 12 }] } }] },
        ],
      },
      readScreenEffects: {
        about: "Effects as a client reads them (issue #281): a reaction it can't read - a trigger or a target from a later version - is left out, the others stay.",
        params: ["input"],
        run: readScreenEffects,
        cases: [
          { name: "nothing: no reactions, the words still", args: [{}] },
          { name: "a reaction to the beat (a later version): left out", args: [{ reactions: [{ on: "beat", target: "pulse" }, { on: "chorus", target: "hue", amount: 0.8 }], text: { animation: "glow", speed: 2 } }] },
        ],
      },
      readScreenTemplate: {
        about: "A template's layout as a client reads it (issues #281, #310, #402): its tags (one it doesn't know left out), its widget grid and masks, how many verses of a passage go on a slide (1 to 10; anything else, one), whether its title and credits are widgets, and what it's made for (a kind it doesn't know left out).",
        params: ["input"],
        run: readScreenTemplate,
        cases: [
          { name: "tags, one from a later version", args: [{ tags: ["stage", "chords", "hologram", "stage"] }] },
          { name: "a mask that can't be read: left out", args: [{ masks: [{ id: "a", shape: "ellipse", x: 10 }, { id: "b", shape: "star" }] }] },
          { name: "three verses a slide, for scripture", args: [{ tags: ["scripture"], versesPerSlide: 3 }] },
          { name: "verses a slide that can't be: one", args: [{ versesPerSlide: 40 }] },
          { name: "its title and credits as widgets (issue #398), kept", args: [{ titleWidgets: true }] },
          { name: "made for scripture (issue #402); a kind from a later version left out", args: [{ madeFor: ["scripture", "lobby", "scripture"] }] },
          { name: "made for decks of slides (issue #682)", args: [{ madeFor: ["slides"] }] },
        ],
      },
      filterScreenTemplates: {
        about: "Templates with all the tags picked (issue #281); none picked, all of them.",
        params: ["templates", "tags"],
        run: filterScreenTemplates,
        cases: [
          { name: "stage", args: [[{ id: "a", tags: ["audience", "lyrics"] }, { id: "b", tags: ["stage", "lyrics"] }, { id: "c", tags: ["stage", "chords"] }], ["stage"]] },
          { name: "stage and chords", args: [[{ id: "a", tags: ["audience", "lyrics"] }, { id: "b", tags: ["stage", "lyrics"] }, { id: "c", tags: ["stage", "chords"] }], ["stage", "chords"]] },
          { name: "none picked", args: [[{ id: "a", tags: ["audience"] }, { id: "b", tags: [] }], []] },
        ],
      },
      screenWidgetLayer: {
        about: "The layer a widget is on (issue #280): its own, else its kind's - the widgets that show the song are content, the others overlays.",
        params: ["widget"],
        run: screenWidgetLayer,
        cases: [
          { name: "the words", args: [{ kind: "stage", layer: null }] },
          { name: "a clock", args: [{ kind: "clock", layer: null }] },
          { name: "the song's details, moved to the overlays", args: [{ kind: "song", layer: "overlays" }] },
        ],
      },
      screenBaseColor: {
        about: "A theme's base colour (issue #280): its own, else its background's first, as before layers.",
        params: ["theme"],
        run: (input: unknown) => screenBaseColor(resolveScreenTheme(input)),
        cases: [
          { name: "the background's first colour", args: [{ background: { kind: "aurora", colors: ["#05010f", "#6d28d9"] } }] },
          { name: "its own", args: [{ base: { color: "#ffffff" }, background: { colors: ["#000000"] } }] },
        ],
      },
      readScreenReport: {
        about:
          "A screen's report about itself (issue #286) as the server keeps it: each field the device's own word, kept short and in range - one it can't read is left out (null), the rest stay. Null: not a report at all.",
        params: ["report"],
        run: readScreenReport,
        cases: [
          {
            name: "a TV stick drawing a shader",
            args: [
              {
                device: { browser: "Chrome 128 on Android 12", model: "Chromecast", cores: 4, memoryGb: 2, width: 1920, height: 1080, pixelRatio: 1, gpu: "Mali-G31", webgl: 2, maxTexture: 8192 },
                drawing: { fps: 41.5, worstMs: 48, scale: 0.64, drawer: "shader", error: null, effects: true },
                uptimeS: 3600,
              },
            ],
          },
          { name: "fields it can't read: left out", args: [{ device: { cores: -2, memoryGb: "lots", webgl: 3, gpu: 12 }, drawing: { drawer: "vulkan", fps: 1e9 }, uptimeS: 1.5 }] },
          { name: "nothing said: all unknown", args: [{}] },
          { name: "not a report", args: ["fast"] },
        ],
      },
      screenTier: {
        about:
          "What a screen can run, from its report (issue #286): minimal without WebGL, under 25 frames a second or with 1 GB or less; limited with WebGL 1, under 50 frames a second or a shader drawn at under 3/4 of its pixels; smooth when it measured itself drawing faster; measuring nothing, limited with 2 GB or less or 2 cores or fewer, else smooth.",
        params: ["report"],
        run: (input: unknown) => screenTier(readScreenReport(input)!),
        cases: [
          { name: "no WebGL", args: [{ device: { webgl: 0, cores: 8, memoryGb: 8 } }] },
          { name: "a shader at 20 fps", args: [{ device: { webgl: 2 }, drawing: { drawer: "shader", fps: 20, scale: 0.3 } }] },
          { name: "a shader at 41 fps", args: [{ device: { webgl: 2 }, drawing: { drawer: "shader", fps: 41, scale: 1 } }] },
          { name: "a shader at 60 fps, drawn at half resolution", args: [{ device: { webgl: 2 }, drawing: { drawer: "shader", fps: 60, scale: 0.5 } }] },
          { name: "a shader at 60 fps, full resolution, on 2 GB", args: [{ device: { webgl: 2, memoryGb: 2, cores: 4 }, drawing: { drawer: "shader", fps: 60, scale: 1 } }] },
          { name: "a still background on 2 GB and 4 cores", args: [{ device: { webgl: 2, memoryGb: 2, cores: 4 } }] },
          { name: "a still background on 8 GB and 2 cores", args: [{ device: { webgl: 2, memoryGb: 8, cores: 2 } }] },
          { name: "a still background on a mini PC", args: [{ device: { webgl: 2, memoryGb: 8, cores: 4 } }] },
          { name: "WebGL 1", args: [{ device: { webgl: 1, memoryGb: 8, cores: 8 } }] },
        ],
      },
      readIsf: {
        about:
          "An ISF shader as every client reads it (issue #297): the JSON header in a comment at its start - its inputs, each with its range and default (a float kept within its range, a colour's channels 0 to 1), the ones a screen fills itself (sv_) marked - and the GLSL after it. An error instead when it can't be used: empty, no header, a header that isn't JSON, an input that isn't a GLSL name or of a type ISF doesn't know, two inputs of one name, several passes.",
        params: ["source"],
        run: readIsf,
        cases: [
          {
            name: "a float, a bool, a colour, a choice and one the screen fills",
            args: [
              '/*{"DESCRIPTION":"Test","CREDIT":"Songverse","CATEGORIES":["Generator"],"INPUTS":[{"NAME":"speed","LABEL":"Speed","TYPE":"float","MIN":0,"MAX":2,"DEFAULT":5},{"NAME":"on","TYPE":"bool","DEFAULT":1},{"NAME":"tint","TYPE":"color","DEFAULT":[1.5,0.5,0]},{"NAME":"mode","TYPE":"long","VALUES":[0,1,2],"LABELS":["A","B","C"],"DEFAULT":1},{"NAME":"sv_hue","TYPE":"float"},{"NAME":"sv_words","TYPE":"image"}]}*/\nvoid main() { gl_FragColor = vec4(1.0); }\n',
            ],
          },
          { name: "no inputs", args: ['/* {} */ void main() {}'] },
          { name: "empty", args: [""] },
          { name: "no header", args: ["void main() {}"] },
          { name: "a header that isn't JSON", args: ["/*{ INPUTS: [] }*/ void main() {}"] },
          { name: "a name GLSL can't take", args: ['/*{"INPUTS":[{"NAME":"2fast","TYPE":"float"}]}*/'] },
          { name: "two of one name", args: ['/*{"INPUTS":[{"NAME":"a","TYPE":"float"},{"NAME":"a","TYPE":"bool"}]}*/'] },
          { name: "a type ISF doesn't know", args: ['/*{"INPUTS":[{"NAME":"a","TYPE":"vec3"}]}*/'] },
          { name: "several passes", args: ['/*{"PASSES":[{"TARGET":"a"},{}]}*/'] },
        ],
      },
      readIsfValues: {
        about:
          "The values a screen gives a shader's controls (issue #297): those saved, kept within range (a choice among its values), else the input's default; the ones a screen fills itself, images and a value of the wrong kind left out.",
        params: ["source", "values"],
        run: (source: string, values: unknown) => {
          const shader = readIsf(source);
          return "error" in shader ? shader : readIsfValues(shader.inputs, values);
        },
        cases: [
          {
            name: "saved, out of range, of the wrong kind, missing",
            args: [
              '/*{"INPUTS":[{"NAME":"speed","TYPE":"float","MIN":0,"MAX":2,"DEFAULT":1},{"NAME":"size","TYPE":"float","MIN":0,"MAX":1,"DEFAULT":0.5},{"NAME":"on","TYPE":"bool","DEFAULT":false},{"NAME":"tint","TYPE":"color","DEFAULT":[0,0,0,1]},{"NAME":"mode","TYPE":"long","VALUES":[0,2],"DEFAULT":0},{"NAME":"sv_pulse","TYPE":"float"},{"NAME":"picture","TYPE":"image"}]}*/',
              { speed: 9, size: "big", on: true, tint: [2, 0.5, 0.25, 1], mode: 1, sv_pulse: 1, gone: 3 },
            ],
          },
          { name: "nothing saved: the defaults", args: ['/*{"INPUTS":[{"NAME":"speed","TYPE":"float","MIN":0,"MAX":2,"DEFAULT":1}]}*/', null] },
        ],
      },
      reactionLevel: {
        about:
          "A reaction's level some ms after it was set off (issue #324): up to its amount over `rise` (smoothstep), then back to 0 over `fall` as (1 - x)^2; without times, at once and over 1400 ms. 0 before and after.",
        params: ["ms", "reaction"],
        run: reactionLevel,
        cases: [
          { name: "no times, at once", args: [0, { amount: 0.8 }] },
          { name: "no times, half way down", args: [700, { amount: 0.8 }] },
          { name: "half way up a rise", args: [75, { amount: 1, rise: 150, fall: 600 }] },
          { name: "at its top", args: [150, { amount: 1, rise: 150, fall: 600 }] },
          { name: "half way down a fall", args: [450, { amount: 1, rise: 150, fall: 600 }] },
          { name: "over", args: [750, { amount: 1, rise: 150, fall: 600 }] },
          { name: "not yet", args: [-10, { amount: 1 }] },
        ],
      },
      shaderControlValue: {
        about:
          "A shader spec control's value now (issue #324, docs/screen-shader-spec.md): the theme's, pushed by the reaction that drives it (its level times the control's share of the range: brightness a half, hue a third, density and size 0.4, scale 0.07), kept within the shader's range. A control no reaction drives, or a name the spec doesn't have, as it is.",
        params: ["name", "base", "range", "levels"],
        run: shaderControlValue,
        cases: [
          { name: "brightness, half lifted", args: ["sv_brightness", 0.4, { min: 0, max: 1 }, { brightness: 0.5 }] },
          { name: "brightness, past its top", args: ["sv_brightness", 0.8, { min: 0, max: 1 }, { brightness: 1 }] },
          { name: "hue: a third of a turn at most", args: ["sv_hue", 0.1, { min: 0, max: 1 }, { hue: 1 }] },
          { name: "scale, in the shader's own range", args: ["sv_scale", 1, { min: 0.5, max: 2 }, { scale: 1 }] },
          { name: "contrast: no reaction drives it", args: ["sv_contrast", 0.7, { min: 0, max: 1 }, { brightness: 1 }] },
          { name: "a shader's own control", args: ["speed", 0.3, { min: 0, max: 2 }, { movement: 1 }] },
        ],
      },
      advanceShaderClock: {
        about:
          "A shader's clock a frame later (issue #324): time runs at the theme's motion (0.5 the shader's own pace) times 1 + 4 x the movement level, added frame by frame so a change of pace never jumps; the turn (degrees) at the theme's spin plus 90 a second x the rotation level, kept within one turn.",
        params: ["clock", "ms", "theme", "levels"],
        run: advanceShaderClock,
        cases: [
          { name: "the shader's own pace", args: [{ time: 10, turn: 0, speed: 1 }, 500, { motion: 0.5, spin: 0 }, {}] },
          { name: "ten minutes in, a full movement kick: a frame five times longer, no jump", args: [{ time: 600, turn: 0, speed: 1 }, 20, { motion: 0.5, spin: 0 }, { movement: 1 }] },
          { name: "still", args: [{ time: 4, turn: 30, speed: 0 }, 1000, { motion: 0, spin: 0 }, { movement: 1 }] },
          { name: "spinning backwards, and a rotation kick", args: [{ time: 0, turn: 10, speed: 1 }, 1000, { motion: 0.5, spin: -20 }, { rotation: 0.5 }] },
          { name: "past a whole turn", args: [{ time: 0, turn: 350, speed: 1 }, 1000, { motion: 0.5, spin: 30 }, {}] },
        ],
      },
      placeScreenWidget: {
        about: "Where a client draws a widget (issue #268): its cells kept inside the grid, whatever the template says.",
        params: ["widget", "grid"],
        run: placeScreenWidget,
        cases: [
          { name: "inside: as it is", args: [{ x: 2, y: 1, w: 3, h: 2 }, { columns: 12, rows: 12 }] },
          { name: "past the right and bottom edges: cut to fit", args: [{ x: 10, y: 11, w: 5, h: 4 }, { columns: 12, rows: 12 }] },
          { name: "starting outside a smaller grid: its last cell", args: [{ x: 20, y: 20, w: 2, h: 2 }, { columns: 6, rows: 4 }] },
        ],
      },
      screenQrPayload: {
        about: "What a QR code widget encodes (issue #289): an address as it is, an event as an iCalendar VEVENT, a contact as a vCard 3.0, a Wi-Fi network as WIFI:. Null while there's nothing to encode.",
        params: ["widget"],
        run: (widget: unknown) => screenQrPayload(ScreenWidgetSchema.parse(widget).options.qr),
        cases: [
          { name: "an address", args: [{ id: "q", kind: "qr-code", x: 0, y: 0, w: 1, h: 1, options: { qr: { url: " https://example.org/give " } } }] },
          { name: "nothing yet", args: [{ id: "q", kind: "qr-code", x: 0, y: 0, w: 1, h: 1 }] },
          { name: "an event, with a comma in its place", args: [{ id: "q", kind: "qr-code", x: 0, y: 0, w: 1, h: 1, options: { qr: { kind: "event", title: "Youth night", start: "2026-11-06T19:30", end: "2026-11-06T22:00", place: "Hall B, Main St" } } }] },
          { name: "an event without a start: nothing", args: [{ id: "q", kind: "qr-code", x: 0, y: 0, w: 1, h: 1, options: { qr: { kind: "event", title: "Youth night" } } }] },
          { name: "a contact", args: [{ id: "q", kind: "qr-code", x: 0, y: 0, w: 1, h: 1, options: { qr: { kind: "contact", name: "Welcome desk", phone: "+33 1 23 45 67 89", email: "hello@example.org", organization: "Our church" } } }] },
          { name: "a Wi-Fi network, its password escaped", args: [{ id: "q", kind: "qr-code", x: 0, y: 0, w: 1, h: 1, options: { qr: { kind: "wifi", ssid: "Guests", password: "pa;ss:word" } } }] },
          { name: "an open Wi-Fi network", args: [{ id: "q", kind: "qr-code", x: 0, y: 0, w: 1, h: 1, options: { qr: { kind: "wifi", ssid: "Lobby", security: "nopass" } } }] },
        ],
      },
      screenSlideCount: {
        about: "Where the Slide count widget says the screens are (issue #289): the slide shown out of the song's, or out of the whole set's. Null when nothing's shown.",
        params: ["scope", "counts", "item", "slide"],
        run: screenSlideCount,
        cases: [
          { name: "the song's", args: ["song", [4, 6, 3], 1, 2] },
          { name: "the set's", args: ["set", [4, 6, 3], 1, 2] },
          { name: "the first slide of the set", args: ["set", [4, 6, 3], 0, 0] },
          { name: "an item without words, nothing shown", args: ["set", [4, 0, 3], 1, 0] },
          { name: "a slide past the song's end: nothing", args: ["song", [4], 0, 9] },
        ],
      },
      screenLayoutPresets: {
        about: "The ready-made grids a template's layout starts from (issue #268), by id.",
        params: ["id"],
        run: (id: string) => SCREEN_LAYOUT_PRESETS.find((one) => one.id === id)?.grid ?? null,
        cases: SCREEN_LAYOUT_PRESETS.map((one) => ({ name: one.id, args: [one.id] })),
      },
      readScreenTimer: {
        about:
          "What a countdown or count up widget shows (issue #268): its seconds, past zero or not, near the end or not, running or not - from the operator's timer, a length from when the set item came on, a time of day, or the song on screen. Null when there's nothing to count.",
        params: ["widget", "context"],
        run: (widget: unknown, context: Parameters<typeof readScreenTimer>[1]) => readScreenTimer(ScreenWidgetSchema.parse(widget), context),
        cases: [
          { name: "the operator's countdown, running", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1 }, { now: 100_000, itemStartedAt: null, localMidnight: 0, operator: { kind: "countdown", duration: 300, startedAt: 40_000, elapsed: 10_000 } }] },
          { name: "the operator's countdown, paused near the end: warned", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1 }, { now: 100_000, itemStartedAt: null, localMidnight: 0, operator: { kind: "countdown", duration: 300, startedAt: null, elapsed: 250_500 } }] },
          { name: "the operator's countdown, past zero: counting on", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1 }, { now: 400_000, itemStartedAt: null, localMidnight: 0, operator: { kind: "countdown", duration: 300, startedAt: 0, elapsed: 0 } }] },
          { name: "past zero, holding at 0:00", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1, options: { overtime: "stop" } }, { now: 400_000, itemStartedAt: null, localMidnight: 0, operator: { kind: "countdown", duration: 300, startedAt: 0, elapsed: 0 } }] },
          { name: "no operator timer: nothing to show", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1 }, { now: 1000, itemStartedAt: null, localMidnight: 0, operator: null }] },
          {
            name: "a widget naming a timer (issue #358): that one, any case",
            args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1, options: { timer: "sermon" } }, { now: 100_000, itemStartedAt: null, localMidnight: 0, operator: { kind: "count-up", duration: 0, startedAt: 0, elapsed: 0 }, timers: [{ id: "main", name: "", kind: "count-up", duration: 0, startedAt: 0, elapsed: 0 }, { id: "t-1", name: "Sermon", kind: "countdown", duration: 1800, startedAt: 40_000, elapsed: 0 }] }],
          },
          {
            name: "a widget naming a timer that isn't running: nothing to show",
            args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1, options: { timer: "Offering" } }, { now: 100_000, itemStartedAt: null, localMidnight: 0, operator: { kind: "countdown", duration: 300, startedAt: 0, elapsed: 0 }, timers: [{ id: "main", name: "", kind: "countdown", duration: 300, startedAt: 0, elapsed: 0 }] }],
          },
          {
            name: "an unnamed widget with no main timer: the first named one",
            args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1 }, { now: 100_000, itemStartedAt: null, localMidnight: 0, operator: null, timers: [{ id: "t-1", name: "Sermon", kind: "countdown", duration: 1800, startedAt: 40_000, elapsed: 0 }] }],
          },
          { name: "a length from when the item came on", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1, options: { source: "duration", duration: 120 } }, { now: 90_000, itemStartedAt: 30_000, localMidnight: 0, operator: null }] },
          { name: "until a time of day", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1, options: { source: "until", until: "10:30" } }, { now: 1_000_000 + 10 * 3_600_000, itemStartedAt: null, localMidnight: 1_000_000, operator: null }] },
          { name: "a count up since the song came on", args: [{ id: "t", kind: "count-up", x: 0, y: 0, w: 1, h: 1, options: { source: "song" } }, { now: 200_000, itemStartedAt: 75_000, localMidnight: 0, operator: null }] },
          { name: "the operator's count up", args: [{ id: "t", kind: "count-up", x: 0, y: 0, w: 1, h: 1 }, { now: 200_000, itemStartedAt: null, localMidnight: 0, operator: { kind: "count-up", duration: 0, startedAt: 100_000, elapsed: 5_000 } }] },
        ],
      },
      timerColors: {
        about: "A countdown's or count up's colours by time (issue #272): its break points when it has some, else amber near the end and red past zero; null for its own.",
        params: ["widget", "reading"],
        run: (widget: unknown, reading: Parameters<typeof timerColors>[1]) => timerColors(ScreenWidgetSchema.parse(widget), reading),
        cases: [
          { name: "no break points, near the end: amber", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1 }, { seconds: 30, overtime: false, warn: true, running: true }] },
          { name: "no break points, past zero: red", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1 }, { seconds: 4, overtime: true, warn: false, running: true }] },
          ...[400, 200, 45, 0].map((seconds) => ({
            name: `break points at 5:00 and 1:00, ${seconds} s left`,
            args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1, options: { breakpoints: [{ at: 300, color: "#f59e0b" }, { at: 60, color: "#ffffff", background: "#dc2626" }] } }, { seconds, overtime: false, warn: false, running: true }],
          })),
          { name: "break points, past zero: the lowest", args: [{ id: "t", kind: "countdown", x: 0, y: 0, w: 1, h: 1, options: { breakpoints: [{ at: 300, color: "#f59e0b" }, { at: 60, color: "#ef4444" }] } }, { seconds: 12, overtime: true, warn: false, running: true }] },
          { name: "a count up past 10:00", args: [{ id: "t", kind: "count-up", x: 0, y: 0, w: 1, h: 1, options: { breakpoints: [{ at: 300, color: "#f59e0b" }, { at: 600, background: "#dc2626" }] } }, { seconds: 700, overtime: false, warn: false, running: true }] },
          { name: "a count up not there yet", args: [{ id: "t", kind: "count-up", x: 0, y: 0, w: 1, h: 1, options: { breakpoints: [{ at: 300, color: "#f59e0b" }] } }, { seconds: 100, overtime: false, warn: false, running: true }] },
        ],
      },
      formatTimer: {
        about: "Seconds as a timer shows them: m:ss, h:mm:ss past an hour, a + in front past zero.",
        params: ["seconds", "overtime"],
        run: formatTimer,
        cases: [
          { name: "under a minute", args: [42, false] },
          { name: "minutes", args: [245, false] },
          { name: "past an hour", args: [3723, false] },
          { name: "past zero", args: [65, true] },
        ],
      },
      screenThemeTemplates: {
        about: "The built-in themes, by id, in full: a client that offers them shows these.",
        params: ["id"],
        run: (id: string) => SCREEN_THEME_TEMPLATES.find((one) => one.id === id)?.theme ?? null,
        cases: SCREEN_THEME_TEMPLATES.map((one) => ({ name: one.id, args: [one.id] })),
      },
      screenThemeContrast: {
        about: "The lowest contrast between a theme's words and what's under them (WCAG 2, 1 to 21); an outline, shadow or glow counts as half again. An editor warns under 4.5.",
        params: ["theme"],
        run: (input: unknown) => screenThemeContrast(resolveScreenTheme(input)),
        cases: [
          { name: "white on black", args: [{}] },
          { name: "dark grey on black, no effect", args: [{ text: { color: "#333333", effect: "none" } }] },
          { name: "a moving background's lights, darkened", args: [{ text: { effect: "none" }, background: { kind: "aurora", colors: ["#05010f", "#facc15", "#ffffff"], dim: 0.3 } }] },
          { name: "a picture: mid-grey under the words unless darkened", args: [{ text: { effect: "none" }, background: { kind: "image", media: "asset1", dim: 0.5 } }] },
        ],
      },
      sectionEnergy: {
        about: "How lively a part is, from its label, for a background that warms up in a chorus: high, mid or low.",
        params: ["label"],
        run: sectionEnergy,
        cases: ["Chorus", "Refrain 2", "Bridge", "Pre-chorus", "Verse 1", null].map((label) => ({ name: String(label), args: [label] })),
      },
      normalizeScreenCode: {
        about: "A pairing code as typed, as it's kept: upper case, no spaces or dashes; null when it can't be one.",
        params: ["input"],
        run: (input: string) => normalizeScreenCode(input),
        cases: [
          { name: "as shown", args: ["K7Q-M3X"] },
          { name: "typed in lower case with a space", args: ["k7q m3x"] },
          { name: "a letter it never uses (O)", args: ["K7Q-O3X"] },
          { name: "too short", args: ["K7QM"] },
        ],
      },
      screenCodeFromQr: {
        about: "The pairing code in what a screen's QR code holds (issue #406): its /screens?code= link or the code alone; null for any other QR code.",
        params: ["text"],
        run: (text: string) => screenCodeFromQr(text),
        cases: [
          { name: "the screen's pairing link", args: ["https://songverse.top/screens?code=K7QM3X"] },
          { name: "a link with a trailing slash", args: ["https://songverse.top/screens/?code=k7q-m3x"] },
          { name: "the code alone", args: ["K7Q-M3X"] },
          { name: "another site's link", args: ["https://example.com/?code=K7QM3X"] },
          { name: "a ticket or any other text", args: ["Hello there"] },
        ],
      },
    },
  },
  {
    area: "chord-rows",
    about: "Rows of chords over the lyrics (issue #230): what each row shows for a chord, from the chord as it sounds or the shape played with the capo.",
    functions: {
      chordRowLabel: {
        about:
          "A chord's name in a row: letters or solfège of the sounding chord, or of the capo's shape when the row says so and there's a capo; Nashville numbers and Roman numerals from the sounding chord in the key sung at that point, capo or not; a diagram row gives the chord to draw.",
        params: ["chord", "row", "capo"],
        run: chordRowLabel,
        cases: (() => {
          const chord = { sounding: "A", fretted: "G", key: "A" };
          return [
            { name: "letters, sounding", args: [chord, { names: "LETTERS", source: "SOUNDING" }, 2] },
            { name: "letters, the capo's shape", args: [chord, { names: "LETTERS", source: "FINGERED" }, 2] },
            { name: "the capo's shape without a capo: the sounding chord", args: [{ sounding: "A", fretted: "A", key: "A" }, { names: "LETTERS", source: "FINGERED" }, null] },
            { name: "solfège of the shape", args: [chord, { names: "SOLFEGE", source: "FINGERED" }, 2] },
            { name: "Nashville: the same with the capo", args: [{ sounding: "E", fretted: "D", key: "A" }, { names: "NASHVILLE", source: "FINGERED" }, 2] },
            { name: "Roman numerals", args: [{ sounding: "F#m", fretted: "Em", key: "A" }, { names: "ROMAN", source: "SOUNDING" }, 2] },
          ];
        })(),
      },
      prettyChord: {
        about: "A chord or key as it's shown: # and b as ♯ and ♭ - a b after a note (letter or solfège) or before a number; any other b is a letter.",
        params: ["text"],
        run: prettyChord,
        cases: ["F#m7b5", "Bb/D", "Ebsus4", "C#7#9", "Sib", "Fa#m", "b7m7b5", "♭VII7", "Bbm(maj7)", "Absus2", "C/Bb", "Dbadd9"].map((text) => ({ name: JSON.stringify(text), args: [text] })),
      },
      chordRowShowsShapes: {
        about: "Whether a row names the capo's shapes (shown in italics): only with a capo, and not for numbers or numerals.",
        params: ["row", "capo"],
        run: chordRowShowsShapes,
        cases: [
          { name: "letters, shapes, a capo", args: [{ names: "LETTERS", source: "FINGERED" }, 3] },
          { name: "no capo", args: [{ names: "LETTERS", source: "FINGERED" }, null] },
          { name: "Nashville", args: [{ names: "NASHVILLE", source: "FINGERED" }, 3] },
        ],
      },
    },
  },
  {
    area: "lyrics-search",
    about: "Finding a song by its words (issue #221): its sung lines, how a search is read, and the line it finds.",
    functions: {
      lyricsLines: {
        about: "A song's sung lines in order, with their ids: no chords, notes or empty lines; a line sung again only the first time.",
        params: ["document"],
        run: (json: unknown) => lyricsLines(read(json)),
        cases: [
          {
            name: "a chorus written out twice, a note, an empty line",
            args: [
              {
                $schema: "song-document/v2",
                revision: 1,
                defaults: {},
                sections: [
                  { id: "c1", type: "chorus", lines: [{ id: "l1", text: "My chains are gone,  I've been set free", chords: [{ id: "k1", at: 3, raw: "C" }] }, { id: "l2", kind: "note", text: "Softly" }] },
                  { id: "v1", type: "verse", lines: [{ id: "l3", text: "" }, { id: "l4", text: "Amazing grace" }] },
                  { id: "c2", type: "chorus", lines: [{ id: "l5", text: "My chains are gone, I've been set free" }] },
                ],
                flow: [],
              },
            ],
          },
        ],
      },
      lyricsSearchText: {
        about: "What's kept to search a song's words: its sung lines folded (case, accents, apostrophes, punctuation), one per line.",
        params: ["document"],
        run: (json: unknown) => lyricsSearchText(read(json)),
        cases: [{ name: "accents, apostrophes and punctuation", args: [{ $schema: "song-document/v2", revision: 1, defaults: {}, sections: [{ id: "s", type: "verse", lines: [{ id: "a", text: "Ô Seigneur, c'est Toi!" }, { id: "b", text: "Cœur — à cœur" }] }], flow: [] }] }],
      },
      parseLyricsQuery: {
        about: "A lyrics search as typed: its words and quoted phrases, folded; null under three letters.",
        params: ["query"],
        run: parseLyricsQuery,
        cases: ["chains free", '"chains are gone" free', "Élévation", "I've", "ab", "a b c", "«set free»"].map((query) => ({ name: JSON.stringify(query), args: [query] })),
      },
      matchLyrics: {
        about: "The line that matches: every word and phrase in order, not necessarily next to each other; the closest together, then the first. Where the words are, in the line's own text.",
        params: ["query", "lines"],
        run: matchLyrics,
        cases: (() => {
          const lines = [
            { id: "l1", text: "Amazing grace, how sweet the sound" },
            { id: "l2", text: "My chains are gone, I've been set free" },
            { id: "l3", text: "Free, my chains are gone, they're free" },
            { id: "l4", text: "Élévation, cœur à cœur" },
          ];
          return [
            { name: "words in order, apart", args: ["chains free", lines] },
            { name: "an exact phrase", args: ['"set free"', lines] },
            { name: "words out of order: none", args: ["free sweet", lines] },
            { name: "accents and ligatures ignored", args: ["elevation coeur", lines] },
            { name: "an apostrophe left out", args: ["ive been", lines] },
            { name: "too short", args: ["my", lines] },
          ];
        })(),
      },
    },
  },
  {
    area: "songbooks",
    about: "Finding a song by the number people call out (issues #48, #213): how a search reads as a songbook reference, and the order songbook entries come in for it.",
    functions: {
      readCatalogLinks: {
        about:
          "A catalogue entry's Links as written in a file (issue #210): addresses split on semicolons, spaces and new lines, each read for its service by its host (YouTube, Spotify, Apple Music, Deezer) and kept as the address rebuilt from its ID, repeats dropped; any other is refused.",
        params: ["text"],
        run: readCatalogLinks,
        cases: [
          "https://youtu.be/dQw4w9WgXcQ?t=30; https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          "open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC https://music.apple.com/us/album/x/1440833098?i=1440833530",
          "https://www.deezer.com/fr/track/3135556\nhttps://example.com/song",
          "",
        ].map((text) => ({ name: JSON.stringify(text), args: [text] })),
      },
      songbookReferences: {
        about: "The ways a search reads as a songbook entry, most likely first: a book (abbreviation or part of its name) and a code; none without a digit.",
        params: ["query"],
        run: songbookReferences,
        cases: ["HY 42", "HY42", "Hymns 42", "42", "A-17", "Hymns FR-092", "grace"].map((query) => ({ name: JSON.stringify(query), args: [query] })),
      },
      rankSongbookHits: {
        about:
          "Entries for a search by number, in the order shown, each with how it matched: exactly that number, then numbers starting with it, then containing it (from two digits), each group in number order then by songbook; a number with letters matches on its digits; a book keeps all three to it.",
        params: ["query", "entries"],
        run: rankSongbookHits,
        cases: (() => {
          const jem = { name: "J'aime l'Éternel", abbreviation: "JEM" };
          const hy = { name: "Hymns", abbreviation: "HY" };
          const entries = [
            ...["58", "580", "5800", "581", "158", "258", "12a", "12", "058b"].map((entryCode) => ({ entryCode, songbook: jem })),
            ...["58", "1058"].map((entryCode) => ({ entryCode, songbook: hy })),
          ];
          return [
            { name: "a number", args: ["58", entries] },
            { name: "a book and a number", args: ["JEM 58", entries] },
            { name: "run together", args: ["hy58", entries] },
            { name: "a number with letters", args: ["12", entries] },
            { name: "one digit: only itself", args: ["5", entries] },
          ];
        })(),
      },
    },
  },
  {
    area: "scriptures",
    about: "Bible references (issue #301): the book a name means, how a reference reads into a book and its ranges, and how it's written back.",
    functions: {
      findBibleBook: {
        about: "The number of the book a name means - a name or abbreviation in English or French, an OSIS id, or the start of one name only (three letters at least); null when none or several.",
        params: ["name"],
        run: (name: string) => findBibleBook(name)?.number ?? null,
        cases: ["John", "Jean", "Jn.", "1 John", "I John", "1er Jean", "Ésaïe", "Song of Solomon", "Philipp", "Phile", "Jo", "Hezekiah"].map((name) => ({ name: JSON.stringify(name), args: [name] })),
      },
      parseBibleReferences: {
        about:
          "The passages a text names, book by book: a semicolon starts another chapter or book, a comma another verse of the same chapter, \"23,1\" without a colon or dot is chapter 23 verse 1; a book of one chapter's number is a verse; a verse of null is the whole chapter; null when any part can't be read.",
        params: ["text"],
        run: parseBibleReferences,
        cases: ["John 3:16", "John 3:16-18", "John 3", "John 3-4", "John 3:16-4:2", "Jn 3:16, 18; 4:1-3", "Jean 3.16", "Psaume 23,1-4", "Jude 3", "John 3:16; Rom 5:8", "John", "John 3:18-16", "3:16"].map((text) => ({ name: JSON.stringify(text), args: [text] })),
      },
      suggestPassages: {
        about:
          "What a text typed in a search box may mean in the Bible (issue #803), its books named in a language: the passage it names, read as it's typed (left unfinished, up to there), with the verses of its chapter to pick from; or the books its start may be, two letters at least, three books at most; empty for anything else, or a chapter the book doesn't have.",
        params: ["text", "locale"],
        run: (text: string, locale: "en" | "fr") => suggestPassages(text, defaultPassageBooks(locale)),
        cases: ["Exode 14", "exodus 14", "Exode 14:", "Exode 14:13-14", "Jn 3:16-", "Jn 3:16-1", "Jean 3-4", "Psaume 23,1-4", "exo", "jn", "Jude", "Jude 3", "1 co", "ma", "e", "Exode 41", "Amazing grace", "HY 42", "42"].map((text) => ({ name: JSON.stringify(text), args: [text, "fr"] })),
      },
      formatBibleReference: {
        about: "A reference written as people write it, in English or French, with a colon or a dot between a chapter and its verse.",
        params: ["reference", "options"],
        run: (reference: BibleReference, options: { locale?: "en" | "fr"; separator?: ":" | "." }) => formatBibleReference(reference, options),
        cases: [
          { name: "verses in two chapters", args: [{ book: 43, ranges: [{ start: { chapter: 3, verse: 16 }, end: { chapter: 3, verse: 16 } }, { start: { chapter: 3, verse: 18 }, end: { chapter: 3, verse: 18 } }, { start: { chapter: 4, verse: 1 }, end: { chapter: 4, verse: 3 } }] }, {}] },
          { name: "across chapters", args: [{ book: 43, ranges: [{ start: { chapter: 3, verse: 16 }, end: { chapter: 4, verse: 2 } }] }, {}] },
          { name: "in French with a dot", args: [{ book: 43, ranges: [{ start: { chapter: 3, verse: 16 }, end: { chapter: 3, verse: 16 } }] }, { locale: "fr", separator: "." }] },
          { name: "a book of one chapter", args: [{ book: 65, ranges: [{ start: { chapter: 1, verse: 3 }, end: { chapter: 1, verse: 5 } }] }, {}] },
          { name: "chapters", args: [{ book: 19, ranges: [{ start: { chapter: 23, verse: null }, end: { chapter: 24, verse: null } }] }, { locale: "fr" }] },
        ],
      },
    },
  },
  {
    area: "calendar",
    about: "A team's calendar (issue #235): the dates an event falls on, at its wall-clock time in the team's time zone - the same across daylight saving.",
    functions: {
      eventDates: {
        about: "The dates from `from` to `to` (included), with each date's own changes.",
        params: ["event", "from", "to", "changes"],
        run: eventDates,
        cases: [
          { name: "a one-off", args: [{ date: "2026-12-24", startTime: "18:00", durationMinutes: 90, timeZone: "Europe/Paris" }, "2026-12-01", "2026-12-31", []] },
          { name: "a one-off outside the range", args: [{ date: "2026-12-24", startTime: "18:00", durationMinutes: 90, timeZone: "Europe/Paris" }, "2027-01-01", "2027-01-31", []] },
          {
            name: "every Sunday at 10:00 across the clocks going back",
            args: [{ date: "2026-10-11", startTime: "10:00", durationMinutes: 120, timeZone: "Europe/Paris", repeat: { everyWeeks: 1 } }, "2026-10-12", "2026-11-08", []],
          },
          {
            name: "every other week, until a date, one cancelled and one moved",
            args: [
              { date: "2026-01-04", startTime: "09:30", durationMinutes: 90, timeZone: "America/New_York", repeat: { everyWeeks: 2, until: "2026-03-29" } },
              "2026-02-01",
              "2026-12-31",
              [
                { date: "2026-02-15", cancelled: true },
                { date: "2026-03-15", startTime: "11:00", title: "Easter rehearsal" },
              ],
            ],
          },
          { name: "a range before the first date", args: [{ date: "2026-10-11", startTime: "10:00", durationMinutes: 60, timeZone: "UTC", repeat: { everyWeeks: 1 } }, "2026-09-01", "2026-10-20", []] },
          {
            name: "one Sunday moved to the Saturday before, with its own time (issue #576)",
            args: [
              { date: "2026-10-11", startTime: "10:00", durationMinutes: 120, timeZone: "Europe/Paris", repeat: { everyWeeks: 1 }, moves: [{ from: "2026-10-25", to: "2026-10-24" }] },
              "2026-10-12",
              "2026-11-01",
              [{ date: "2026-10-24", startTime: "18:00" }],
            ],
          },
          {
            name: "a date moved out of the range, another moved into it",
            args: [
              { date: "2026-10-11", startTime: "10:00", durationMinutes: 60, timeZone: "UTC", repeat: { everyWeeks: 1 }, moves: [{ from: "2026-10-18", to: "2026-11-30" }, { from: "2026-12-06", to: "2026-10-21" }] },
              "2026-10-12",
              "2026-10-31",
              [],
            ],
          },
          { name: "a one-off moved", args: [{ date: "2026-12-24", startTime: "18:00", durationMinutes: 90, timeZone: "Europe/Paris", moves: [{ from: "2026-12-24", to: "2026-12-23" }] }, "2026-12-01", "2026-12-31", []] },
        ],
      },
      canMoveDate: {
        about: "Whether one of an event's dates can move to another day (issue #576): a day none of its other dates is on.",
        params: ["event", "date", "to"],
        run: canMoveDate,
        cases: [
          { name: "a Sunday to the Saturday before", args: [{ date: "2026-10-11", repeat: { everyWeeks: 1 } }, "2026-10-25", "2026-10-24"] },
          { name: "onto the next Sunday, taken", args: [{ date: "2026-10-11", repeat: { everyWeeks: 1 } }, "2026-10-25", "2026-11-01"] },
          { name: "a day the event isn't on", args: [{ date: "2026-10-11", repeat: { everyWeeks: 1 } }, "2026-10-26", "2026-10-27"] },
          { name: "back to the day it was moved from", args: [{ date: "2026-10-11", repeat: { everyWeeks: 1 }, moves: [{ from: "2026-10-25", to: "2026-10-24" }] }, "2026-10-24", "2026-10-25"] },
          { name: "the day it was moved away from is free", args: [{ date: "2026-10-11", repeat: { everyWeeks: 1 }, moves: [{ from: "2026-10-25", to: "2026-10-24" }] }, "2026-11-01", "2026-10-25"] },
          { name: "not a date", args: [{ date: "2026-10-11", repeat: null }, "2026-10-11", "2026-02-30"] },
        ],
      },
      zonedInstant: {
        about: "The instant a wall-clock time happens in a time zone; a time skipped by the clocks going forward is taken an hour later, one that happens twice as the first.",
        params: ["date", "time", "timeZone"],
        run: zonedInstant,
        cases: [
          { name: "summer in Paris", args: ["2026-07-05", "10:00", "Europe/Paris"] },
          { name: "winter in Paris", args: ["2026-12-06", "10:00", "Europe/Paris"] },
          { name: "skipped: 02:30 the day the clocks go forward", args: ["2026-03-29", "02:30", "Europe/Paris"] },
          { name: "twice: 02:30 the day the clocks go back", args: ["2026-10-25", "02:30", "Europe/Paris"] },
          { name: "Sydney", args: ["2026-04-05", "10:00", "Australia/Sydney"] },
        ],
      },
      localDate: {
        about: "The date an instant falls on in a time zone.",
        params: ["instant", "timeZone"],
        run: localDate,
        cases: [
          { name: "late evening in New York is the next day in UTC", args: ["2026-10-12T02:00:00.000Z", "America/New_York"] },
          { name: "Tokyo", args: ["2026-10-11T20:00:00.000Z", "Asia/Tokyo"] },
        ],
      },
      effectiveAnswer: {
        about: "Someone's answer for a date: their own if they gave one, else Not available on a day they're away, else none (never taken as Available).",
        params: ["own", "away", "date"],
        run: effectiveAnswer,
        cases: [
          { name: "answered", args: ["IF_NEEDED", [], "2026-08-09"] },
          { name: "away that day", args: [null, [{ from: "2026-08-01", to: "2026-08-15" }], "2026-08-09"] },
          { name: "away, but answered for that day", args: ["AVAILABLE", [{ from: "2026-08-01", to: "2026-08-15" }], "2026-08-09"] },
          { name: "away on the last day of the range", args: [null, [{ from: "2026-08-01", to: "2026-08-15" }], "2026-08-15"] },
          { name: "no answer", args: [null, [{ from: "2026-08-01", to: "2026-08-15" }], "2026-08-16"] },
        ],
      },
      notificationText: {
        about: "A notification in words (issue #236): its kind and details, in the reader's language (en, fr), the date written in it.",
        params: ["kind", "data", "locale"],
        run: (kind: NotificationKind, data: NotificationData, locale: string) => notificationText(kind, data, locale === "fr" ? frMessages : enMessages, locale),
        cases: [
          { name: "a date cancelled", args: ["EVENT_DATE_CANCELLED", { event: "Morning service", date: "2026-10-18", team: "Worship team" }, "en"] },
          { name: "a date moved, in French", args: ["EVENT_DATE_CHANGED", { event: "Culte du matin", date: "2026-10-18", team: "Louange", startTime: "09:30" }, "fr"] },
          { name: "answered for you", args: ["ANSWERED_FOR_YOU", { event: "Rehearsal", date: "2026-10-15", team: "Worship team", answer: "IF_NEEDED", by: "Sam" }, "en"] },
          { name: "answers asked for", args: ["ANSWERS_REQUESTED", { team: "Worship team", by: "Sam", deadline: "2026-10-20" }, "en"] },
          { name: "answers due, in French", args: ["ANSWER_DEADLINE", { team: "Louange", deadline: "2026-10-20", count: 3 }, "fr"] },
          { name: "a date moved to another day (issue #576)", args: ["EVENT_DATE_MOVED", { event: "Morning service", date: "2026-10-25", to: "2026-10-24", team: "Worship team", startTime: "18:00" }, "en"] },
          { name: "a date moved, in French", args: ["EVENT_DATE_MOVED", { event: "Culte du matin", date: "2026-10-25", to: "2026-10-24", team: "Louange", startTime: "18:00" }, "fr"] },
          { name: "a rehearsal planned for a date (issue #635)", args: ["REHEARSAL_PLANNED", { event: "Morning service", date: "2026-10-22", team: "Worship team", startTime: "19:30", place: "Hall B" }, "en"] },
          { name: "a rehearsal cancelled, in French", args: ["REHEARSAL_CANCELLED", { event: "Culte du matin", date: "2026-10-22", team: "Louange", startTime: "19:30" }, "fr"] },
          { name: "tomorrow, with a place", args: ["EVENT_TOMORROW", { event: "Morning service", date: "2026-10-18", team: "Worship team", startTime: "10:00", place: "Main hall" }, "en"] },
          { name: "tomorrow, without one", args: ["EVENT_TOMORROW", { event: "Morning service", date: "2026-10-18", team: "Worship team", startTime: "10:00" }, "en"] },
          { name: "scheduled, in French: the part in their words", args: ["SCHEDULED", { event: "Culte", date: "2026-10-18", team: "Louange", part: "DRUMS" }, "fr"] },
          { name: "a switch offered, for a date in return (issue #950)", args: ["SWITCH_OFFERED", { event: "Morning service", date: "2026-10-18", to: "2026-10-25", team: "Worship team", part: "DRUMS", by: "Sam" }, "en"] },
          { name: "a switch offered, for nothing, in French", args: ["SWITCH_OFFERED", { event: "Culte", date: "2026-10-18", team: "Louange", part: "DRUMS", by: "Sam" }, "fr"] },
          { name: "two people switched", args: ["SWITCH_MADE", { event: "Morning service", date: "2026-10-18", to: "2026-10-25", team: "Worship team", part: "DRUMS", by: "Ana", with: "Sam" }, "en"] },
          { name: "asked about empty places", args: ["PLACE_ASKED", { event: "Morning service", date: "2026-10-18", team: "Worship team", parts: [{ part: "LEAD" }, { part: "DRUMS" }, { partName: "Slides" }] }, "en"] },
          { name: "asked to help, no position in particular", args: ["PLACE_ASKED", { event: "Morning service", date: "2026-10-18", team: "Welcome", parts: [] }, "en"] },
          { name: "the week's list, in French", args: ["PLACES_EMPTY", { team: "Louange", count: 3, dates: [{ event: "Culte", date: "2026-10-18", parts: [{ part: "DRUMS" }, { partName: "Accueil" }] }, { event: "Culte", date: "2026-10-25", parts: [] }] }, "fr"] },
          { name: "a place offered", args: ["SWAP_OFFERED", { event: "Morning service", date: "2026-10-18", team: "Worship team", part: "BACKING_VOCALS", by: "Sam" }, "en"] },
          { name: "a part with its own name", args: ["SCHEDULE_DECLINED", { event: "Morning service", date: "2026-10-18", team: "Worship team", partName: "Slides", by: "Sam" }, "en"] },
          { name: "a background task done (issue #1098)", args: ["TASK_DONE", { task: "STEMS", subject: "Amazing Grace" }, "en"] },
          { name: "files imported, some not, in French", args: ["TASK_DONE", { task: "BULK_UPLOAD", subject: "Recueil", done: 38, failed: 2 }, "fr"] },
          { name: "a background task that failed, and why", args: ["TASK_FAILED", { task: "ARCHIVE_IMPORT", subject: "backup.zip", note: "This isn't a Oneverse archive" }, "en"] },
          { name: "the set is ready", args: ["SET_READY", { event: "Morning service", date: "2026-10-18", team: "Worship team", count: 6 }, "en"] },
          { name: "someone asks to edit a date's set (issue #578)", args: ["SET_EDIT_REQUESTED", { by: "Sam", set: "Morning service" }, "en"] },
          { name: "asked to free a room (issue #565)", args: ["BOOKING_ASKED", { by: "Sam", what: "Main hall", date: "2026-12-06", event: "Youth night", note: "could you take the kids room?" }, "en"] },
          { name: "a booking waits for approval, in French", args: ["BOOKING_REQUESTED", { by: "Sam", what: "Grande salle", date: "2026-12-06", event: "Soirée jeunes" }, "fr"] },
          { name: "a booking declined", args: ["BOOKING_DECLINED", { by: "Alex", what: "Van", event: "Outreach" }, "en"] },
          { name: "an ask to edit granted, in French", args: ["SET_EDIT_GRANTED", { by: "Ana", set: "Culte du matin" }, "fr"] },
          {
            name: "an announcement, in the reader's language (issue #536)",
            args: ["ANNOUNCEMENT", { texts: { en: { title: "What's new in version 0.10.0", body: "See what changed." }, fr: { title: "Les nouveautés de la version 0.10.0", body: "Découvrez ce qui a changé." } } }, "fr"] },
          { name: "an announcement not written in theirs: in English", args: ["ANNOUNCEMENT", { texts: { fr: { title: "Répétition annulée", body: "" }, en: { title: "Rehearsal cancelled", body: "" } } }, "de"] },
          { name: "an organisation's announcement, written in one language", args: ["ORGANIZATION_ANNOUNCEMENT", { organization: "Grace Church", texts: { fr: { title: "Nouveau site", body: "On se retrouve rue Neuve." } } }, "en"] },
          { name: "a team's announcement without a text: the team's name alone", args: ["TEAM_ANNOUNCEMENT", { team: "Worship team", texts: { en: { title: "Rehearsal moved to 7pm", body: "" } } }, "en"] },
        ],
      },
      notificationUrl: {
        about: "Where a notification leads (issue #536): an announcement's link in the reader's language, else the one stored with it.",
        params: ["item", "locale"],
        run: notificationUrl,
        cases: [
          { name: "a notification's own", args: [{ kind: "SET_READY", data: { event: "Morning service" }, url: "/sets/abc" }, "fr"] },
          {
            name: "an announcement's, in French",
            args: [{ kind: "ANNOUNCEMENT", data: { texts: { en: { title: "New", body: "", url: "https://docs.oneverse.top/whats-new/" }, fr: { title: "Nouveau", body: "", url: "https://docs.oneverse.top/fr/whats-new/" } } }, url: "https://docs.oneverse.top/whats-new/" }, "fr"],
          },
          { name: "an announcement without a link", args: [{ kind: "ANNOUNCEMENT", data: { texts: { en: { title: "New", body: "" } } }, url: null }, "en"] },
        ],
      },
      notificationPreferences: {
        about: "How each kind of notification reaches someone (issue #236), from what's stored: a choice left out is on, anything else is ignored.",
        params: ["stored"],
        run: notificationPreferences,
        cases: [
          { name: "nothing chosen: everything on, but announcements not by email (issue #536)", args: [null] },
          { name: "email off for one kind; junk ignored", args: [{ kinds: { EVENT_DATE_CHANGED: { email: false, sms: true }, NOPE: { email: false }, EVENT_CANCELLED: { push: "no" } } }] },
        ],
      },
      withNotificationChanges: {
        about: "Choices changed: what's left out stays as it was.",
        params: ["stored", "changes"],
        run: withNotificationChanges,
        cases: [{ name: "one channel changed, the rest kept", args: [{ kinds: { EVENT_DATE_CHANGED: { email: false } } }, { ANSWERED_FOR_YOU: { push: false } }] }],
      },
      notificationEmail: {
        about: "Notifications in an email: one under its own title, several under one subject, in the reader's language.",
        params: ["items", "locale"],
        run: (items: { kind: NotificationKind; data: NotificationData }[], locale: string) => notificationEmail(items, locale === "fr" ? frMessages : enMessages, locale),
        cases: [
          { name: "one", args: [[{ kind: "EVENT_DATE_CANCELLED", data: { event: "Morning service", date: "2026-10-18", team: "Worship team" } }], "en"] },
          {
            name: "several, in French",
            args: [
              [
                { kind: "EVENT_DATE_CHANGED", data: { event: "Culte", date: "2026-10-18", team: "Louange", startTime: "09:30" } },
                { kind: "EVENT_DATE_CHANGED", data: { event: "Culte", date: "2026-10-25", team: "Louange", startTime: "09:30" } },
              ],
              "fr",
            ],
          },
        ],
      },
      coversPart: {
        about: "Whether a member covers a part an event needs (issue #235): they listed its instrument or role (dashboard > Roles); a part with a name of the team's, anyone.",
        params: ["member", "part"],
        run: coversPart,
        cases: [
          { name: "an instrument they play", args: [{ instruments: ["DRUMS", "PIANO"], techRoles: [] }, { part: "PIANO", count: 1 }] },
          { name: "a role they have", args: [{ instruments: [], techRoles: ["SOUND_ENGINEER"] }, { part: "SOUND_ENGINEER", count: 1 }] },
          { name: "one they don't", args: [{ instruments: ["DRUMS"], techRoles: [] }, { part: "BASS_GUITAR", count: 1 }] },
          { name: "a named part: anyone", args: [{ instruments: [], techRoles: [] }, { name: "Worship leader", count: 1 }] },
          { name: "a group's position they ticked (issue #241)", args: [{ instruments: [], techRoles: [], positionIds: ["pos_greeter"] }, { position: "pos_greeter", count: 2 }] },
          { name: "hosting: anyone the event's team sends (issue #559)", args: [{ instruments: ["PIANO"], techRoles: ["MUSIC_LEADER"] }, { part: "HOST", count: 1 }] },
          { name: "leading a team: any of its members (issue #605)", args: [{ instruments: [], techRoles: [] }, { part: "LEAD", count: 1 }] },
          { name: "a group's position they didn't", args: [{ instruments: ["DRUMS"], techRoles: [], positionIds: ["pos_coffee"] }, { position: "pos_greeter", count: 1 }] },
        ],
      },
      wishOptions: {
        about: "What someone may say they'd like to play on a date (issues #520, #605): the date's positions (not its leading place), then what they play that it doesn't ask for - their instruments and the team's positions they cover. Wishes are kept by partKey().",
        params: ["parts", "member", "positions"],
        run: wishOptions,
        cases: [
          { name: "the date's positions, then theirs (issue #605)", args: [[{ part: "LEAD", count: 1 }, { part: "DRUMS", count: 1 }, { name: "Greeter", count: 2 }], { instruments: ["PIANO", "DRUMS"], techRoles: [] }, []] },
          { name: "no positions: what they play", args: [[], { instruments: ["PIANO", "LEAD_VOCALS"], techRoles: ["MUSIC_LEADER"] }, []] },
          { name: "the team's positions they cover, by name", args: [[{ position: "p_coffee", name: "Coffee", count: 1 }], { instruments: [], techRoles: [], positionIds: ["p_coffee", "p_greeter"] }, [{ id: "p_coffee", name: "Coffee" }, { id: "p_greeter", name: "Greeter" }]] },
          { name: "nothing listed", args: [[], { instruments: [], techRoles: [] }, []] },
        ],
      },
      setRight: {
        about: "What someone may do with a date's set (issues #578, #605): every team it's made for views it (members, and whoever is on its line-up); in a team that edits it (the date's exception, else the event's choice), its admins and its leaders that date (on its leading place, LEAD) edit it. A viewer granted their ask to edit edits it. Null: none of its teams'.",
        params: ["viewer", "teams"],
        run: setRight,
        cases: [
          { name: "an admin of the team that edits it", args: [{ userId: "ana", teamRoles: { worship: "ADMIN" } }, [{ teamId: "worship", editsSet: true, lineup: [] }]] },
          { name: "a member not on the line-up views", args: [{ userId: "lou", teamRoles: { worship: "MEMBER" } }, [{ teamId: "worship", editsSet: true, lineup: [] }]] },
          { name: "a member leading that date edits", args: [{ userId: "lou", teamRoles: { worship: "MEMBER" } }, [{ teamId: "worship", editsSet: true, lineup: [{ userId: "lou", status: "PENDING", partKey: "LEAD" }] }]] },
          { name: "a member on a position views", args: [{ userId: "lou", teamRoles: { worship: "MEMBER" } }, [{ teamId: "worship", editsSet: true, lineup: [{ userId: "lou", status: "ACCEPTED", partKey: "DRUMS" }] }]] },
          { name: "asking to lead, not confirmed yet (issue #788), views", args: [{ userId: "lou", teamRoles: { worship: "MEMBER" } }, [{ teamId: "worship", editsSet: true, lineup: [{ userId: "lou", status: "PENDING", partKey: "LEAD", waiting: true }] }]] },
          { name: "declining doesn't count", args: [{ userId: "lou", teamRoles: { worship: "MEMBER" } }, [{ teamId: "worship", editsSet: true, lineup: [{ userId: "lou", status: "DECLINED", partKey: "LEAD" }] }]] },
          { name: "a guest leading a team that edits", args: [{ userId: "max", teamRoles: {} }, [{ teamId: "worship", editsSet: true, lineup: [{ userId: "max", status: "ACCEPTED", partKey: "LEAD" }] }]] },
          { name: "a guest on a position views", args: [{ userId: "max", teamRoles: {} }, [{ teamId: "worship", editsSet: true, lineup: [{ userId: "max", status: "ACCEPTED", partKey: "BASS_GUITAR" }] }]] },
          { name: "a part the event marked as leading", args: [{ userId: "lou", teamRoles: { worship: "MEMBER" } }, [{ teamId: "worship", editsSet: true, leadingKeys: ["position:p_lead"], lineup: [{ userId: "lou", status: "ACCEPTED", partKey: "position:p_lead" }] }]] },
          {
            name: "the Hosts team's host edits, the Welcome team views",
            args: [
              { userId: "hal", teamRoles: { hosts: "MEMBER" } },
              [
                { teamId: "worship", editsSet: true, lineup: [] },
                { teamId: "hosts", editsSet: true, lineup: [{ userId: "hal", status: "ACCEPTED", partKey: "LEAD" }] },
                { teamId: "welcome", editsSet: false, lineup: [] },
              ],
            ],
          },
          { name: "an admin of a team that only views", args: [{ userId: "wes", teamRoles: { welcome: "ADMIN" } }, [{ teamId: "worship", editsSet: true, lineup: [] }, { teamId: "welcome", editsSet: false, lineup: [] }]] },
          { name: "this date gives the team editing", args: [{ userId: "wes", teamRoles: { welcome: "ADMIN" } }, [{ teamId: "welcome", editsSet: false, dateEditsSet: true, lineup: [] }]] },
          { name: "this date takes it away", args: [{ userId: "ana", teamRoles: { worship: "ADMIN" } }, [{ teamId: "worship", editsSet: true, dateEditsSet: false, lineup: [] }]] },
          { name: "a viewer granted their ask", args: [{ userId: "lou", teamRoles: { welcome: "MEMBER" }, granted: true }, [{ teamId: "welcome", editsSet: false, lineup: [] }]] },
          { name: "granted, but none of its teams'", args: [{ userId: "zoe", teamRoles: { other: "ADMIN" }, granted: true }, [{ teamId: "worship", editsSet: true, lineup: [] }]] },
        ],
      },
      setEditors: {
        about: "Who edits a date's set through its teams (issues #578, #605), told when someone asks to edit it: the admins of the teams that edit it and their leaders that date, not declining. Once each.",
        params: ["teams", "admins"],
        run: setEditors,
        cases: [
          {
            name: "the editing teams' admins and line-up",
            args: [
              [
                { teamId: "worship", editsSet: true, lineup: [{ userId: "sam", status: "ACCEPTED", partKey: "LEAD" }, { userId: "ana", status: "PENDING", partKey: "LEAD" }, { userId: "max", status: "DECLINED", partKey: "LEAD" }, { userId: null, status: "ACCEPTED", partKey: "LEAD" }, { userId: "lou", status: "ACCEPTED", partKey: "DRUMS" }] },
                { teamId: "welcome", editsSet: false, lineup: [{ userId: "wes", status: "ACCEPTED", partKey: "LEAD" }] },
                { teamId: "hosts", editsSet: false, dateEditsSet: true, lineup: [{ userId: "hal", status: "ACCEPTED", partKey: "LEAD" }] },
              ],
              { worship: ["ana", "bob"], welcome: ["wes"], hosts: ["hank"] },
            ],
          },
        ],
      },
      setLeaders: {
        about: "Who's on a date's line-up on a part that leads its set, not declining (issues #520, #559, #605): they edit the date's set. In the order of the leading keys; without them, the team's leading place (LEAD).",
        params: ["lineup", "keys"],
        run: setLeaders,
        cases: [
          {
            name: "the parts the event marks",
            args: [
              [
                { userId: "sam", partKey: "MUSIC_LEADER", status: "ACCEPTED" },
                { userId: "ana", partKey: "HOST", status: "ACCEPTED" },
                { userId: "lou", partKey: "position:p_music", status: "PENDING" },
              ],
              ["position:p_music", "MUSIC_LEADER"],
            ],
          },
          {
            name: "the team's leaders",
            args: [
              [
                { userId: "sam", partKey: "LEAD", status: "ACCEPTED" },
                { userId: "ana", partKey: "LEAD", status: "PENDING" },
                { userId: "lou", partKey: "DRUMS", status: "ACCEPTED" },
                { userId: "max", partKey: "LEAD", status: "DECLINED" },
                { userId: null, partKey: "LEAD", status: "ACCEPTED" },
              ],
            ],
          },
        ],
      },
      setLeadingKeys: {
        about: "The parts whose people lead a date's set (issues #559, #605): those the event marks, in its order; a part it doesn't mark leads when it's the team's leading place (LEAD).",
        params: ["parts"],
        run: setLeadingKeys,
        cases: [
          { name: "nothing marked: the leading place", args: [[{ part: "LEAD", count: 1 }, { part: "DRUMS", count: 1 }, { part: "MUSIC_LEADER", count: 1 }]] },
          { name: "marked: a position leads, Host doesn't", args: [[{ part: "HOST", count: 1, leadsSet: false }, { position: "p_music", count: 2, leadsSet: true }, { name: "Greeter", count: 1 }]] },
        ],
      },
      needsFromParts: {
        about: "An organisation's event from one of its event types (issues #559, #605): each team the type needs, with its leaders and people, then each position goes to the team it comes from; a position from no team (or the group using the type) is left out.",
        params: ["parts", "teams"],
        run: needsFromParts,
        cases: [
          { name: "positions grouped by team, in order", args: [[{ part: "HOST", count: 1, openTo: ["t_presidency"] }, { part: "MUSIC_LEADER", count: 1, openTo: ["t_worship"] }, { part: "DRUMS", count: 1, openTo: ["t_worship"] }, { name: "Greeter", count: 2, openTo: ["t_welcome"] }]] },
          { name: "from no team, or the group using it: left out", args: [[{ part: "SPEAKER", count: 1 }, { part: "MEDIA_OPERATOR", count: 1, openTo: ["own"] }, { part: "BASS_GUITAR", count: 1, openTo: ["t_worship"] }]] },
          {
            name: "the type's teams first, a team with no positions too",
            args: [
              [{ part: "DRUMS", count: 1, openTo: ["t_worship"] }],
              [
                { teamId: "t_worship", leaders: 1, leadSupervised: true, joinSupervised: false, peopleMin: 5, peopleMax: 8, required: true, takesGuests: false },
                { teamId: "t_welcome", leaders: 0, leadSupervised: false, joinSupervised: false, peopleMin: 3, peopleMax: 4, required: false, takesGuests: false },
                { teamId: "own", leaders: 1, leadSupervised: false, joinSupervised: false, peopleMin: 1, peopleMax: null, required: false, takesGuests: false },
              ],
            ],
          },
        ],
      },
      partsFromNeeds: {
        about: "An event type's positions from what an organisation's event needs (issue #559): each part from the team asked for it, unless it already says which.",
        params: ["needs"],
        run: partsFromNeeds,
        cases: [
          { name: "each part from its team", args: [[{ teamId: "t_worship", parts: [{ part: "DRUMS", count: 1 }, { part: "HOST", count: 1, openTo: ["t_presidency"] }] }, { teamId: "t_welcome", parts: [{ name: "Greeter", count: 2 }] }, { teamId: "t_tech" }]] },
        ],
      },
      emptyPlaces: {
        about: "A date's empty places (issue #950): its positions with places left, those who joined without a position filling one they'd like or cover, and the people the team is still short of (PEOPLE).",
        params: ["parts", "team", "joined", "lineup"],
        run: emptyPlaces,
        cases: [
          { name: "a leader and a drummer missing", args: [[{ part: "LEAD", count: 1, openTo: ["t"] }, { part: "DRUMS", count: 1 }, { part: "BASS", count: 1 }], { peopleMin: null }, [], [{ userId: "a", partKey: "BASS", status: "PENDING" }, { userId: "b", partKey: "DRUMS", status: "DECLINED" }]] },
          { name: "someone who joined fills what they cover, never the lead", args: [[{ part: "LEAD", count: 1, openTo: ["t"] }, { part: "DRUMS", count: 1 }], { peopleMin: 2 }, [{ userId: "a", instruments: ["DRUMS"], techRoles: [], wishes: [] }], []] },
          { name: "what they'd like, before what others cover", args: [[{ part: "DRUMS", count: 1 }, { part: "BASS", count: 1 }], null, [{ userId: "a", instruments: ["DRUMS", "BASS"], techRoles: [], wishes: [] }, { userId: "b", instruments: ["DRUMS", "BASS"], techRoles: [], wishes: ["DRUMS"] }], []] },
          { name: "four people wanted, one joined: three more", args: [[], { peopleMin: 4 }, [{ userId: "a", instruments: [], techRoles: [], wishes: [] }], []] },
          { name: "the leading place counts among the people wanted", args: [[{ part: "LEAD", count: 1, openTo: ["t"] }], { peopleMin: 3 }, [], []] },
          { name: "nothing missing", args: [[{ part: "DRUMS", count: 1 }], { peopleMin: 1 }, [], [{ userId: "a", partKey: "DRUMS", status: "ACCEPTED" }]] },
        ],
      },
      placeAskOrder: {
        about: "Who's asked to take an empty place, in turn (issue #950): those who cover it and could, first those who joined, then If needed, then the others; those who serve least first.",
        params: ["part", "members", "lineup"],
        run: placeAskOrder,
        cases: [
          {
            name: "drums",
            args: [
              { part: "DRUMS", count: 1 },
              [
                { userId: "often", instruments: ["DRUMS"], techRoles: [], answer: null, serving: 5 },
                { userId: "seldom", instruments: ["DRUMS"], techRoles: [], answer: null, serving: 1 },
                { userId: "maybe", instruments: ["DRUMS"], techRoles: [], answer: "IF_NEEDED", serving: 9 },
                { userId: "joined", instruments: ["DRUMS"], techRoles: [], answer: "AVAILABLE", serving: 9 },
                { userId: "cant", instruments: ["DRUMS"], techRoles: [], answer: "UNAVAILABLE", serving: 0 },
                { userId: "keys", instruments: ["PIANO"], techRoles: [], answer: null, serving: 0 },
                { userId: "declined", instruments: ["DRUMS"], techRoles: [], answer: null, serving: 0 },
              ],
              [{ userId: "declined", partKey: "DRUMS", status: "DECLINED" }],
            ],
          },
          { name: "anyone not on the date yet", args: [null, [{ userId: "on", instruments: [], techRoles: [], answer: null, serving: 0 }, { userId: "joined", instruments: [], techRoles: [], answer: "AVAILABLE", serving: 0 }, { userId: "free", instruments: [], techRoles: [], answer: null, serving: 0 }], [{ userId: "on", partKey: "LEAD", status: "ACCEPTED" }]] },
        ],
      },
      placeAsking: {
        about: "How a date's empty places are asked about (issue #950): not yet, one person at a time, or everyone in the last five days.",
        params: ["date", "today", "weeks"],
        run: placeAsking,
        cases: [
          { name: "too far ahead", args: ["2026-02-01", "2026-01-10", 3] },
          { name: "the first day it's asked", args: ["2026-02-01", "2026-01-11", 3] },
          { name: "five days before: everyone", args: ["2026-02-01", "2026-01-27", 3] },
          { name: "over", args: ["2026-02-01", "2026-02-02", 3] },
        ],
      },
      emptyPlacesListDue: {
        about: "Whether a team's admins are due their list of empty places (issue #950): once turned on, then every Monday from 9:00, by day only.",
        params: ["lastSentAt", "timeZone", "now"],
        run: emptyPlacesListDue,
        cases: [
          { name: "never sent", args: [null, "Europe/Paris", "2026-01-07T10:00:00Z"] },
          { name: "never sent, but it's night there", args: [null, "Europe/Paris", "2026-01-07T21:30:00Z"] },
          { name: "sent on Monday: not on Tuesday", args: ["2026-01-05T08:10:00Z", "Europe/Paris", "2026-01-06T10:00:00Z"] },
          { name: "the next Monday at 9:00 there", args: ["2026-01-05T08:10:00Z", "Europe/Paris", "2026-01-12T08:00:00Z"] },
          { name: "…not at 8:59", args: ["2026-01-05T08:10:00Z", "Europe/Paris", "2026-01-12T07:59:00Z"] },
          { name: "a Monday missed is made up for on Wednesday", args: ["2026-01-05T08:10:00Z", "Europe/Paris", "2026-01-14T10:00:00Z"] },
        ],
      },
      swapCandidates: {
        about: "Who's offered someone's place when they ask for a replacement: members who cover its part, not the one asking, not already on it, not unavailable (or away) that date.",
        params: ["part", "members", "lineup", "requesterId"],
        run: swapCandidates,
        cases: [
          {
            name: "drums",
            args: [
              { part: "DRUMS", count: 1 },
              [
                { userId: "asker", instruments: ["DRUMS"], techRoles: [], answer: "AVAILABLE" },
                { userId: "free", instruments: ["DRUMS"], techRoles: [], answer: null },
                { userId: "maybe", instruments: ["DRUMS", "PERCUSSION"], techRoles: [], answer: "IF_NEEDED" },
                { userId: "busy", instruments: ["DRUMS"], techRoles: [], answer: "UNAVAILABLE" },
                { userId: "keys", instruments: ["PIANO"], techRoles: [], answer: "AVAILABLE" },
                { userId: "already", instruments: ["DRUMS"], techRoles: [], answer: "AVAILABLE" },
              ],
              [
                { userId: "asker", partKey: "DRUMS", status: "ACCEPTED" },
                { userId: "already", partKey: "DRUMS", status: "PENDING" },
              ],
              "asker",
            ],
          },
          {
            name: "a named part: anyone free",
            args: [{ name: "Slides", count: 1 }, [{ userId: "asker", instruments: [], techRoles: [], answer: "AVAILABLE" }, { userId: "anyone", instruments: [], techRoles: [], answer: null }], [{ userId: "asker", partKey: "name:slides", status: "ACCEPTED" }], "asker"],
          },
        ],
      },
      signedUpPeople: {
        about: "Who signed up for a date: the people on its line-up - asked or accepted - and those who joined it (answered Available), with a place or not; not someone who declined the only places they were given.",
        params: ["answers", "lineup"],
        run: signedUpPeople,
        cases: [
          { name: "no line-up: those available", args: [[{ userId: "a", answer: "AVAILABLE" }, { userId: "b", answer: "IF_NEEDED" }], []] },
          {
            name: "a line-up: those scheduled, whatever they answered; not the one who declined",
            args: [
              [{ userId: "a", answer: "AVAILABLE" }, { userId: "b", answer: "IF_NEEDED" }],
              [
                { userId: "b", status: "PENDING" },
                { userId: "c", status: "ACCEPTED" },
                { userId: "a", status: "DECLINED" },
              ],
            ],
          },
          { name: "asked to join and waiting (issue #788): not yet, with a place asked for or not", args: [[{ userId: "leader", answer: "AVAILABLE" }, { userId: "pianist", answer: "AVAILABLE", waiting: true }, { userId: "drummer", answer: "AVAILABLE", waiting: true }], [{ userId: "leader", status: "ACCEPTED" }, { userId: "drummer", status: "PENDING" }]] },
          { name: "a leader on it, someone joined without a place: both", args: [[{ userId: "leader", answer: "AVAILABLE" }, { userId: "pianist", answer: "AVAILABLE" }], [{ userId: "leader", status: "ACCEPTED" }]] },
          { name: "declined one place, on another: signed up", args: [[{ userId: "a", answer: "AVAILABLE" }], [{ userId: "a", status: "DECLINED" }, { userId: "a", status: "PENDING" }]] },
          { name: "everyone scheduled declined: those available", args: [[{ userId: "a", answer: "AVAILABLE" }], [{ userId: "b", status: "DECLINED" }]] },
        ],
      },
      withAsks: {
        about: "A date's parts (issue #549): its event's, then what the date asks for besides (the instruments its music lead asked for), unless the event lists that part already.",
        params: ["parts", "asks"],
        run: withAsks,
        cases: [
          { name: "no asks: the event's parts", args: [[{ part: "MUSIC_LEADER", count: 1 }], null] },
          { name: "drums and bass asked: after the event's", args: [[{ part: "MUSIC_LEADER", count: 1 }], [{ part: "DRUMS", count: 1, openTo: ["worship"] }, { part: "BASS", count: 1, openTo: ["worship"] }]] },
          { name: "a part the event lists already isn't asked twice", args: [[{ part: "DRUMS", count: 2 }], [{ part: "DRUMS", count: 1 }, { name: "Choir", count: 3 }]] },
        ],
      },
      leadPart: {
        about: "A team's leading place on a date (issue #605), as a part: its leaders, open to its members, required when the team is. None at 0 leaders.",
        params: ["team", "teamId"],
        run: leadPart,
        cases: [
          { name: "one leader, required", args: [{ leaders: 1, required: true }, "worship"] },
          { name: "two leaders", args: [{ leaders: 2, required: false }, "hosts"] },
          { name: "no leaders: a Welcome team", args: [{ leaders: 0, required: true }, "welcome"] },
        ],
      },
      peopleWithoutPlace: {
        about: "Who else is there on a date besides its line-up (issue #1079): those who joined without a place, and those who answered If needed; not someone who asked to join and waits (issue #788).",
        params: ["answers", "lineup"],
        run: peopleWithoutPlace,
        cases: [
          { name: "nobody answered", args: [[], [{ userId: "a", status: "ACCEPTED" }]] },
          {
            name: "a leader, two joined, one if needed, one can't, one waiting",
            args: [
              [
                { userId: "leader", answer: "AVAILABLE" },
                { userId: "a", answer: "AVAILABLE" },
                { userId: "b", answer: "AVAILABLE" },
                { userId: "c", answer: "IF_NEEDED" },
                { userId: "d", answer: "UNAVAILABLE" },
                { userId: "e", answer: "AVAILABLE", waiting: true },
              ],
              [{ userId: "leader", status: "ACCEPTED" }],
            ],
          },
          { name: "if needed, then given a place: on the line-up only", args: [[{ userId: "a", answer: "IF_NEEDED" }], [{ userId: "a", status: "PENDING" }]] },
          { name: "declined a place, still there", args: [[{ userId: "a", answer: "AVAILABLE" }], [{ userId: "a", status: "DECLINED" }, { userId: null, status: "ACCEPTED" }]] },
        ],
      },
      peopleOn: {
        about: "How many people a team has on a date (issue #605): those on its line-up, not declining, and those who joined (answered Available), each once; someone without an account counts by name; someone who asked to join and waits (issue #788) doesn't.",
        params: ["answers", "lineup"],
        run: peopleOn,
        cases: [
          { name: "asked to join and waiting (issue #788): not counted", args: [[{ userId: "a", answer: "AVAILABLE" }, { userId: "b", answer: "AVAILABLE", waiting: true }], [{ userId: "b", status: "PENDING" }]] },
          {
            name: "joined, placed, both, declined, a guest",
            args: [
              [
                { userId: "a", answer: "AVAILABLE" },
                { userId: "b", answer: "AVAILABLE" },
                { userId: "c", answer: "IF_NEEDED" },
                { userId: "d", answer: "UNAVAILABLE" },
              ],
              [
                { userId: "b", status: "ACCEPTED" },
                { userId: "c", status: "PENDING" },
                { userId: "e", status: "DECLINED" },
                { userId: null, guestName: "Paul", status: "ACCEPTED" },
                { userId: "b", status: "ACCEPTED" },
              ],
            ],
          },
          { name: "nobody", args: [[], []] },
        ],
      },
      teamFull: {
        about: "Whether a team has all the people it takes on a date (issue #605): its max reached; without a max, never.",
        params: ["team", "on"],
        run: teamFull,
        cases: [
          { name: "8 of 8", args: [{ peopleMax: 8 }, 8] },
          { name: "7 of 8", args: [{ peopleMax: 8 }, 7] },
          { name: "no max", args: [{ peopleMax: null }, 40] },
        ],
      },
      peopleShort: {
        about: "How many more people a team needs on a date (issue #605): its min less those on, never below 0.",
        params: ["team", "on"],
        run: peopleShort,
        cases: [
          { name: "3 of 5", args: [{ peopleMin: 5 }, 3] },
          { name: "6 of 5", args: [{ peopleMin: 5 }, 6] },
          { name: "no min", args: [{ peopleMin: null }, 0] },
        ],
      },
      teamOnDate: {
        about: "A team's numbers on one date (issue #605): the date's own where it changed them (Christmas: 2 leaders, 8 to 12 people), else the event's.",
        params: ["team", "date"],
        run: teamOnDate,
        cases: [
          { name: "Christmas", args: [{ leaders: 1, leadSupervised: true, joinSupervised: false, peopleMin: 5, peopleMax: 8, required: true, takesGuests: false }, { leaders: 2, peopleMin: 8, peopleMax: 12 }] },
          { name: "only the max changed", args: [{ leaders: 1, leadSupervised: false, joinSupervised: false, peopleMin: 5, peopleMax: 8, required: false, takesGuests: false }, { leaders: null, peopleMin: null, peopleMax: 10 }] },
          { name: "nothing changed", args: [{ leaders: 0, leadSupervised: false, joinSupervised: false, peopleMin: 3, peopleMax: null, required: false, takesGuests: false }, null] },
        ],
      },
      leadingWaits: {
        about: "Whether leading waits for one of the team's admins (issues #605, #788): said on its own, or because joining waits.",
        params: ["team"],
        run: leadingWaits,
        cases: [
          { name: "anyone leads", args: [{ leadSupervised: false, joinSupervised: false }] },
          { name: "supervised", args: [{ leadSupervised: true, joinSupervised: false }] },
          { name: "joining waits", args: [{ leadSupervised: false, joinSupervised: true }] },
        ],
      },
      eventTeamProblem: {
        about: "Why a team's numbers don't hold together (issue #605): a max under the min, or under the leaders. Null when they do.",
        params: ["team"],
        run: eventTeamProblem,
        cases: [
          { name: "5 to 8, 1 leader", args: [{ leaders: 1, peopleMin: 5, peopleMax: 8 }] },
          { name: "max under min", args: [{ leaders: 1, peopleMin: 5, peopleMax: 4 }] },
          { name: "max under leaders", args: [{ leaders: 3, peopleMin: null, peopleMax: 2 }] },
          { name: "nothing said", args: [{ leaders: 0, peopleMin: null, peopleMax: null }] },
        ],
      },
      teamsFromNeeds: {
        about: "An event type's teams from what an organisation's event needs (issue #605): each team with its leaders and people, what's left out at its defaults (1 leader, 1 person).",
        params: ["needs"],
        run: teamsFromNeeds,
        cases: [
          { name: "said and left out", args: [[{ teamId: "t_worship", leaders: 2, leadSupervised: true, joinSupervised: true, peopleMin: 5, peopleMax: 8, required: true }, { teamId: "t_welcome" }]] },
          { name: "teams that clash", args: [[{ teamId: "t_worship", clashesWith: ["t_kids"] }, { teamId: "t_kids", clashesWith: [] }]] },
        ],
      },
      teamsClash: {
        about: "Whether two teams of an event clash (issue #949): one person can't serve in both the same day. Said by either, it holds for both.",
        params: ["a", "b"],
        run: teamsClash,
        cases: [
          { name: "said by the first", args: [{ teamId: "t_worship", clashesWith: ["t_kids"] }, { teamId: "t_kids" }] },
          { name: "said by the second", args: [{ teamId: "t_worship" }, { teamId: "t_kids", clashesWith: ["t_worship"] }] },
          { name: "with another team only", args: [{ teamId: "t_worship", clashesWith: ["t_welcome"] }, { teamId: "t_kids" }] },
          { name: "never with itself", args: [{ teamId: "t_worship", clashesWith: ["t_worship"] }, { teamId: "t_worship", clashesWith: ["t_worship"] }] },
        ],
      },
      withTeamsClash: {
        about: "An event's teams with two of them clashing, or no longer (issue #949): said on both sides, the others as they were.",
        params: ["teams", "a", "b", "clash"],
        run: (teams: { teamId: string; clashesWith?: string[] }[], a: string, b: string, clash: boolean) => withTeamsClash(teams, a, b, clash),
        cases: [
          { name: "clashing", args: [[{ teamId: "t_worship" }, { teamId: "t_kids", clashesWith: ["t_welcome"] }, { teamId: "t_welcome", clashesWith: ["t_kids"] }], "t_worship", "t_kids", true] },
          { name: "no longer, said on one side only", args: [[{ teamId: "t_worship", clashesWith: ["t_kids"] }, { teamId: "t_kids" }], "t_kids", "t_worship", false] },
        ],
      },
      missingRequired: {
        about: "The required parts (issue #528) a date's line-up doesn't fill yet, by key: declined places don't count.",
        params: ["parts", "lineup"],
        run: missingRequired,
        cases: [
          {
            name: "host filled, music leader declined, drums not required",
            args: [
              [
                { part: "HOST", count: 1, required: true },
                { part: "MUSIC_LEADER", count: 1, required: true },
                { part: "DRUMS", count: 1 },
              ],
              [
                { partKey: "HOST", status: "PENDING" },
                { partKey: "MUSIC_LEADER", status: "DECLINED" },
              ],
            ],
          },
          { name: "two needed, one on it: still missing", args: [[{ name: "Ushers", count: 2, required: true }], [{ partKey: "name:ushers", status: "ACCEPTED" }]] },
        ],
      },
      volunteerOptions: {
        about: "The open places (issue #528) someone may take: parts open to one of their teams, with places left, they aren't on already; given what they play (issue #605), only those they cover - the team's leading place is anyone's.",
        params: ["parts", "lineup", "userId", "teamIds", "member"],
        run: (parts: EventPart[], lineup: { userId: string | null; partKey: string; status: AssignmentStatus }[], userId: string, teamIds: string[], member?: { instruments: string[]; techRoles: string[]; positionIds?: string[] }) => volunteerOptions(parts, lineup, userId, new Set(teamIds), member),
        cases: [
          {
            name: "open to their team, another team, full, already on it",
            args: [
              [
                { part: "MUSIC_LEADER", count: 1, openTo: ["music"] },
                { part: "MEDIA_OPERATOR", count: 2, openTo: ["youth"] },
                { part: "SOUND_ENGINEER", count: 1, openTo: ["music"] },
                { part: "BACKING_VOCALS", count: 2, openTo: ["music"] },
                { part: "DRUMS", count: 1 },
              ],
              [
                { userId: "b", partKey: "SOUND_ENGINEER", status: "ACCEPTED" },
                { userId: "a", partKey: "BACKING_VOCALS", status: "ACCEPTED" },
              ],
              "a",
              ["music"],
            ],
          },
          { name: "a declined place is open again", args: [[{ part: "MUSIC_LEADER", count: 1, openTo: ["music"] }], [{ userId: "b", partKey: "MUSIC_LEADER", status: "DECLINED" }], "a", ["music"]] },
          {
            name: "only what they cover: the leading place, their instrument, their position",
            args: [
              [
                { part: "LEAD", count: 1, openTo: ["music"] },
                { part: "DRUMS", count: 1, openTo: ["music"] },
                { part: "BASS", count: 1, openTo: ["music"] },
                { position: "p1", count: 1, openTo: ["music"] },
                { position: "p2", count: 1, openTo: ["music"] },
                { name: "Slides", count: 1, openTo: ["music"] },
              ],
              [],
              "a",
              ["music"],
              { instruments: ["BASS"], techRoles: [], positionIds: ["p2"] },
            ],
          },
        ],
      },
      partCoverage: {
        about: "How a date's parts are covered by the members' answers: per part, those covering it available or if needed, and how many it's short.",
        params: ["parts", "members"],
        run: partCoverage,
        cases: [
          {
            name: "two vocals, drums, sound",
            args: [
              [
                { part: "LEAD_VOCALS", count: 1 },
                { part: "BACKING_VOCALS", count: 2 },
                { part: "DRUMS", count: 1 },
                { part: "SOUND_ENGINEER", count: 1 },
                { name: "Slides", count: 1 },
              ],
              [
                { instruments: ["LEAD_VOCALS", "BACKING_VOCALS"], techRoles: [], answer: "AVAILABLE" },
                { instruments: ["BACKING_VOCALS"], techRoles: [], answer: "IF_NEEDED" },
                { instruments: ["DRUMS"], techRoles: [], answer: "UNAVAILABLE" },
                { instruments: [], techRoles: ["SOUND_ENGINEER"], answer: null },
              ],
            ],
          },
          {
            name: "with a line-up: short of who's scheduled",
            args: [
              [
                { part: "DRUMS", count: 1 },
                { part: "BACKING_VOCALS", count: 2 },
              ],
              [{ instruments: ["DRUMS", "BACKING_VOCALS"], techRoles: [], answer: "AVAILABLE" }],
              [
                { partKey: "BACKING_VOCALS", status: "ACCEPTED" },
                { partKey: "BACKING_VOCALS", status: "DECLINED" },
              ],
            ],
          },
        ],
      },
      rehearsalDates: {
        about: "A rehearsal's dates: one per date of its event, that many days before, at its own time in the event's zone; cancelled with the date it's for.",
        params: ["event", "rehearsal", "from", "to", "changes"],
        run: rehearsalDates,
        cases: [
          {
            name: "Thursday evening before each Sunday, across the clocks going back",
            args: [
              { date: "2026-10-18", startTime: "10:00", durationMinutes: 90, timeZone: "Europe/Paris", repeat: { everyWeeks: 1 } },
              { daysBefore: 3, startTime: "19:30", durationMinutes: 120 },
              "2026-10-14",
              "2026-10-30",
              [{ date: "2026-10-25", cancelled: true }],
            ],
          },
          { name: "the same day, before", args: [{ date: "2026-10-18", startTime: "10:00", durationMinutes: 90, timeZone: "UTC" }, { daysBefore: 0, startTime: "08:30", durationMinutes: 60 }, "2026-10-01", "2026-10-31", []] },
        ],
      },
      dayBeforeReminderDue: {
        about: "Whether a date's day-before reminder is due: the day before, from 18:00 to midnight in the event's zone; not on the day itself.",
        params: ["date", "startsAt", "timeZone", "now"],
        run: dayBeforeReminderDue,
        cases: [
          { name: "the day before, 17:59 in Paris: not yet", args: ["2026-10-18", "2026-10-18T08:00:00Z", "Europe/Paris", "2026-10-17T15:59:00Z"] },
          { name: "the day before, 18:00 in Paris", args: ["2026-10-18", "2026-10-18T08:00:00Z", "Europe/Paris", "2026-10-17T16:00:00Z"] },
          { name: "the day itself, before it starts: no (it says tomorrow)", args: ["2026-10-18", "2026-10-18T08:00:00Z", "Europe/Paris", "2026-10-18T06:00:00Z"] },
          { name: "once it started: no", args: ["2026-10-18", "2026-10-18T08:00:00Z", "Europe/Paris", "2026-10-18T08:00:00Z"] },
          { name: "two days before: no", args: ["2026-10-18", "2026-10-18T08:00:00Z", "Europe/Paris", "2026-10-16T20:00:00Z"] },
        ],
      },
      deadlineReminderDue: {
        about: "Whether the reminder that answers are due is due: the day before the deadline from 10:00 in the asker's zone, or on the deadline itself.",
        params: ["deadline", "timeZone", "now"],
        run: deadlineReminderDue,
        cases: [
          { name: "the day before, 09:00 in New York: not yet", args: ["2026-10-20", "America/New_York", "2026-10-19T13:00:00Z"] },
          { name: "the day before, 10:00 in New York", args: ["2026-10-20", "America/New_York", "2026-10-19T14:00:00Z"] },
          { name: "the deadline itself", args: ["2026-10-20", "America/New_York", "2026-10-20T23:00:00Z"] },
          { name: "after it: no", args: ["2026-10-20", "America/New_York", "2026-10-21T05:00:00Z"] },
        ],
      },
      notificationPush: {
        about: "A notification on a device's screen: one by its own words, several under one title with the first three listed.",
        params: ["items", "locale"],
        run: (items: { kind: NotificationKind; data: NotificationData }[], locale: string) => notificationPush(items, locale === "fr" ? frMessages : enMessages, locale),
        cases: [
          { name: "one", args: [[{ kind: "EVENT_CANCELLED", data: { event: "Morning service", team: "Worship team" } }], "en"] },
          {
            name: "four",
            args: [
              ["2026-10-18", "2026-10-25", "2026-11-01", "2026-11-08"].map((date) => ({ kind: "EVENT_DATE_CHANGED", data: { event: "Morning service", date, team: "Worship team", startTime: "09:30" } })),
              "en",
            ],
          },
        ],
      },
      quietHoursEnd: {
        about: "When someone's quiet hours end, if they're on: over midnight when they end earlier than they start, in their time zone; null when not on.",
        params: ["quiet", "now"],
        run: quietHoursEnd,
        cases: [
          { name: "none", args: [null, "2026-10-10T23:00:00Z"] },
          { name: "night, before midnight (Paris)", args: [{ from: "22:00", to: "07:00", timeZone: "Europe/Paris" }, "2026-10-10T21:30:00Z"] },
          { name: "night, after midnight (Paris)", args: [{ from: "22:00", to: "07:00", timeZone: "Europe/Paris" }, "2026-10-11T03:00:00Z"] },
          { name: "night, in the day: not on", args: [{ from: "22:00", to: "07:00", timeZone: "Europe/Paris" }, "2026-10-11T12:00:00Z"] },
          { name: "the night the clocks go back", args: [{ from: "22:00", to: "07:00", timeZone: "Europe/Paris" }, "2026-10-24T21:30:00Z"] },
          { name: "in the day", args: [{ from: "13:00", to: "15:00", timeZone: "America/New_York" }, "2026-10-10T17:30:00Z"] },
          { name: "at the end: not on", args: [{ from: "13:00", to: "15:00", timeZone: "UTC" }, "2026-10-10T15:00:00Z"] },
        ],
      },
      isPushEndpoint: {
        about: "Whether a device's push address is a push service's (Google, Mozilla, Apple, Microsoft), https only, or one of the given stand-ins: the server posts to it, so nowhere else.",
        params: ["endpoint", "extraOrigins"],
        run: isPushEndpoint,
        cases: [
          { name: "Google", args: ["https://fcm.googleapis.com/fcm/send/abc:def", []] },
          { name: "Mozilla", args: ["https://updates.push.services.mozilla.com/wpush/v2/gAAAA", []] },
          { name: "Apple", args: ["https://web.push.apple.com/QGuQ", []] },
          { name: "Microsoft", args: ["https://wns2-par02p.notify.windows.com/w/?token=x", []] },
          { name: "not https", args: ["http://fcm.googleapis.com/fcm/send/abc", []] },
          { name: "another host", args: ["https://fcm.googleapis.com.evil.example/fcm", []] },
          { name: "an inside address", args: ["https://169.254.169.254/latest", []] },
          { name: "another port", args: ["https://fcm.googleapis.com:8443/fcm/send/abc", []] },
          { name: "a stand-in for tests", args: ["http://localhost:3997/push/1", ["http://localhost:3997"]] },
          { name: "not an address", args: ["nope", []] },
        ],
      },
      calendarFeed: {
        about: "A personal calendar feed (iCalendar): each date one signed up for, its times in UTC, text escaped, lines folded at 75 octets with CRLF.",
        params: ["entries", "options"],
        run: calendarFeed,
        cases: [
          {
            name: "one date, with a place, a long description and characters to escape",
            args: [
              [
                {
                  uid: "evt_1-2026-10-11@songverse",
                  start: "2026-10-11T08:00:00.000Z",
                  end: "2026-10-11T10:00:00.000Z",
                  title: "Morning service, Worship team",
                  location: "Main hall; side door",
                  description: "The set: https://app.example.com/sets/abc - planned by Sam\nArrive at 9:15 for the soundcheck. Les chants à répéter sont dans la liste.",
                  url: "https://app.example.com/sets/abc",
                },
              ],
              { name: "Songverse - Alex", now: "2026-10-01T12:00:00.000Z" },
            ],
          },
          { name: "nothing signed up for", args: [[], { name: "Songverse - Alex", now: "2026-10-01T12:00:00.000Z", refreshMinutes: 30 }] },
        ],
      },
      setListing: {
        about: "Where a set is listed for someone: coming or undated, a set made by hand in the sidebar, an event's set in the sidebar if they signed up, on the Sets page only if not; once its date is over, under Past, then in the archive - an event's set they didn't take part in hidden.",
        params: ["set"],
        run: setListing,
        cases: [
          { name: "made by hand", args: [{ fromEvent: false }] },
          { name: "coming, signed up", args: [{ fromEvent: true, signedUp: true, past: false }] },
          { name: "coming, not signed up", args: [{ fromEvent: true, signedUp: false, past: false }] },
          { name: "past, took part", args: [{ fromEvent: true, signedUp: true, past: true }] },
          { name: "past, didn't take part", args: [{ fromEvent: true, signedUp: false, past: true }] },
          { name: "past for a while, took part", args: [{ fromEvent: true, signedUp: true, past: true, archived: true }] },
          { name: "made by hand, its date over", args: [{ fromEvent: false, past: true }] },
          { name: "made by hand, over for a while", args: [{ fromEvent: false, past: true, archived: true }] },
        ],
      },
      isPastDate: {
        about: "Whether a date is over: before today in the team's time zone. An event's date is still coming on the day.",
        params: ["date", "now", "timeZone"],
        run: isPastDate,
        cases: [
          { name: "the same day, in the evening", args: ["2026-10-11", "2026-10-11T21:00:00.000Z", "Europe/Paris"] },
          { name: "the day after", args: ["2026-10-11", "2026-10-11T23:30:00.000Z", "Europe/Paris"] },
        ],
      },
    },
  },
  {
    area: "notes",
    about:
      "Notes on songs (issue #256): where one is pinned as the song changes (moved up, never dropped), the passes of a chart it shows on, and which a viewer sees.",
    functions: {
      resolveNoteAnchor: {
        about: "A note's anchor as the song is now: what it was pinned to, or moved up (chord, line, section, song) when that's gone.",
        params: ["song", "anchor"],
        run: resolveNoteAnchor,
        cases: [
          { name: "the whole song", args: [SONG, { kind: "song" }] },
          { name: "a chord that's there", args: [SONG, { kind: "chord", sectionId: "sec_verse", lineId: "line_v1", chordId: "chd_v2", passId: "fi_verse" }] },
          { name: "a chord that's gone: its line", args: [SONG, { kind: "chord", sectionId: "sec_verse", lineId: "line_v1", chordId: "chd_gone" }] },
          { name: "a line that's gone: its section", args: [SONG, { kind: "line", sectionId: "sec_chorus", lineId: "line_gone", passId: "fi_chorus2" }] },
          { name: "a section that's gone: the song", args: [SONG, { kind: "afterLine", sectionId: "sec_gone", lineId: "line_gone" }] },
          { name: "a line moved to another section", args: [SONG, { kind: "line", sectionId: "sec_chorus", lineId: "line_v3" }] },
          { name: "a pass that's gone: every pass", args: [SONG, { kind: "section", sectionId: "sec_chorus", passId: "fi_gone" }] },
          { name: "a word past the end of its line", args: [SONG, { kind: "word", sectionId: "sec_chorus", lineId: "line_c1", at: 400 }] },
          { name: "between sections, after a pass that's gone", args: [SONG, { kind: "afterPass", passId: "fi_gone" }] },
        ],
      },
      notePasses: {
        about: "The passes of a chart a note shows on: one, every pass of its section, only those showing its line, or none (the song's notes are above the chart).",
        params: ["chart", "anchor"],
        run: (chart: { passes: { id: string; section: { id: string }; lines: { id: string }[] }[] }, anchor: Parameters<typeof notePasses>[1]) => notePasses(chart as Parameters<typeof notePasses>[0], anchor),
        cases: [
          { name: "the chorus, every pass", args: [renderChart(SONG_WITH_PASSES as never), { kind: "section", sectionId: "sec_chorus" }] },
          { name: "the chorus, its second pass", args: [renderChart(SONG_WITH_PASSES as never), { kind: "section", sectionId: "sec_chorus", passId: "fi_chorus_up" }] },
          { name: "a line some passes leave out", args: [renderChart(SONG_WITH_PASSES as never), { kind: "line", sectionId: "sec_verse", lineId: "line_v1" }] },
          { name: "a pass an arrangement doesn't have: the section's first", args: [renderChart(SONG as never, ARRANGEMENT as never), { kind: "section", sectionId: "sec_verse", passId: "fi_verse" }] },
          { name: "the whole song", args: [renderChart(SONG as never), { kind: "song" }] },
        ],
      },
      shownNotes: {
        about: "The notes a viewer's Display setting shows: ALL, MINE or NONE; resolved ones never.",
        params: ["notes", "show", "viewerId"],
        run: shownNotes,
        cases: [
          { name: "all", args: [[{ id: "n1", authorId: "u1", resolved: false }, { id: "n2", authorId: "u2", resolved: false }, { id: "n3", authorId: "u2", resolved: true }], "ALL", "u1"] },
          { name: "mine", args: [[{ id: "n1", authorId: "u1", resolved: false }, { id: "n2", authorId: "u2", resolved: false }], "MINE", "u1"] },
          { name: "none", args: [[{ id: "n1", authorId: "u1", resolved: false }], "NONE", "u1"] },
        ],
      },
      notePresetOf: {
        about: "The preset a note style is (issue #264), when its placement, look, size and colour all match one; else none (changed from it).",
        params: ["style"],
        run: notePresetOf,
        cases: [
          { name: "the standard one", args: [{ placement: "below", look: "card", size: "M", color: "amber" }] },
          { name: "on stage", args: [{ placement: "beside", look: "plain", size: "L", color: "amber" }] },
          { name: "the margin one in another colour", args: [{ placement: "margin", look: "minimal", size: "M", color: "blue" }] },
        ],
      },
    },
  },
  {
    area: "live",
    about:
      "A set's live session (issue #247, docs/live-session.md): every change is an op from a person on a device, applied by one function wherever the session runs - the API, or Oneverse Pulse when the room runs on its own - so the two never disagree on what a command does.",
    functions: {
      applyLiveOp: {
        about:
          "The session after an op, at `now` (ms): `{ok, changed, session}` (session null: none, or ended), or `{ok: false, code, message}` refused as forbidden, stale or bad-request. Each change goes up `rev`; a change of what's presented goes up `presentingRev` too, which a command's `basedOn` is checked against.",
        params: ["session", "actor", "op", "now", "context"],
        run: applyLiveOp,
        cases: [
          { name: "an editor starts a session by leading", args: [null, LIVE_EDITOR, { kind: "lead" }, 1000] },
          { name: "someone who can't edit the set can't lead", args: [null, LIVE_SINGER, { kind: "lead" }, 1000] },
          { name: "taking over the lead carries on from where it was", args: [LIVE_SESSION, { ...LIVE_EDITOR, userId: "u_b", name: "Bea", device: "i:2" }, { kind: "lead" }, 1000] },
          { name: "the leader moves to another song and slide", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "tempo", itemId: "item_2", presenting: { itemId: "item_2", slide: 0, black: false }, basedOn: 4 }, 1000] },
          { name: "the leader on another device doesn't lead", args: [LIVE_SESSION, { ...LIVE_EDITOR, device: "i:9" }, { kind: "tempo", itemId: "item_2" }, 1000] },
          { name: "the leader's metronome, read", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "tempo", metronome: { settings: { tempo: 72, numerator: 4, denominator: 4, beats: ["accent", "normal", "normal", "normal"], countIn: 1 }, playing: true, anchorAt: 900, anchorPosition: 0 } }, 1000] },
          { name: "a metronome that can't be read is refused", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "tempo", metronome: { playing: true } }, 1000] },
          { name: "stems played 3 times as fast are refused", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "tempo", stems: { songVersionId: "sv_1", title: "Grace", playing: true, position: 0, anchorAt: 0, speed: 3 } }, 1000] },
          { name: "the leader chooses what plays with two songs for everyone", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "tempo", playback: { item_1: "STEMS", item_2: "METRONOME" } }, 1000] },
          { name: "the leader leaves a song's playback to each person again", args: [{ ...LIVE_SESSION, playback: { item_1: "STEMS", item_2: "METRONOME" } }, LIVE_EDITOR, { kind: "tempo", playback: { item_1: null } }, 1000] },
          { name: "someone else can't choose what plays for everyone", args: [LIVE_SESSION, LIVE_SINGER, { kind: "tempo", playback: { item_1: "NONE" } }, 1000] },
          { name: "a source that isn't one is refused", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "tempo", playback: { item_1: "LOUD" } }, 1000] },
          { name: "the leader's played songs, for everyone, each once", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "tempo", played: ["item_1", "item_2", "item_1"] }, 1000] },
          { name: "the leader starts from the top: nothing played", args: [{ ...LIVE_SESSION, played: ["item_1"] }, LIVE_EDITOR, { kind: "tempo", played: [] }, 1000] },
          { name: "someone else can't mark songs played for everyone", args: [LIVE_SESSION, LIVE_SINGER, { kind: "tempo", played: ["item_1"] }, 1000] },
          { name: "taking over the lead keeps the songs played", args: [{ ...LIVE_SESSION, played: ["item_1"] }, { ...LIVE_EDITOR, userId: "u_b", name: "Bea", device: "i:2" }, { kind: "lead" }, 1000] },
          { name: "a presentation's next step: what was pressed on the slide is kept", args: [LIVE_PRESSED, LIVE_OPERATOR, { kind: "present", presenting: { itemId: "item_1", slide: 3, black: false } }, 1000] },
          { name: "something unplanned's next slide: where the set was left is kept (issue #1025)", args: [LIVE_UNPLANNED, LIVE_OPERATOR, { kind: "present", presenting: { itemId: "item_extra", slide: 1, black: false } }, 1000] },
          { name: "back in the set: it's forgotten", args: [LIVE_UNPLANNED, LIVE_OPERATOR, { kind: "present", presenting: { itemId: "item_1", slide: 2, black: false } }, 1000] },
          { name: "a slide past its steps: what was pressed goes", args: [LIVE_PRESSED, LIVE_OPERATOR, { kind: "present", presenting: { itemId: "item_1", slide: 4, black: false } }, 1000] },
          { name: "whoever presents pauses the slide's video (issue #995)", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "present", presenting: { itemId: "item_1", slide: 2, black: false, playback: LIVE_PLAYBACK }, basedOn: 4 }, 1000] },
          { name: "a video played 5 times as fast is refused", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "present", presenting: { itemId: "item_1", slide: 2, black: false, playback: { ...LIVE_PLAYBACK, speed: 5 } } }, 1000] },
          { name: "the slide's next step: what was asked of its video is kept", args: [LIVE_PLAYS, LIVE_OPERATOR, { kind: "present", presenting: { itemId: "item_1", slide: 3, black: false } }, 1000] },
          { name: "another slide: what was asked of the video goes", args: [LIVE_PLAYS, LIVE_OPERATOR, { kind: "present", presenting: { itemId: "item_1", slide: 4, black: false } }, 1000] },
          { name: "Next pressed twice from the same slide: the second is stale", args: [LIVE_SESSION, LIVE_OPERATOR, { kind: "present", presenting: { itemId: "item_1", slide: 3, black: false }, basedOn: 3 }, 1000] },
          { name: "a presenter moves the screens", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "present", presenting: { itemId: "item_1", slide: 3, black: false }, basedOn: 4 }, 1000] },
          { name: "the same slide again is no change", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "present", presenting: { itemId: "item_1", slide: 2, black: false } }, 1000] },
          { name: "the same slide of words edited since (another slide key): a change, the key kept", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "present", presenting: { itemId: "item_1", slide: 2, black: false, slideKey: "4-1x2y3z" } }, 1000] },
          { name: "a singer can't present", args: [LIVE_SESSION, LIVE_SINGER, { kind: "present", presenting: null }, 1000] },
          { name: "nobody can present without a session", args: [null, LIVE_EDITOR, { kind: "present", presenting: null }, 1000] },
          { name: "a slide that isn't a whole number is refused", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "present", presenting: { itemId: "item_1", slide: 1.5, black: false } }, 1000] },
          { name: "an operator locks the screens", args: [LIVE_SESSION, LIVE_OPERATOR, { kind: "screens", control: "exclusive" }, 1000] },
          { name: "locked: the leader's Live waits", args: [LIVE_LOCKED, LIVE_EDITOR, { kind: "tempo", presenting: { itemId: "item_1", slide: 3, black: false } }, 1000] },
          { name: "locked: the operator on another of their devices presents", args: [LIVE_LOCKED, { ...LIVE_OPERATOR, device: "i:7" }, { kind: "present", presenting: { itemId: "item_1", slide: 3, black: true } }, 1000] },
          { name: "locked: nobody else takes the screens", args: [LIVE_LOCKED, { ...LIVE_EDITOR, userId: "u_b", name: "Bea", device: "i:2" }, { kind: "screens", control: "shared" }, 1000] },
          { name: "giving back screens one doesn't have is no change", args: [LIVE_SESSION, LIVE_OPERATOR, { kind: "screens", control: null }, 1000] },
          { name: "taking the screens with no session starts one", args: [null, LIVE_OPERATOR, { kind: "screens", control: "shared" }, 1000] },
          { name: "the operator's device drops: the lock waits for them", args: [LIVE_LOCKED, LIVE_OPERATOR, { kind: "leave", dropped: true }, 5000] },
          { name: "the operator leaves: the screens are free at once", args: [LIVE_LOCKED, LIVE_OPERATOR, { kind: "leave", dropped: false }, 5000] },
          { name: "the operator's device is back within the minute: the lock is theirs again", args: [{ ...LIVE_LOCKED, screens: { ...LIVE_LOCKED.screens, leftAt: 1000 } }, LIVE_OPERATOR, { kind: "back" }, 30_000] },
          { name: "another of their devices back: no change", args: [{ ...LIVE_LOCKED, screens: { ...LIVE_LOCKED.screens, leftAt: 1000 } }, { ...LIVE_OPERATOR, device: "i:7" }, { kind: "back" }, 30_000] },
          { name: "back after the minute: nothing to take back", args: [{ ...LIVE_LOCKED, screens: { ...LIVE_LOCKED.screens, leftAt: 1000 } }, LIVE_OPERATOR, { kind: "back" }, 61_000] },
          { name: "a minute after the drop, the screens are the leader's again", args: [{ ...LIVE_LOCKED, screens: { ...LIVE_LOCKED.screens, leftAt: 1000 } }, LIVE_EDITOR, { kind: "present", presenting: null }, 61_000] },
          { name: "the leader offers the lead to someone in the set who can edit it (issue #732)", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "offer", userId: "u_b", name: "Bea" }, 1000] },
          { name: "not in the set or can't edit it: no name, refused", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "offer", userId: "u_s" }, 1000] },
          { name: "only the leader offers the lead", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "offer", userId: "u_b", name: "Bea" }, 1000] },
          { name: "who it's offered to says no", args: [{ ...LIVE_SESSION, leadOffer: { id: "u_b", name: "Bea" } }, { ...LIVE_EDITOR, userId: "u_b", name: "Bea", device: "i:2" }, { kind: "offer", userId: null }, 1000] },
          { name: "someone else can't take an offer back", args: [{ ...LIVE_SESSION, leadOffer: { id: "u_b", name: "Bea" } }, LIVE_SINGER, { kind: "offer", userId: null }, 1000] },
          { name: "who it's offered to takes the lead: the offer's gone", args: [{ ...LIVE_SESSION, leadOffer: { id: "u_b", name: "Bea" } }, { ...LIVE_EDITOR, userId: "u_b", name: "Bea", device: "i:2" }, { kind: "lead" }, 1000] },
          { name: "the leader hands presenting to someone in the set", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "presenter", userId: "u_s", name: "Sam", allow: true }, 1000] },
          { name: "not in the set: no name, refused", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "presenter", userId: "u_s", allow: true }, 1000] },
          { name: "someone who moves the screens lets a singer move them too (issue #561)", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "presenter", userId: "u_s", name: "Sam", allow: true }, 1000] },
          { name: "someone who doesn't move them can't let others", args: [LIVE_SESSION, LIVE_SINGER, { kind: "presenter", userId: "u_x", name: "Xi", allow: true }, 1000] },
          { name: "a singer marks the next line sung: a change of what's presented", args: [{ ...LIVE_SESSION, presenters: [{ id: "u_s", name: "Sam" }] }, LIVE_SINGER, { kind: "present", presenting: { itemId: "item_1", slide: 2, line: 1, black: false }, basedOn: 4 }, 1000] },
          { name: "locked: the leader overrules the operator and takes the screens", args: [LIVE_LOCKED, LIVE_EDITOR, { kind: "screens", control: "shared" }, 1000] },
          { name: "locked: the leader frees the screens", args: [LIVE_LOCKED, LIVE_EDITOR, { kind: "screens", control: null }, 1000] },
          { name: "someone who cues moves the screens to the next song (issue #322)", args: [LIVE_SESSION, LIVE_CUER, { kind: "cue", direction: "next", to: "item", basedOn: 4 }, 1000, CUE] },
          { name: "someone who cues moves the screens to the next section", args: [LIVE_SESSION, LIVE_CUER, { kind: "cue", direction: "next", to: "section" }, 1000, CUE] },
          { name: "a cue pressed twice from the same slide: the second is stale", args: [LIVE_SESSION, LIVE_CUER, { kind: "cue", direction: "next", to: "item", basedOn: 3 }, 1000, CUE] },
          { name: "a singer who doesn't cue can't", args: [LIVE_SESSION, LIVE_SINGER, { kind: "cue", direction: "next", to: "item" }, 1000, CUE] },
          { name: "a presenter may cue too: back to the song's first section", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "cue", direction: "previous", to: "section" }, 1000, CUE] },
          { name: "locked: nobody else cues", args: [LIVE_LOCKED, LIVE_CUER, { kind: "cue", direction: "next", to: "item" }, 1000, CUE] },
          { name: "past the set's last item: no change", args: [{ ...LIVE_SESSION, presenting: { itemId: "item_3", slide: 0, black: false } }, LIVE_CUER, { kind: "cue", direction: "next", to: "item" }, 1000, CUE] },
          { name: "a cue where the set isn't known is refused", args: [LIVE_SESSION, LIVE_CUER, { kind: "cue", direction: "next", to: "item" }, 1000] },
          { name: "a cue to somewhere it doesn't know is refused", args: [LIVE_SESSION, LIVE_CUER, { kind: "cue", direction: "up", to: "item" }, 1000, CUE] },
          { name: "someone who may present holds the next move (issue #895)", args: [LIVE_AUTO, LIVE_PRESENTER, { kind: "hold", on: true }, 2000] },
          { name: "held already: no change", args: [LIVE_HELD, LIVE_PRESENTER, { kind: "hold", on: true }, 3000] },
          { name: "let go on, from where the time stood", args: [LIVE_HELD, LIVE_PRESENTER, { kind: "hold", on: false }, 9000] },
          { name: "nothing moves by itself: nothing to hold", args: [LIVE_SESSION, LIVE_PRESENTER, { kind: "hold", on: true }, 2000] },
          { name: "a singer can't hold it", args: [LIVE_AUTO, LIVE_SINGER, { kind: "hold", on: true }, 2000] },
          { name: "taking over the lead keeps the next move", args: [LIVE_AUTO, { ...LIVE_EDITOR, userId: "u_b", name: "Bea", device: "i:2" }, { kind: "lead" }, 2000] },
          { name: "an editor ends it", args: [LIVE_SESSION, { ...LIVE_EDITOR, device: "i:9" }, { kind: "end" }, 1000] },
          { name: "an op nobody knows is refused", args: [LIVE_SESSION, LIVE_EDITOR, { kind: "dance" }, 1000] },
        ],
      },
      liveSessionAt: {
        about: "The session as it is at `now`: screens whose operator's device dropped LIVE_SCREENS_GRACE_MS (a minute) ago or more are the leader's again.",
        params: ["session", "now"],
        run: liveSessionAt,
        cases: [
          { name: "within the minute", args: [{ ...LIVE_LOCKED, screens: { ...LIVE_LOCKED.screens, leftAt: 1000 } }, 60_999] },
          { name: "after it", args: [{ ...LIVE_LOCKED, screens: { ...LIVE_LOCKED.screens, leftAt: 1000 } }, 61_000] },
        ],
      },
      cueItem: {
        about: "A set item as a cue sees it (issue #322), from its slides as the screens cut them: the first slide of each section (where the pass changes) and the slides' key; no slides known: one section and no key.",
        params: ["id", "slides"],
        run: cueItem,
        cases: [
          {
            name: "a song of a verse in two slides, a chorus, and a verse again",
            args: [
              "item_1",
              [
                { passIndex: 0, lines: ["Amazing grace", "how sweet the sound"] },
                { passIndex: 0, lines: ["That saved a wretch", "like me"] },
                { passIndex: 1, lines: ["My chains are gone"] },
                { passIndex: 2, lines: ["Twas grace that taught"] },
              ],
            ],
          },
          {
            name: "a deck with a hidden slide a button opens, in two steps",
            args: [
              "item_3",
              [
                { passIndex: 0, lines: ["Menu"] },
                { passIndex: 1, lines: ["See you"] },
                { passIndex: 2, lines: ["The way in"], aside: { before: 0, after: 3 } },
                { passIndex: 2, lines: ["The way in"], aside: { before: 2, after: 1 } },
              ],
            ],
          },
          { name: "words not known", args: ["item_2", null] },
        ],
      },
      cueTarget: {
        about: "Where a cue goes (issue #322): the first slide of the next or previous item, or section - past an item's last section the next item's first, before its first the previous item's last; back from inside a section, its own start. Nothing shown, or an item no longer in the set: the first item. Null: nowhere to go.",
        params: ["items", "presenting", "direction", "to"],
        run: cueTarget,
        cases: [
          { name: "next song", args: [CUE_ITEMS, { itemId: "item_1", slide: 3, black: false }, "next", "item"] },
          { name: "previous song from the first: nowhere", args: [CUE_ITEMS, { itemId: "item_1", slide: 3, black: false }, "previous", "item"] },
          { name: "next section within the song", args: [CUE_ITEMS, { itemId: "item_1", slide: 3, black: false }, "next", "section"] },
          { name: "next section from the song's last: the next song", args: [CUE_ITEMS, { itemId: "item_1", slide: 6, black: false }, "next", "section"] },
          { name: "previous section from inside one: its own start", args: [CUE_ITEMS, { itemId: "item_1", slide: 3, black: false }, "previous", "section"] },
          { name: "previous section from a section's start", args: [CUE_ITEMS, { itemId: "item_1", slide: 2, black: false }, "previous", "section"] },
          { name: "previous section from an item's first: the previous item's last", args: [CUE_ITEMS, { itemId: "item_2", slide: 0, black: false }, "previous", "section"] },
          { name: "nothing shown: the first item", args: [CUE_ITEMS, null, "next", "item"] },
          { name: "an item no longer in the set: the first item", args: [CUE_ITEMS, { itemId: "gone", slide: 1, black: false }, "next", "section"] },
          { name: "words not known: no key", args: [CUE_ITEMS, { itemId: "item_2", slide: 0, black: false }, "next", "item"] },
          { name: "next section from a deck's hidden slide: the one shown after it", args: [[{ id: "item_3", sections: [0, 1], asides: { 2: { before: 0, after: 1 } } }], { itemId: "item_3", slide: 2, black: false }, "next", "section"] },
          { name: "an empty set", args: [[], null, "next", "item"] },
        ],
      },
      mayCue: {
        about: "Whether someone may cue now (issue #322): anyone who may present, or cues by a role - and the screens aren't locked to someone else.",
        params: ["session", "actor"],
        run: mayCue,
        cases: [
          { name: "someone who cues", args: [LIVE_SESSION, LIVE_CUER] },
          { name: "a singer", args: [LIVE_SESSION, LIVE_SINGER] },
          { name: "someone who cues, while the screens are locked", args: [LIVE_LOCKED, LIVE_CUER] },
        ],
      },
      mayRoute: {
        about: "Whether someone may route the screens now (issue #322): change their layers and overlays - who can edit the set, runs screens or routes by a role, and only the holder while they're locked.",
        params: ["session", "actor"],
        run: mayRoute,
        cases: [
          { name: "someone who routes", args: [LIVE_SESSION, LIVE_ROUTER] },
          { name: "someone handed presenting doesn't route", args: [LIVE_SESSION, LIVE_PRESENTER] },
          { name: "someone who routes, while the screens are locked", args: [LIVE_LOCKED, LIVE_ROUTER] },
          { name: "the leader, while someone else has them locked", args: [LIVE_LOCKED, LIVE_EDITOR] },
          { name: "the operator holding them locked", args: [LIVE_LOCKED, LIVE_OPERATOR] },
          { name: "no session: who may lead, run or route screens", args: [null, LIVE_ROUTER] },
        ],
      },
      mayPresent: {
        about: "Whether someone may present now (issue #305): they lead, run screens, can edit the set or were handed it - and the screens aren't locked to someone else.",
        params: ["session", "actor"],
        run: mayPresent,
        cases: [
          { name: "someone handed it", args: [LIVE_SESSION, LIVE_PRESENTER] },
          { name: "a singer", args: [LIVE_SESSION, LIVE_SINGER] },
          { name: "the leader, while someone else has them locked", args: [LIVE_LOCKED, LIVE_EDITOR] },
          { name: "no session: who may lead or run screens", args: [null, LIVE_OPERATOR] },
        ],
      },
    },
  },
  {
    area: "recording-chords",
    about: "A recording's chords (issue #393), as the stem separation's analysis finds them, laid on its beats and bars to suggest them in a chart",
    functions: {
      readRecordingChords: {
        about: "The chords a server sent or a row stores: in order and not overlapping, each part valid, else null (never a partial list); stretches without a chord dropped; times to the millisecond; the bass only when it isn't the root",
        params: ["list"],
        run: readRecordingChords,
        cases: [
          { name: "a chord, none, a chord over its third", args: [[{ start: 0.4204, end: 2, root: 7, quality: "maj" }, { start: 2, end: 2.5, label: "N" }, { start: 2.5, end: 4, root: 0, quality: "maj", bass: 4 }]] },
          { name: "overlapping: none kept", args: [[{ start: 0, end: 2, root: 7, quality: "maj" }, { start: 1, end: 3, root: 0, quality: "maj" }]] },
          { name: "a quality it doesn't know", args: [[{ start: 0, end: 2, root: 7, quality: "maj9" }]] },
        ],
      },
      recordingChordSymbol: {
        about: "A recording's chord as a chord symbol, moved `steps` semitones to the song's key and spelled for it (flats in F, Bb, Dm…, sharps otherwise)",
        params: ["chord", "options"],
        run: recordingChordSymbol,
        cases: [
          { name: "C# minor in E", args: [{ root: 1, quality: "min" }, { key: "E" }] },
          { name: "the same in Ab: Db minor", args: [{ root: 1, quality: "min" }, { key: "Ab" }] },
          { name: "C over E, two semitones up in D", args: [{ root: 0, quality: "maj", bass: 4 }, { steps: 2, key: "D" }] },
          { name: "half-diminished", args: [{ root: 10, quality: "hdim7" }, { key: "F" }] },
          { name: "minor with a major seventh", args: [{ root: 9, quality: "minmaj7" }, {}] },
        ],
      },
      recordingSteps: {
        about: "The semitones from the recording's key to the song's, between -5 and 6; null when either isn't known",
        params: ["songKey", "recordingKey"],
        run: recordingSteps,
        cases: [
          { name: "D to E", args: ["E", "D"] },
          { name: "E to C: down", args: ["C", "E"] },
          { name: "minor keys", args: ["Bbm", "Cm"] },
          { name: "no recording key", args: ["C", null] },
        ],
      },
      recordingBars: {
        about: "The recording's bars from its beat map: one per downbeat, as long as the beats to the next (the last no longer than the one before), the chord sounding on each beat (read 30% into it, so a chord found a little early or late counts) and where it changes, beat 1 always",
        params: ["recording"],
        run: (recording: { map: { beats: number[]; downbeats: number[] }; chords: RecordingChord[] }) => recordingBars(recording.map, recording.chords),
        cases: [
          {
            name: "a chord changing on beat 3, found 80 ms late",
            args: [{ map: { beats: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], downbeats: [0, 2] }, chords: [{ start: 0.08, end: 1.1, root: 7, quality: "maj" }, { start: 1.1, end: 4, root: 0, quality: "maj" }] }],
          },
        ],
      },
      cuesFromChords: {
        about: "Where each pass of a chart starts in a recording, by matching the chart's chord on each bar's 1 through its order to the recording's: passes in order, the recording free to play bars the chart doesn't (an intro, an instrumental, a chorus once more) or leave a pass out, tried in each key unless given. Null when the chart has fewer than 8 bars with a chord or the recording agrees with fewer than 60% of them",
        params: ["passes", "recording", "options"],
        run: (passes: { sectionId: string; bars: string[] }[], recording: ChordBarsCase, options: { steps?: number | null }) => {
          const { map, chords } = chordRecording(recording);
          return cuesFromChords(chordChart(passes), recordingBars(map, chords), options);
        },
        cases: [
          { name: "an intro, an instrumental and a chorus once more, two semitones down", args: [CHORD_PASSES, { bars: ["-", "-", ...CHORD_VERSE, ...CHORD_CHORUS, "Em", "Em", ...CHORD_VERSE, ...CHORD_CHORUS, ...CHORD_CHORUS], steps: -2 }, {}] },
          { name: "the key given", args: [CHORD_PASSES, { bars: ["-", ...CHORD_VERSE, ...CHORD_CHORUS, ...CHORD_VERSE, ...CHORD_CHORUS] }, { steps: 0 }] },
          { name: "the recording plays something else", args: [CHORD_PASSES, { bars: ["A", "B", "E", "F", "A", "B", "E", "F", "A", "B", "E", "F", "A", "B", "E", "F"] }, { steps: 0 }] },
        ],
      },
      downbeatShift: {
        about: "How many beats the recording's bars should move so their 1 is where its chords change: the beat of the bar most chord changes fall on, when that's at least half of them and fewer than a quarter fall on the 1; 0 with fewer than 8 changes",
        params: ["recording"],
        run: (recording: { map: { beats: number[]; downbeats: number[] }; chords: RecordingChord[] }) => downbeatShift(recordingBars(recording.map, recording.chords)),
        cases: [
          {
            name: "every chord on beat 2",
            args: [
              {
                map: { beats: Array.from({ length: 48 }, (_, i) => i * 0.5), downbeats: Array.from({ length: 12 }, (_, i) => i * 2) },
                chords: Array.from({ length: 11 }, (_, i) => ({ start: i * 2 + 0.5, end: i * 2 + 2.5, root: [7, 0, 2, 4][i % 4], quality: "maj" })),
              },
            ],
          },
          { name: "every chord on the 1", args: [chordRecording({ bars: ["G", "C", "D", "Em", "G", "C", "D", "Em", "G", "C"] })] },
        ],
      },
      clickGrid: {
        about: "Where the metronome clicks with a recording (issue #448): the recording's time of each beat asked (0 = its first beat, bar 1; fractions for subdivisions; negative before it), on its beat map smoothed over 6 beats each side (a parabola) and moved so beat 0 is the first beat; before the map and past it, at the tempo of the nearest beats; a steady grid at `tempo` with no map or one more than a quarter beat from the first beat. Rounded to 0.1 ms here",
        params: ["beat", "beats"],
        run: (beat: { tempo: number; firstBeat: number; map: { beats: number[]; downbeats: number[] } | null }, beats: number[]) => {
          const grid = clickGrid(beat);
          return beats.map((n) => Math.round(grid.secondsAt(n) * 10000) / 10000);
        },
        cases: [
          { name: "no map", args: [{ tempo: 120, firstBeat: 1.5, map: null }, [-3, 0, 0.5, 4]] },
          {
            name: "a band slowing down, one beat 12 ms late",
            args: [
              {
                tempo: 100,
                firstBeat: 0.8,
                map: {
                  beats: Array.from({ length: 32 }, (_, i) => Math.round((0.8 + i * 0.6 + i * i * 0.0004 + (i === 9 ? 0.012 : 0)) * 1000) / 1000),
                  downbeats: Array.from({ length: 8 }, (_, i) => Math.round((0.8 + i * 4 * 0.6 + 16 * i * i * 0.0004) * 1000) / 1000),
                },
              },
              [-2, 0, 0.5, 9, 20, 31, 35],
            ],
          },
          { name: "a first beat set away from the map", args: [{ tempo: 120, firstBeat: 3.2, map: { beats: [2, 2.5, 3, 3.5, 4, 4.5], downbeats: [2, 4] } }, [0, 1]] },
        ],
      },
      shiftRecordingBeat: {
        about: "The recording's beat moved by hand (issue #448): `seconds` moves every beat and bar, `beats` moves the bars that many beats later (earlier when negative) on the same beats, a beat added before the first when they move back; nothing before 0:00; the first beat is the first bar's, beats listed from it, to the millisecond. With no map, only the first beat moves (a beat is 60 / tempo)",
        params: ["beat", "shift"],
        run: shiftRecordingBeat,
        cases: [
          { name: "20 ms later", args: [{ tempo: 120, firstBeat: 1, map: { beats: [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5], downbeats: [1, 3] } }, { seconds: 0.02 }] },
          { name: "the 1 a beat later", args: [{ tempo: 120, firstBeat: 1, map: { beats: [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5], downbeats: [1, 3] } }, { beats: 1 }] },
          { name: "the 1 a beat earlier", args: [{ tempo: 120, firstBeat: 1, map: { beats: [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5], downbeats: [1, 3] } }, { beats: -1 }] },
          { name: "no map", args: [{ tempo: 90, firstBeat: 0.4, map: null }, { beats: 1, seconds: -0.01 }] },
        ],
      },
    },
  },
  {
    area: "waveform",
    about: "Audio files' stored waveforms (issue #388), as GET …/attachments/waveforms sends them: one byte a slice, in base64",
    functions: {
      readWaveform: {
        about: "Levels 0-1 against the file's loudest (rounded to 3 places here); null when there are none",
        params: ["wire"],
        run: (wire: Parameters<typeof readWaveform>[0]) => {
          const read = readWaveform(wire);
          return read && { ...read, levels: Array.from(read.levels, (level) => Math.round(level * 1000) / 1000) };
        },
        cases: [
          { name: "five slices", args: [{ rate: 100, seconds: 0.05, loudest: 0.8, peaks: "AECA/xA=" }] },
          { name: "none (a file that couldn't be read)", args: [{ rate: 100, seconds: 0, loudest: 0, peaks: "" }] },
          { name: "not base64", args: [{ rate: 100, seconds: 1, loudest: 1, peaks: "%%%" }] },
        ],
      },
      waveformPeakBetween: {
        about: "The loudest level from one time to another (s)",
        params: ["levels", "rate", "from", "to"],
        run: waveformPeakBetween,
        cases: [
          { name: "within", args: [[0, 0.25, 0.5, 1, 0.0625], 100, 0, 0.015] },
          { name: "past the end", args: [[0, 0.25, 0.5, 1, 0.0625], 100, 0.035, 9] },
          { name: "before the start", args: [[0, 0.25, 0.5, 1, 0.0625], 100, -1, -0.5] },
        ],
      },
      waveformSlices: {
        about: "A fixed number of levels across the whole of it, each the loudest of its share",
        params: ["levels", "count"],
        run: waveformSlices,
        cases: [
          { name: "fewer", args: [[0, 0.25, 0.5, 1, 0.0625], 2] },
          { name: "more than there are", args: [[0.5, 1], 4] },
          { name: "none", args: [[], 3] },
        ],
      },
    },
  },
  {
    area: "playback",
    about: "What plays with a song (issue #366): the sources it offers, the default, and the files each plays",
    functions: {
      playbackSourcesOf: {
        about: "The sources a song offers, in the order they're listed",
        params: ["material"],
        run: playbackSourcesOf,
        cases: [
          { name: "nothing at all", args: [{ files: [], youtube: false }] },
          { name: "a master and a video", args: [{ files: [PLAYBACK_MASTER], youtube: true, tempo: 72 }] },
          { name: "stems only", args: [{ files: PLAYBACK_STEMS, youtube: false }] },
          { name: "stems with a take", args: [{ files: [...PLAYBACK_STEMS, PLAYBACK_TAKE], youtube: false }] },
          { name: "a multitrack of takes only", args: [{ files: [{ ...PLAYBACK_TAKE, multitrackId: "mt_new" }], youtube: false }] },
        ],
      },
      defaultPlaybackSource: {
        about: "What plays when nothing's chosen: master, then stems (with takes), then the video, then the metronome when the tempo is known",
        params: ["material"],
        run: defaultPlaybackSource,
        cases: [
          { name: "a master and stems", args: [{ files: [PLAYBACK_MASTER, ...PLAYBACK_STEMS], youtube: true }] },
          { name: "stems with a take", args: [{ files: [...PLAYBACK_STEMS, PLAYBACK_TAKE], youtube: true }] },
          { name: "a video", args: [{ files: [], youtube: true, tempo: 72 }] },
          { name: "a tempo only", args: [{ files: [], youtube: false, tempo: 72 }] },
          { name: "nothing", args: [{ files: [], youtube: false }] },
        ],
      },
      resolvePlaybackSource: {
        about: "The first choice the song still offers (the leader's, then the person's), else the default",
        params: ["material", "first", "second"],
        run: resolvePlaybackSource,
        cases: [
          { name: "the person's choice", args: [{ files: [PLAYBACK_MASTER, ...PLAYBACK_STEMS], youtube: false }, null, "STEMS"] },
          { name: "the leader's before the person's", args: [{ files: [PLAYBACK_MASTER, ...PLAYBACK_STEMS], youtube: false }, "METRONOME", "STEMS"] },
          { name: "a choice the song no longer offers", args: [{ files: [PLAYBACK_MASTER], youtube: false }, null, "TAKES"] },
        ],
      },
      filesForSource: {
        about: "A multitrack's files as a source plays them: STEMS without the takes, unless it has nothing else",
        params: ["files", "source"],
        run: (files: PlaybackFileCase[], source: PlaybackSource) => filesForSource(files, source).map((file) => file.filename),
        cases: [
          { name: "stems leave the take out", args: [[...PLAYBACK_STEMS, PLAYBACK_TAKE], "STEMS"] },
          { name: "takes keep it", args: [[...PLAYBACK_STEMS, PLAYBACK_TAKE], "TAKES"] },
          { name: "only takes", args: [[PLAYBACK_TAKE], "STEMS"] },
        ],
      },
    },
  },
  {
    area: "slides",
    about:
      "Decks of slides (Oneverse Slides, issue #646): a DeckDocument v1 read and checked, the slides every client cuts it into for the screens, a slide's words and name, colours as a screen draws them, and the files a deck keeps.",
    functions: {
      readDeckDocument: {
        about: "A stored deck, checked: defaults filled in; anything that isn't a DeckDocument v1, an unknown field or an id used twice is refused.",
        params: ["json"],
        run: readDeckDocument,
        cases: [
          { name: "a deck with its defaults filled in", args: [DECK] },
          { name: "another $schema", args: [{ ...DECK, $schema: "deck-document/v2" }] },
          { name: "a field it doesn't know", args: [{ ...DECK, theme: "dark" }] },
          { name: "a slide's id twice", args: [{ ...DECK, slides: [DECK.slides[0], DECK.slides[0]] }] },
          { name: "a colour that isn't one", args: [{ ...DECK, slides: [{ id: "sld_a", background: { color: "red" } }] }] },
        ],
      },
      deckSlides: {
        about: "A deck as the screens cut it: one slide each, hidden ones skipped, its words as lines, its id as passId and in `deck`. The hidden ones an element's goTo opens (issue #844) come after them, each with an `aside`: the slides Back and Next go to from it.",
        params: ["deck"],
        run: (json: unknown) => deckSlides(readDeckDocument(json)),
        cases: [
          { name: "a hidden slide skipped", args: [DECK] },
          {
            name: "a hidden slide a button opens",
            args: [
              {
                $schema: "deck-document/v1",
                revision: 0,
                slides: [
                  { id: "sld_menu", elements: [{ id: "el_map", kind: "text", x: 0, y: 0, w: 400, h: 100, goTo: "sld_map", paragraphs: [{ runs: [{ text: "Map" }] }] }] },
                  { id: "sld_map", hidden: true, words: "The way in" },
                  { id: "sld_end", words: "See you" },
                ],
              },
            ],
          },
          { name: "no slides", args: [{ $schema: "deck-document/v1", revision: 0, slides: [] }] },
        ],
      },
      deckSlideLines: {
        about: "A slide's words, line by line: its text boxes top to bottom (then left to right), each paragraph's runs joined and split at line breaks, then the words it holds as a picture; spaces evened out, empty lines dropped.",
        params: ["slide"],
        run: (slide: unknown) => deckSlideLines(readDeckDocument({ ...DECK, slides: [slide] }).slides[0]!),
        cases: [
          { name: "two boxes, the lower one written first", args: [DECK.slides[1]] },
          { name: "a PDF page's words", args: [{ id: "sld_pdf", words: "Christmas offering\n\n  Food   bank " }] },
        ],
      },
      deckSlideName: {
        about: "A slide's name in a list: its own, else its first line (80 characters at most), else the fallback.",
        params: ["slide", "fallback"],
        run: (slide: unknown, fallback: string) => deckSlideName(readDeckDocument({ ...DECK, slides: [slide] }).slides[0]!, fallback),
        cases: [
          { name: "its own name", args: [{ id: "sld_a", name: " Welcome ", words: "Hello" }, "Slide 1"] },
          { name: "its first words", args: [{ id: "sld_a", words: "Coffee after the service" }, "Slide 1"] },
          { name: "nothing to read", args: [{ id: "sld_a" }, "Slide 3"] },
        ],
      },
      deckListMarkers: {
        about: "What a list shows before each paragraph (issue #845): its bullet (• unless it has its own) or its number, null for none. Numbers run on through deeper and empty items (which show none), and start again after anything else or where the numbering or the number it starts at changes.",
        params: ["paragraphs"],
        run: (paragraphs: DeckParagraph[]) => deckListMarkers(paragraphs),
        cases: [
          {
            name: "numbers through deeper and empty items, then again after plain words",
            args: [
              [
                { runs: [{ text: "One" }], list: "number", start: 4 },
                { runs: [{ text: "Under it" }], list: "number", level: 1, numbering: "a)" },
                { runs: [{ text: "" }], list: "number", start: 4 },
                { runs: [{ text: "Two" }], list: "number", start: 4 },
                { runs: [{ text: "Words" }] },
                { runs: [{ text: "Three" }], list: "number", numbering: "(I)", start: 9 },
              ],
            ],
          },
          { name: "bullets, one of its own", args: [[{ runs: [{ text: "One" }], list: "bullet" }, { runs: [{ text: "Two" }], list: "bullet", marker: { char: "–", color: "#ff0000" } }]] },
        ],
      },
      deckColor: {
        about: "A colour as a screen draws it: as written, a brand's by its id, null for a brand colour the brand doesn't have or none.",
        params: ["color", "brandColors"],
        run: (color: string | null, brand: Record<string, string>) => deckColor(color ?? undefined, brand),
        cases: [
          { name: "as written", args: ["#13213c", {}] },
          { name: "the brand's", args: ["brand:accent", { accent: "#f2a541" }] },
          { name: "a brand colour it doesn't have", args: ["brand:accent", {}] },
          { name: "none", args: [null, {}] },
        ],
      },
      deckFileIds: {
        about: "The files a deck uses, each once, in order: backgrounds, pictures and videos.",
        params: ["deck"],
        run: (json: unknown) => deckFileIds(readDeckDocument(json)),
        cases: [{ name: "a background used twice and a picture", args: [DECK] }],
      },
      captionsAt: {
        about: "What a video file's subtitles say so many seconds into it (issue #996), from the file's own text, SubRip or WebVTT: two at once one above the other, none as an empty string.",
        params: ["file", "at"],
        run: (file: string, at: number) => captionsAt(readCaptions(file), at),
        cases: [
          { name: "before the first", args: ["WEBVTT\n\n00:01.000 --> 00:04.000\nOne\n", 0.5] },
          { name: "its marks left out", args: ["1\n00:00:01,000 --> 00:00:04,000\n<i>One</i>\ntwo &amp; three\n", 1] },
          { name: "two at once", args: ["WEBVTT\n\n00:01.000 --> 00:04.000\nOne\n\n00:03.000 --> 00:05.000\nTwo\n", 3.5] },
          { name: "gone at its end", args: ["WEBVTT\n\n00:01.000 --> 00:04.000\nOne\n", 4] },
        ],
      },
      playedAudio: {
        about: "The sound file a video is heard from (issue #996) as the operator picked it (a playback's `audio`): null for the video's own sound. Nothing picked, or one that's gone: the original.",
        params: ["tracks", "picked"],
        run: (tracks: VideoTracks, picked: string | null) => playedAudio(tracks, picked ?? undefined),
        cases: [
          { name: "nothing picked: its own sound", args: [{ audio: [{ file: "fr", language: "fr" }] }, null] },
          { name: "nothing picked, another is the original", args: [{ audio: [{ file: "fr", language: "fr" }, { file: "he", language: "he", original: true }] }, null] },
          { name: "its own sound picked over the original", args: [{ audio: [{ file: "he", language: "he", original: true }] }, "video"] },
          { name: "one that's gone", args: [{ audio: [{ file: "fr", language: "fr" }] }, "es"] },
        ],
      },
    },
  },
  {
    area: "requests",
    about:
      "What the API takes (issue #118), checked as it checks them (checkRequest): the body it goes on with (defaults filled in, text trimmed), or the messages it answers 400 with. A client can check a form the same way before sending it.",
    functions: {
      CreateSongVersionSchema: {
        about: "POST /song-versions",
        params: ["body"],
        run: checked(CreateSongVersionSchema),
        cases: [
          { name: "a title and language", args: [{ title: "  Amazing Grace ", language: "en", artists: ["John Newton"] }] },
          { name: "no title", args: [{ language: "en", artists: ["X"] }] },
          { name: "fields it doesn't know", args: [{ title: "X", language: "en", artists: ["X"], colour: "red", mood: "happy" }] },
          { name: "a year too early", args: [{ title: "X", language: "en", artists: ["X"], year: 999 }] },
          { name: "no known artist", args: [{ title: "X", language: "en" }] },
          { name: "no artist named", args: [{ title: "X", language: "en", artists: ["  "] }] },
        ],
      },
      UpdateSongVersionSchema: {
        about: "PATCH /song-versions/:id: null or \"\" clears a field.",
        params: ["body"],
        run: checked(UpdateSongVersionSchema),
        cases: [
          { name: "clearing the album", args: [{ album: "" }] },
          { name: "a capo out of range", args: [{ capo: 14 }] },
        ],
      },
      CreateTeamEventSchema: {
        about: "POST /teams/:teamId/events (issue #235)",
        params: ["body"],
        run: checked(CreateTeamEventSchema),
        cases: [
          { name: "every Sunday morning", args: [{ title: "Morning service", date: "2026-10-11", startTime: "10:00", timeZone: "Europe/Paris", repeat: { everyWeeks: 1 } }] },
          { name: "a time and a zone that aren't", args: [{ title: "Rehearsal", date: "2026-02-30", startTime: "25:00", timeZone: "Mars/Olympus" }] },
        ],
      },
      AnswerEventDateSchema: {
        about: "PUT /teams/:teamId/events/:eventId/dates/:date/answer (issue #235)",
        params: ["body"],
        run: checked(AnswerEventDateSchema),
        cases: [
          { name: "available, with a note", args: [{ answer: "AVAILABLE", note: "Keys only" }] },
          { name: "an answer that isn't one", args: [{ answer: "MAYBE" }] },
        ],
      },
      CreateAwaySchema: {
        about: "POST /users/me/away (issue #235)",
        params: ["body"],
        run: checked(CreateAwaySchema),
        cases: [
          { name: "two weeks in August", args: [{ from: "2026-08-01", to: "2026-08-15", note: "Holidays" }] },
          { name: "ending before it starts", args: [{ from: "2026-08-15", to: "2026-08-01" }] },
        ],
      },
      CreateSetlistSchema: {
        about: "POST /setlists",
        params: ["body"],
        run: checked(CreateSetlistSchema),
        cases: [
          { name: "a name", args: [{ name: "Sunday" }] },
          { name: "no name: shown by its date", args: [{ eventDate: "2026-10-04" }] },
          { name: "a date that isn't one", args: [{ name: "Sunday", eventDate: "4/10/2026" }] },
        ],
      },
      AddSetlistItemSchema: {
        about: "POST /setlists/:id/items",
        params: ["body"],
        run: checked(AddSetlistItemSchema),
        cases: [
          { name: "a song", args: [{ songVersionId: "song_1" }] },
          { name: "a text (issue #305)", args: [{ text: { title: " Welcome ", body: "Coffee after the service" } }] },
          { name: "a song and a text", args: [{ songVersionId: "song_1", text: { title: "", body: "x" } }] },
          { name: "a passage (issue #301)", args: [{ passage: { bibleId: "bible_1", reference: " John 3:16-18 " } }] },
          { name: "a passage and a text", args: [{ passage: { bibleId: "bible_1", reference: "John 3:16" }, text: { title: "", body: "x" } }] },
          { name: "a passage without a reference", args: [{ passage: { bibleId: "bible_1", reference: "  " } }] },
          { name: "nothing", args: [{}] },
        ],
      },
      CreateNoteSchema: {
        about: "POST /notes (issue #256): where it's saved needs its team, songbook or set, and nothing else",
        params: ["body"],
        run: checked(CreateNoteSchema),
        cases: [
          { name: "just me, on the whole song", args: [{ songVersionId: "song_1", content: " Capo 2 ", place: "ME" }] },
          { name: "just me, only in a set, on a chord", args: [{ songVersionId: "song_1", content: "Let ring", place: "ME", setlistId: "set_1", anchor: { kind: "chord", sectionId: "sec_verse", lineId: "line_v1", chordId: "chd_v2" } }] },
          { name: "in a team, without the team", args: [{ songVersionId: "song_1", content: "Softer", place: "TEAM" }] },
          { name: "in a set, with a team too", args: [{ songVersionId: "song_1", content: "Softer", place: "SET", setlistId: "set_1", teamId: "team_1" }] },
          { name: "empty", args: [{ songVersionId: "song_1", content: "  ", place: "SONG" }] },
          { name: "an anchor that isn't one", args: [{ songVersionId: "song_1", content: "x", place: "ME", anchor: { kind: "bar", bar: 3 } }] },
        ],
      },
      UpdateNoteSchema: {
        about: "PATCH /notes/:id (issue #262): moved somewhere else with its team, songbook or set; those only with a place",
        params: ["body"],
        run: checked(UpdateNoteSchema),
        cases: [
          { name: "new words", args: [{ content: "Softer here" }] },
          { name: "moved to a team", args: [{ place: "TEAM", teamId: "team_1" }] },
          { name: "moved to just me, only in a set", args: [{ place: "ME", setlistId: "set_1" }] },
          { name: "moved to a songbook, without it", args: [{ place: "SONGBOOK" }] },
          { name: "a team without a place", args: [{ teamId: "team_1" }] },
          { name: "moved into the song, with a set", args: [{ place: "SONG", setlistId: "set_1" }] },
        ],
      },
      UpdateUserSchema: {
        about: "PATCH /users/me",
        params: ["body"],
        run: checked(UpdateUserSchema),
        cases: [
          { name: "a language and instruments", args: [{ locale: "fr", instruments: ["DRUMS", "HARP"] }] },
          { name: "a language that isn't offered", args: [{ locale: "de" }] },
        ],
      },
    },
  },
  {
    area: "sheet-music",
    about: "MusicXML scores (issue #1042): the voices and bars in one, the order its bars are played in, and the score written again for what someone chose to read.",
    functions: {
      readSheetMusic: {
        about: "What a file holds: its voices with their range as it sounds (MIDI), its bars in quarter notes, and the order played. null when it isn't a score.",
        params: ["text"],
        run: (text: string) => readSheetMusic(text)?.score ?? null,
        cases: [
          { name: "a hymn: once per verse, the pickup too", args: [HYMN] },
          { name: "two voices on a staff", args: [TWO_VOICES] },
          { name: "a page of the web", args: ["<html><body><p>Hello</p></body></html>"] },
          { name: "cut short", args: [HYMN.slice(0, 900)] },
          { name: "its own entities, never expanded", args: ['<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><score-partwise><part-list><score-part id="P1"><part-name>&b;</part-name></score-part></part-list><part id="P1"><measure number="1"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>'] },
        ],
      },
      playedOrder: {
        about: "The bars played, by place from 1, for scores whose bars hold only their signs.",
        params: ["text"],
        run: (text: string) => readSheetMusic(text)?.score.order.map(({ bar }) => bar + 1).join(" "),
        cases: [
          { name: "straight through", args: [signs("", "", "")] },
          { name: "a repeat with no number of times", args: [signs("", "|:", "", ":|", "")] },
          { name: "a repeat from the start, then another", args: [signs("", ":|", "", ":|")] },
          { name: "two endings", args: [signs("|:", "", "1.", "2.", "")] },
          { name: "three times, the first two alike", args: [signs("|:", "", "1-2.", "3.", "")] },
          { name: "D.C. al Fine", args: [signs("", "fine", "", "D.C.")] },
          { name: "D.S. al Coda", args: [signs("", "segno", "to coda", "", "D.S.", "coda", "")] },
          { name: "D.C. without the repeat again, its last ending", args: [signs("|:", "1.", "2.", "", "D.C.")] },
          { name: "D.S. from the second ending, on to the third", args: [signs("|:", "segno", "1.", "2. + D.S.", "3.", "")] },
          { name: "a coda with a repeat of its own", args: [signs("segno", "to coda", "D.S.", "coda + |:", ":|")] },
          { name: "D.S. without a segno goes on", args: [signs("", "D.S.", "")] },
          { name: "endings 1, 3 and 2, 4: twice more after a D.S.", args: [signs("|: + segno", "", "1, 3.", "2, 4.", "", "D.S. + fine")] },
          { name: "D.S. from the 2nd and 3rd ending, on to a 4th further on", args: [signs("|: + segno", "", "1.", "2, 3.", "D.S.", "4.", "")] },
          { name: "a 2nd ending after a D.C., further on", args: [signs("", "1.", "", "D.C.", "2.", "")].map((text) => text.replace('<repeat direction="backward"/>', "")) },
          { name: "two codas and no to coda: the first is where it's left", args: [signs("segno", "coda", "", "D.S.", "coda", "")] },
        ],
      },
      sheetNotes: {
        about: "The notes as they sound (MIDI), in quarter notes from the start, in the order played: repeats written out, ties joined, a unison one note of both voices.",
        params: ["text"],
        run: (text: string) => sheetNotes(readSheetMusic(text)!).map(({ voices, midi, start, length }) => `${start}+${length} ${midi} ${voices.join("&")}`),
        cases: [
          { name: "a hymn's three verses", args: [HYMN] },
          { name: "a tie over the bar line, a grace note left out, two voices on a note", args: [TIED] },
          { name: "a second voice sings with the first where it has nothing", args: [TWO_VOICES] },
        ],
      },
      sheetRows: {
        about: "The sheet's lines of music as drawn: from the chords over each to the words under it, in pixels from its top, and the line each bar is on. A bar that isn't drawn is where the one before is.",
        params: ["bars", "height"],
        run: sheetRows,
        cases: [{ name: "two bars, then one, then one not drawn", args: [[{ top: 60, height: 100 }, { top: 60, height: 100 }, { top: 260, height: 100 }, { top: 0, height: 0 }], 420] }],
      },
      rowAhead: {
        about: "The line of music to put at the top of the screen as the music is about to go to another: null while that one is seen, and the one after it. The line still played stays when both fit.",
        params: ["rows", "view", "now", "coming"],
        run: rowAhead,
        cases: [
          { name: "the next one and the one after are seen", args: [LINES, { top: 0, bottom: 300 }, 0, 1] },
          { name: "the one after isn't: the line played goes to the top", args: [LINES, { top: 0, bottom: 250 }, 0, 1] },
          { name: "one line at a time", args: [LINES, { top: 0, bottom: 150 }, 0, 1] },
          { name: "back to the top for a repeat", args: [LINES, { top: 200, bottom: 450 }, 3, 0] },
          { name: "the last line, seen", args: [LINES, { top: 200, bottom: 400 }, 2, 3] },
        ],
      },
      rowTurned: {
        about: "The line at the top of the next page (1) or the one before (-1): pages of whole lines. null at the sheet's ends, and where a line is taller than the screen, which scrolls instead.",
        params: ["rows", "view", "by"],
        run: rowTurned,
        cases: [
          { name: "on, from the line cut in half", args: [LINES, { top: 0, bottom: 250 }, 1] },
          { name: "on, at the end", args: [LINES, { top: 200, bottom: 450 }, 1] },
          { name: "back a whole page", args: [LINES, { top: 300, bottom: 550 }, -1] },
          { name: "back, at the top", args: [LINES, { top: 0, bottom: 250 }, -1] },
          { name: "a line taller than the screen", args: [LINES, { top: 0, bottom: 80 }, 1] },
        ],
      },
      lineAfter: {
        about: "The next line of music played after a bar (its place in the order played), and when it comes, in quarter notes from the start: repeats written out, a loop's bars going round. null when nothing comes on another line.",
        params: ["text", "rowOf", "index", "loop"],
        run: (text: string, rowOf: number[], index: number, loop: { first: number; last: number } | null) => lineAfter(readSheetMusic(text)!.score, rowOf, index, loop),
        cases: [
          { name: "on to the next line", args: [HYMN, [0, 0, 1], 0, null] },
          { name: "back for the second verse", args: [HYMN, [0, 0, 1], 2, null] },
          { name: "round a loop", args: [HYMN, [0, 0, 1], 2, { first: 1, last: 2 }] },
          { name: "a loop on one line", args: [HYMN, [0, 0, 1], 0, { first: 0, last: 1 }] },
          { name: "the last line", args: [HYMN, [0, 0, 1], 8, null] },
        ],
      },
      sheetMusicChart: {
        about: "A song's chart from its sheet music, as text a song is made from: whole words with the chords on their syllables, a verse for each time through, the words that come back as the chorus (its name alone when it comes back the same), \"[|]\" at the bar lines. In the song's key when it's given, else the sheet's. Empty without words or chords; what the sheet says of the song comes with it.",
        params: ["text", "songKey"],
        run: (text: string, songKey: string | null) => sheetMusicChart(readSheetMusic(text)!, songKey),
        cases: [
          { name: "two verses and a chorus", args: [VERSES_AND_CHORUS, null] },
          { name: "a chorus repeated, and a second verse no sign sings", args: [CHORUS_REPEATED, null] },
          { name: "in the song's key, with its flats", args: [VERSES_AND_CHORUS, "Bb"] },
          { name: "a word sung just before the bar line has the bar's chord; a second chord over a word comes after it", args: [HELD_OVER, null] },
          { name: "a French word's hyphen, which the syllables don't say", args: [VERSES_AND_CHORUS.replace(">Morn<", ">Saint<").replace(">ing<", ">Esprit<").replace(">a<", ">rends<").replace(">gain,<", ">nous,<"), null] },
          { name: "neither words nor chords", args: [TIED, null] },
        ],
      },
      chartWithLyrics: {
        about: "A chart made from sheet music (sheetMusicChart's text) with the song's own lyrics: their lines, spelling and order as they are, each chord and bar line on the letter it's on in the sheet. Lines are matched by their letters, a few of which may differ. Lyrics without any section name take the sheet's, and its chorus again where it's sung again. Then what the two don't share.",
        params: ["chart", "lyrics"],
        run: chartWithLyrics,
        cases: [
          { name: "the song's own sections, spelling and lines", args: [SHEET_CHART, "{start_of_verse: Strophe 1}\nÔ nuit, au-delà des jours,\nl'étoile veille,\n{end_of_verse}\n\n{start_of_chorus}\n« Chantez, chantez encore ! »\n{end_of_chorus}"] },
          { name: "pasted, without section names: the sheet's, its chorus again", args: [SHEET_CHART, "Ô nuit, au-delà des jours, l'étoile veille,\n\nChantez, chantez encore !\n\nÔ jour, tu reviens sur nous,\nle cœur s'éveille."] },
          { name: "a line not on the sheet, and the sheet's left out", args: [SHEET_CHART, "Verse 1\nÔ nuit, au-delà des jours,\nUne ligne de plus\nl'étoile veille,"] },
          { name: "chords of its own go, a line sung twice says so", args: [SHEET_CHART, "Refrain\n[D]Chantez, [A]chantez encore ! (bis)"] },
          { name: "bars without words, and a rest, inside a line", args: ["Verse 1\n[|][G]Come along, [|] [|]\n[|][C] [|][Am]\n[|][D]all day long.", "Come along, all day long."] },
          { name: "the same word over and over, in two lines", args: ["Chorus\n[|][C]Oh oh [|][D]oh oh [|][Em]oh oh [|][G]oh oh [|][Am]oh oh [|][D]oh oh", "Oh oh oh oh oh oh\nOh oh oh oh oh oh"] },
          { name: "a word written as a sign", args: ["Chorus\n[|][C]Ring them loud [|][D]and [G]long!", "Ring them loud & long!"] },
          { name: "no words, and no chart", args: [SHEET_CHART, ""] },
          { name: "nothing on the sheet", args: ["", "Ô nuit"] },
        ],
      },
      songWithSheetBars: {
        about: "A song's own chart with the bars of its sheet music: its words, chords and IDs as they are, and the rhythm of each section whose words are on the sheet, most of them. A bar line goes to the chord it starts with when that's written a syllable away. How many of its sung lines there are, and how many are on the sheet.",
        params: ["song", "text"],
        run: (song: Parameters<typeof songWithSheetBars>[0], text: string) => songWithSheetBars(song, readSheetMusic(text)!),
        cases: [
          { name: "its own verses, a chord a syllable away, and a section that isn't on the sheet", args: [OWN_CHART, VERSES_AND_CHORUS] },
          { name: "a section that has its bars keeps them", args: [{ ...OWN_CHART, sections: [{ ...OWN_CHART.sections[0]!, rhythm: { beatsPerBar: null, bars: [{ chords: [], lyricAnchor: { lineId: "l1", at: 0 } }] } }] }, VERSES_AND_CHORUS] },
        ],
      },
      sheetSections: {
        about: "Where a chart's sections start on the sheet, by their first words, for each time it comes: places in the order played, from 0. A few letters may differ; a section without words, or not on the sheet, is left out.",
        params: ["text", "passes"],
        run: (text: string, passes: Parameters<typeof sheetSections>[1]) => sheetSections(readSheetMusic(text)!, passes),
        cases: [
          { name: "a hymn's verses, from their first full bar", args: [HYMN, HYMN_PASSES] },
          { name: "misspelt, with accents and a number", args: [HYMN, [pass("a", "1. Oné, hapy day, sung!")]] },
          { name: "other words, none, or too few", args: [HYMN, [pass("a", "Something else entirely"), pass("b", ""), pass("c", "Oh")]] },
        ],
      },
      sheetFollower: {
        about: "Where a recording is on the sheet, in quarter notes from the start of what's played, at some seconds in it: from its cue points, by its own beats or its tempo. null where the sheet hasn't got what plays. Then where each bar played is first heard, in seconds, and from there to the end of the next bar.",
        params: ["text", "passes", "cues", "beat", "seconds"],
        run: (text: string, passes: Parameters<typeof sheetSections>[1], cues: Parameters<typeof sheetStretches>[2], beat: RecordingBeat, seconds: number[]) => {
          const music = readSheetMusic(text)!;
          const follower = sheetFollower(music.score, sheetStretches(music.score, sheetSections(music, passes), cues), beat);
          const rounded = (value: number | null) => (value === null ? null : Math.round(value * 1000) / 1000);
          return { positions: seconds.map((at) => rounded(follower.positionAt(at))), bars: music.score.order.map((_, place) => rounded(follower.secondsAt(place))), spans: music.score.order.slice(1).map((_, place) => { const span = follower.spanOf(place, place + 1); return span && [rounded(span.start), rounded(span.end)]; }) };
        },
        cases: [
          { name: "an intro, verse 2 before verse 1, by its tempo", args: [HYMN, HYMN_PASSES, [{ at: 4, sectionId: "v2" }, { at: 10, sectionId: "v1" }], { tempo: 120, timeSignature: { denominator: 4 }, map: null }, [2, 4, 5.5, 7.4, 8, 10, 11.5, 14]] },
          { name: "its own beats, slowing down: a cue a little early starts on its downbeat", args: [HYMN, HYMN_PASSES, [{ at: 0.9, sectionId: "v1" }], { tempo: 60, timeSignature: { denominator: 4 }, map: { beats: [1, 2, 3, 4, 5.5, 7, 8.5], downbeats: [1, 4, 8.5] } }, [0.95, 1, 3.5, 4.75, 7]] },
          { name: "beats counted in dotted notes: two a bar", args: [HYMN, HYMN_PASSES, [{ at: 0, sectionId: "v1" }], { tempo: 60, timeSignature: { denominator: 8 }, map: { beats: [0, 1, 2, 3, 4, 5], downbeats: [0, 2, 4] } }, [0, 1, 2, 3]] },
          { name: "a section the sheet hasn't got between two it has", args: [HYMN, HYMN_PASSES, [{ at: 0, sectionId: "v1" }, { at: 2, sectionId: "bridge" }, { at: 6, sectionId: "v3" }], { tempo: 60, timeSignature: { denominator: 4 }, map: null }, [1, 2, 5, 6]] },
        ],
      },
      sheetClock: {
        about: "The quarter note a metronome's first beat falls on, and the bars it counts from there, in its beats: a pickup before the first bar, or in a bar of its own; a bar split by a repeat is one.",
        params: ["text", "options"],
        run: (text: string, options: Parameters<typeof sheetClock>[1]) => sheetClock(readSheetMusic(text)!.score, options),
        cases: [
          { name: "a pickup, in the count-in", args: [HYMN, { denominator: 4 }] },
          { name: "a pickup, without a count-in", args: [HYMN, { denominator: 4, withPickup: true }] },
          { name: "in eighths", args: [TWO_VOICES, { denominator: 8 }] },
          { name: "a last bar and the pickup of the next verse are one", args: [HYMN.replaceAll("<duration>6</duration>", "<duration>4</duration>"), { denominator: 4 }] },
        ],
      },
      sheetLoop: {
        about: "Bars played again and again, by their first and last places in the order played: whole bars of the click, in its beats.",
        params: ["text", "options", "first", "last"],
        run: (text: string, options: Parameters<typeof sheetClock>[1], first: number, last: number) => {
          const { score } = readSheetMusic(text)!;
          return sheetLoop(score, sheetClock(score, options), first, last);
        },
        cases: [
          { name: "one bar", args: [HYMN, { denominator: 4 }, 1, 1] },
          { name: "two bars, in the second verse", args: [HYMN, { denominator: 4 }, 3, 4] },
          { name: "from the notes before the first bar, which are in the count-in", args: [HYMN, { denominator: 4 }, 0, 1] },
        ],
      },
      loopStretches: {
        about: "What a loop plays from one beat to another: the sheet's beats each time round, how much later they're heard, and where the loop cuts a note held over its end (null: nowhere).",
        params: ["loop", "from", "to"],
        run: (loop: SheetLoop | null, from: number, to: number) => loopStretches(loop, from, to).map((stretch) => ({ ...stretch, cut: Number.isFinite(stretch.cut) ? stretch.cut : null })),
        cases: [
          { name: "no loop", args: [null, 0, 8] },
          { name: "from before it, twice round", args: [{ start: 3, end: 6 }, 1, 10] },
          { name: "on past it after the second time", args: [{ start: 3, end: 6, times: 2 }, 5, 14] },
        ],
      },
      writeSheetMusic: {
        about: "The score as MusicXML for the voices, staves, key, instrument and verse chosen.",
        params: ["text", "choice"],
        run: (text: string, choice: SheetChoice) => writeSheetMusic(readSheetMusic(text)!, choice),
        cases: [
          { name: "a hymn on two staves", args: [HYMN, {}] },
          { name: "a staff each, up two semitones", args: [HYMN, { staves: "apart", steps: 2 }] },
          { name: "the tenor for a clarinet: it takes the words", args: [HYMN, { voices: ["3"], instrument: "CLARINET" }] },
          { name: "the bass alone, second verse", args: [HYMN, { voices: ["4"], verse: "2" }] },
          { name: "the second voice alone sings with the first where it has nothing", args: [TWO_VOICES, { voices: ["1.2"] }] },
          { name: "down a semitone: chords spelled in the new key", args: [TWO_VOICES, { steps: -1 }] },
          { name: "each voice its staff", args: [TWO_VOICES, { staves: "apart" }] },
        ],
      },
      fitVoices: {
        about: "The octaves each voice moves by to fit an instrument; null when none fits.",
        params: ["voices", "choice"],
        run: fitVoices,
        cases: [
          { name: "a tenor and a bass for a flute", args: [[{ id: "3", name: "Ténor", part: 2, voice: null, low: 50, high: 63 }, { id: "4", name: "Basse", part: 3, voice: null, low: 41, high: 60 }], { instrument: "FLUTE" }] },
          { name: "too wide for a horn in any octave", args: [[{ id: "1", name: "Piano", part: 0, voice: null, low: 36, high: 84 }], { instrument: "FRENCH_HORN" }] },
          { name: "no instrument", args: [[{ id: "1", name: null, part: 0, voice: null, low: 36, high: 84 }], { steps: 3 }] },
        ],
      },
      sheetInstrumentOf: {
        about: "The instrument someone's sheet is written for until they choose: from their places on the set's date, else what they play; null is as written.",
        params: ["player"],
        run: sheetInstrumentOf,
        cases: [
          { name: "what they play", args: [{ instruments: ["CLARINET"] }] },
          { name: "their place on the date comes first", args: [{ places: ["TRUMPET"], instruments: ["PIANO", "TRUMPET"] }] },
          { name: "at the piano that day", args: [{ places: ["PIANO"], instruments: ["FLUTE"] }] },
          { name: "a place that isn't an instrument says nothing", args: [{ places: ["position:abc", "name:welcome"], instruments: ["VIOLA"] }] },
          { name: "a pianist who also plays the flute", args: [{ instruments: ["FLUTE", "PIANO"] }] },
          { name: "a saxophone that doesn't say which", args: [{ instruments: ["SAXOPHONE"] }] },
          { name: "nothing known", args: [{}] },
        ],
      },
    },
  },
];
