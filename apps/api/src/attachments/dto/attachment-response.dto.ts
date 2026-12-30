import { ApiProperty } from "@nestjs/swagger";
import { STEM_PARTS, type StemPart } from "@oneverse/core";

const ATTACHMENT_TYPES = ["PDF", "CHORDPRO", "MUSICXML", "ABC_NOTATION", "TEXT", "IMAGE", "AUDIO", "OTHER"] as const;

export class AttachmentResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() songVersionId!: string;
  @ApiProperty({ enum: ATTACHMENT_TYPES }) type!: (typeof ATTACHMENT_TYPES)[number];
  @ApiProperty() filename!: string;
  @ApiProperty() mimeType!: string;
  @ApiProperty({ required: false, nullable: true }) sizeBytes!: number | null;
  @ApiProperty({ enum: STEM_PARTS, nullable: true }) stemPart!: StemPart | null;
  @ApiProperty({ nullable: true, description: "Its own name for the part, shown instead of the part's." }) partName!: string | null;
  @ApiProperty({ description: "The viewer uploaded it." }) mine!: boolean;
  @ApiProperty({ nullable: true, description: "Sheet music and other printed files (issue #34): the instrument it's written for. Null: for anyone." }) instrument!: string | null;
  @ApiProperty({ nullable: true, description: "The key a printed file is written in. Null: the song's." }) writtenKey!: string | null;
  @ApiProperty({ nullable: true }) recordingKey!: string | null;
  @ApiProperty({ nullable: true }) recordingTempo!: number | null;
  @ApiProperty({ nullable: true }) recordingFirstBeat!: number | null;
  @ApiProperty({ nullable: true, description: "A lossless upload's original, kept as FLAC beside this Opus copy: GET …/original." }) original!: { mimeType: string; sizeBytes: number | null } | null;
  @ApiProperty({ type: [Number], description: "The recording's beats, in seconds (issue #299), as the stem separation's analysis found them; empty for none." }) recordingBeats!: number[];
  @ApiProperty({ type: [Number], description: "The first beat of each of its bars, in seconds: a subset of recordingBeats." }) recordingDownbeats!: number[];
  @ApiProperty({ nullable: true, description: "Its chords (issue #393), as the stem separation's analysis found them: [{ start, end, root, quality, bass? }], seconds and pitch classes (0 = C); suggestions. Null: none." }) recordingChords!: { start: number; end: number; root: number; quality: string; bass?: number }[] | null;
  @ApiProperty({
    nullable: true,
    description:
      "How sure a stem separation's analysis was of what it found, and what else it might be (issue #452): { confidence: { key, tempo, timeSignature, beats } from 0 to 1, alternatives: { key, tempo, timeSignature, firstBeat }: [{ value, score }] the likeliest first, hints: what someone told it when it was asked again }. Null: nothing said.",
  })
  recordingAnalysis!: Record<string, unknown> | null;
  @ApiProperty({ description: "Played freely before its first beat: the click waits for it, with a count-in, rather than clicking from 0:00." }) recordingFreeIntro!: boolean;
  @ApiProperty({ nullable: true, description: "Recorded this many semitones above its multitrack, while the player was transposed." }) pitchOffset!: number | null;
  @ApiProperty({ nullable: true, description: '"4/4", "6/8"…' }) recordingTimeSignature!: string | null;
  @ApiProperty({ nullable: true, description: "The multitrack it's part of (files recorded together); null for the song's original stems." }) multitrackId!: string | null;
  @ApiProperty({ nullable: true }) multitrackName!: string | null;
  @ApiProperty({ nullable: true, description: "The set its multitrack was recorded for." }) multitrackSetlistId!: string | null;
  @ApiProperty({ nullable: true, description: "That set: its id, name and date (YYYY-MM-DD)." }) multitrackSetlist!: { id: string; name: string | null; eventDate: string | null } | null;
  @ApiProperty({ description: "Another take of its part, kept but not played." }) otherTake!: boolean;
  @ApiProperty({ enum: ["PENDING", "FAILED"], nullable: true, description: "A recorded take being turned into Opus, or that couldn't be; null once done." }) processing!: "PENDING" | "FAILED" | null;
  @ApiProperty({ nullable: true, description: "For a sheet a converter made (issue #1057): how many places it has to check, and what made it; the whole report at …/sheet-report. Null: none." })
  sheetReport!: { toCheck: number; source: string | null; converter: string | null; converterVersion: string | null; corrected: boolean; checked: boolean } | null;
  @ApiProperty({ enum: ["PRIVATE", "TEAM", "SONG", "SHARED", "SET"], description: "Who sees it besides its uploader: SET is the people of its multitrack's set (issue #728)." })
  visibility!: "PRIVATE" | "TEAM" | "SONG" | "SHARED" | "SET";
  @ApiProperty({ nullable: true }) visibleToTeamId!: string | null;
  @ApiProperty({ nullable: true, description: "A team its uploader asked to give it to (issue #728), until one of the team's admins answers." }) askedTeamId!: string | null;
  @ApiProperty({ nullable: true, description: "That team: its id and name." }) askedTeam!: { id: string; name: string } | null;
  @ApiProperty({ description: "The viewer runs the team it was asked for: may accept or decline (issue #728)." }) canAnswerAsk!: boolean;
  @ApiProperty({ nullable: true, description: "For a set's file (SET): the day it's deleted, a while after the set's last date (YYYY-MM-DD, issue #728)." }) deletedOn!: string | null;
  @ApiProperty({ nullable: true }) uploadedByUserId!: string | null;
  @ApiProperty({ description: "May change its part, key and tempo, or remove it." }) canChange!: boolean;
  @ApiProperty({ description: "May change who sees it." }) canChangeVisibility!: boolean;
  @ApiProperty() createdAt!: Date;
}

/** An audio file's waveform (issue #388): a level every 1/rate s. */
export class WaveformResponseDto {
  @ApiProperty() attachmentId!: string;
  @ApiProperty({ description: "Levels a second (100: one every 10 ms)." }) rate!: number;
  @ApiProperty({ description: "How long the file lasts (s)." }) seconds!: number;
  @ApiProperty({ description: "The loudest sample in the file, 0-1 (linear): what a level of 255 stands for." }) loudest!: number;
  @ApiProperty({ description: "The levels, one byte each (0-255, the loudest moment of each slice across the channels, against `loudest`), in base64." }) peaks!: string;
}
