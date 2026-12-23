import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import type { AgentCaller } from "./mcp-tools.js";

/** Words a prompt's argument may hold; prompts' arguments are always text. */
const words = (what: string) => z.string().max(5000).optional().describe(what);
/** An argument the person may leave blank: said only when given. */
const given = (label: string, value: string | undefined) => (value?.trim() ? `\n${label}: ${value.trim()}` : "");

/**
 * Ready-made prompts (issue #751, step 6): what people most often ask of
 * Oneverse, written out for the agent - which tools to use, in what order,
 * and where to stop and ask. An app shows them as commands ("/plan_set" in
 * Claude). Those that change things come only with `oneverse:write`, the
 * deck's only with Slides, as their tools do.
 */
export function registerPrompts(server: McpServer, { scopes, features }: AgentCaller): void {
  const writes = scopes.includes(AGENT_WRITE_SCOPE);
  const prompt = <Args extends z.ZodObject>(name: string, title: string, description: string, args: Args, text: (values: z.output<Args>) => string) =>
    server.registerPrompt(name, { title, description, argsSchema: args }, ((values: z.output<Args>) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: text(values) } }] })) as never);

  prompt(
    "my_week",
    "What's coming up for me",
    "The person's coming dates: where they play, what still needs their answer, and the sets to get ready.",
    z.object({ days: words("How many days ahead; 14 when left blank") }),
    ({ days }) =>
      `Look at my Oneverse calendar for the next ${days?.trim() || "14"} days (get_calendar). For each date, tell me the event, the time, my answer and my part. ` +
      `Point out the dates I haven't answered and any place I was given but haven't accepted. For a date with a set, list its songs with their keys (get_set). ` +
      (writes ? "Don't answer or accept anything for me unless I tell you to." : "Keep it short."),
  );

  prompt(
    "find_song",
    "Find a song",
    "Finds a song by its title, its words or what it's about, and shows its chart.",
    z.object({ about: words("A title, a line of the words, or what it's about") }),
    ({ about }) =>
      `Find this song in my Oneverse: ${about?.trim() || "(ask me which song)"}. Search titles first, then the words (search_songs with inLyrics), trying a shorter or differently spelt query before giving up. ` +
      "If several match, list them with their artists and keys and let me pick. Then show the chart (get_song) with its key, tempo and the link to open it.",
  );

  if (!writes) return;

  prompt(
    "plan_set",
    "Plan a set",
    "Builds the set for a coming date: songs that fit, in keys that suit, without repeating what was played lately.",
    z.object({
      date: words("The date or event, like next Sunday; the next date with a set when left blank"),
      theme: words("A theme, a Bible passage or a sermon title the songs should fit"),
      songs: words("How many songs, or songs that must be in it"),
    }),
    ({ date, theme, songs }) =>
      "Help me plan a set in Oneverse." +
      given("Date or event", date) +
      given("Theme", theme) +
      given("Songs", songs) +
      "\n\nFirst find the date and its set (get_calendar, then get_event_date or list_sets); if it has no set yet, say so. Look at the sets of the last weeks (list_sets, get_set) so you don't suggest songs played very recently. " +
      "Search my songs and my teams' (search_songs) for ones that fit, and propose an order - something to open with, the heart of it, a close - with each song's key and why it fits. " +
      "Wait for my yes, then add them to the set (add_to_set) in those keys. Never create a song that's already there, and ask before taking anything out of the set.",
  );

  prompt(
    "add_song",
    "Add a song from its words and chords",
    "Turns lyrics and chords pasted from anywhere into a song in the library, after checking it isn't there already.",
    z.object({ chart: words("The words and chords, as pasted"), owner: words("Whose library: mine, or a team's name") }),
    ({ chart, owner }) =>
      "Add this song to my Oneverse library." +
      given("Whose", owner) +
      "\n\nFirst search for it (search_songs, by its title and by a line of its words): if it's there, show me and ask whether to update that one instead. " +
      "Otherwise write it as ChordPro - its title, artists and language, sections marked (verse, chorus, bridge), chords in brackets before the syllable they fall on - " +
      "and show me the title, key, artists and sections before calling create_song. Don't guess credits or a CCLI number you can't see." +
      (chart?.trim() ? `\n\nThe song:\n${chart.trim()}` : "\n\nAsk me to paste the song."),
  );

  prompt(
    "answer_dates",
    "Answer my dates",
    "Goes through the person's dates that still need an answer and answers them as they say.",
    z.object({ until: words("Up to which date, YYYY-MM-DD; the next 60 days when left blank"), away: words("Days the person is away, if any") }),
    ({ until, away }) =>
      "Help me answer my dates in Oneverse." +
      given("Up to", until) +
      given("Away", away) +
      "\n\nList the dates I haven't answered (get_calendar), with the event, team and time. If I gave days away, add them (add_days_away) and say which dates they cover. " +
      "Then ask me how to answer the rest - Signed up (AVAILABLE), If needed (IF_NEEDED) or Can't make it (UNAVAILABLE) - and only then answer each (answer_event_date). Never answer a date I didn't tell you about.",
  );

  prompt(
    "fill_lineup",
    "Fill a date's line-up",
    "For someone who runs a team: who said they can come to a date, and a line-up from them for every part.",
    z.object({ date: words("The date or event, like next Sunday") }),
    ({ date }) =>
      "Help me fill the line-up of a date of a team I run in Oneverse." +
      given("Date or event", date) +
      "\n\nFind the date (get_calendar, then get_event_date for its parts and line-up so far), then everyone's answers (get_date_answers): who signed up, who's free if needed, who can't, and what each plays and would like to play. " +
      "Propose someone for each open part, from those who signed up first, saying who's left over and which parts nobody can fill. Wait for my yes before putting anyone on it (assign_part); they'll be asked and told.",
  );

  if (!features.includes("slides")) return;

  prompt(
    "make_deck",
    "Make a slide deck",
    "Turns notes - announcements, a sermon outline, a welcome - into a deck in Oneverse Slides, in the team's brand.",
    z.object({ notes: words("What the slides should say"), owner: words("Whose deck: mine, or a team's name"), style: words("How it should look and move: plain, or flying over a canvas from topic to topic; the agent proposes when left blank") }),
    ({ notes, owner, style }) =>
      "Make a slide deck in Oneverse Slides from my notes." +
      given("Whose", owner) +
      given("Style", style) +
      "\n\nLook at the layouts first (list_slide_layouts) and choose one for each slide: a title slide to open, title-text for points, quote or scripture for words to read, big-number for a figure, and so on. " +
      "Keep the words short - a few lines a slide - and put the rest in the speaker's notes. Show me the outline (each slide's layout and words) and wait for my yes before create_deck. " +
      "For a presentation that tells a story, propose topics on a canvas (canvas, light), slides with elements of your own, and a little movement; for announcements, layouts are enough. " +
      "Once it's made, put right what the answer's check found (update_slide), and fill the picture places with free pictures that fit (search_free_pictures, add_free_picture), or tell me which ones wait for mine." +
      (notes?.trim() ? `\n\nMy notes:\n${notes.trim()}` : "\n\nAsk me for the notes."),
  );
}
