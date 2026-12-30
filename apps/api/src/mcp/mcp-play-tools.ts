import { Injectable } from "@nestjs/common";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import { PLAYS_PER_IMPORT, PlaysService } from "../plays/plays.service.js";
import type { AgentCaller } from "./mcp-tools.js";
import { REMOVES, WRITES, dateText, id, toolMaker } from "./tool-kit.js";

const playRow = z.strictObject({
  date: dateText("date").describe("The day it was sung, YYYY-MM-DD (before today)"),
  songId: id("The song, from search_songs: the surest way").optional(),
  songbook: z.string().trim().max(40).optional().describe("Or its number in a songbook, as written: JEM0850, JEM 850, JEMK135 (a songbook's abbreviation and the song's number in it)"),
  ccli: z.string().trim().max(20).optional().describe("Or its CCLI number"),
  title: z.string().trim().max(300).optional().describe("Or its title, as the person's songs have it (matched exactly, ignoring accents, case and punctuation)"),
  artist: z.string().trim().max(200).optional().describe("Its artist, to tell songs of the same title apart"),
  eventType: z.string().trim().max(100).optional().describe("The kind of event (Sunday service, Youth night): one of the team's event types by name, or kept as written"),
  key: z.string().trim().max(10).optional().describe("The key it was played in"),
  position: z.number().int().min(1).max(100).optional().describe("Its place in that day's set, from 1"),
});

/**
 * The play record's tools (issue #1028, part of #464): past plays imported
 * from a spreadsheet the person gives the agent, listed and taken back - for
 * whoever runs the team (its admins, its organisation's, the server's), as the
 * service checks. Counts of how often a song was sung come with get_song and
 * search_songs.
 */
@Injectable()
export class McpPlayTools {
  constructor(private readonly plays: PlaysService) {}

  register(server: McpServer, { user, scopes }: AgentCaller): void {
    const tool = toolMaker(server);

    tool(
      "list_play_imports",
      "List a team's imported plays",
      "The batches of past plays imported for a team (newest first): when, by whom, through which app, how many plays and the days they cover. Their ids are for undo_play_import. For the people who run the team.",
      z.strictObject({ teamId: id("The team, from whoami") }),
      async ({ teamId }) => this.plays.imports(user, teamId),
    );

    if (!scopes.includes(AGENT_WRITE_SCOPE)) return;

    tool(
      "record_plays",
      "Record past plays",
      `Imports songs a team sang in the past (from a spreadsheet the person gives you, a former planning tool's export…), so how often each song was sung counts them: up to ${PLAYS_PER_IMPORT} rows per call, one team per call (an organisation: one call per group). Plays from the team's own event dates with a set are recorded on their own: import only what isn't in Oneverse. Each row names a song by songId (surest: find it with search_songs), else by songbook number (a number no one has started yet in a songbook made from a catalogue is started, as a blank song, unless startFromCatalog: false; show the person which), else by ccli, else by title (and artist); give every one the file has, the title always. First call with dryRun: true and show the person what matched, what didn't (with candidates to choose from) and what's already recorded; then call again without dryRun, unmatched rows given a songId where the person chose one. Unmatched rows are kept by their title unless skipUnmatched; with requestMissing, each song not found is also asked for in Library > Requests (once, with how often it was sung), and its plays become the song's once someone adds it. A play already recorded (the same song on the same day) is left out, so sending a row again is safe. With asSets, each date also becomes a past set (its songs in position order): the team's, or its organisation's with organizationSets. One call is one batch, marked with your app's name, that undo_play_import takes back, its sets too. For the people who run the team.`,
      z.strictObject({
        teamId: id("The team that sang them, from whoami"),
        plays: z.array(playRow).min(1).max(PLAYS_PER_IMPORT),
        dryRun: z.boolean().optional().describe("Only say what each row matches; nothing is written"),
        skipUnmatched: z.boolean().optional().describe("Leave out rows that match no song, rather than keeping them by title"),
        startFromCatalog: z.boolean().optional().describe("Start a songbook number no one has started yet (a blank song in that songbook, as its Start does) rather than leaving the row unmatched. Default true; the dry run lists them as fromCatalog"),
        asSets: z.boolean().optional().describe("Also make one past set per date, the team's, with its songs in the order of position (songs asked for as request items): for opening a past service. Archived like any old set; a date the team already has a set on gets none"),
        organizationSets: z
          .boolean()
          .optional()
          .describe("With asSets: the sets are the team's organisation's (a church's services everyone in it reads), the team changing them, rather than the team's. For its admins and who has a role that manages its sets; a date the organisation already has a set on gets none"),
        requestMissing: z.boolean().optional().describe("Ask for each song not found in Library > Requests (the team's, or its organisation's, always the organisation's with organizationSets): ask the person first"),
        note: z.string().trim().max(200).optional().describe("Where these plays came from (the file's name), shown with the batch"),
      }),
      async ({ teamId, plays, dryRun, skipUnmatched, requestMissing, startFromCatalog, asSets, organizationSets, note }) =>
        this.plays.importPlays(user, teamId, plays, { dryRun, skipUnmatched, requestMissing, startFromCatalog, asSets, organizationSets, note }),
      WRITES,
    );

    tool(
      "undo_play_import",
      "Take back imported plays",
      "Removes one batch of imported plays (from record_plays or list_play_imports) from the team's record: every play it brought. Plays recorded from the team's own sets aren't touched. Ask the person first.",
      z.strictObject({ importId: id("The batch, from record_plays or list_play_imports") }),
      async ({ importId }) => this.plays.undoImport(user, importId),
      REMOVES,
    );
  }
}
