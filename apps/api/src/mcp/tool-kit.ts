import { HttpException } from "@nestjs/common";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { INSTRUMENTS, transposeKey, type SetlistItem } from "@oneverse/core";
import { songverseUrl } from "../common/utils/web-apps.js";
import type { SetlistsService } from "../setlists/setlists.service.js";
import { compact } from "./compact.js";

type ToolResult = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

/** What a tool may do, for the app to show (and ask before) - MCP's tool annotations. */
interface ToolHints {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export const READ_ONLY: ToolHints = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
/** Makes or changes something, and can be undone in the app (a song's history, the set page). */
export const WRITES: ToolHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
/** Takes something away: an item out of a set. */
export const REMOVES: ToolHints = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

export const DAY_MS = 24 * 60 * 60 * 1000;
export const isoDate = (date: Date) => date.toISOString().slice(0, 10);
export const dateText = (name: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${name} must be a date: YYYY-MM-DD`);

/** An id the agent read from another tool. */
export const id = (what: string) => z.string().trim().min(1).max(100).describe(what);
/** The parts an event needs, as create_event and create_organization_event take them. */
export const partList = z
  .array(
    z.strictObject({
      part: z.string().trim().min(1).max(64).optional().describe(`An instrument (${INSTRUMENTS.join(", ")}) or one of the team's own instruments, by its key`),
      position: z.string().trim().min(1).max(64).optional().describe("One of the team's positions, by its id"),
      name: z.string().trim().min(1).max(60).optional().describe("Or any name: Sound, Welcome"),
      count: z.number().int().min(1).max(20).describe("How many people"),
    }),
  )
  .max(30);

function answer(value: Record<string, unknown>): ToolResult {
  const structured = compact(value) as Record<string, unknown>;
  return { content: [{ type: "text", text: JSON.stringify(structured, null, 1) }], structuredContent: structured };
}

const refusal = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

/** A refusal or a mistake, as the person would read it in the app: the API's own words. */
function failure(error: unknown): ToolResult {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    const message = typeof body === "string" ? body : (body as { message?: unknown }).message;
    return refusal(Array.isArray(message) ? message.join("; ") : typeof message === "string" ? message : error.message);
  }
  // A request the API's own schema refused (the same words its routes answer with).
  if (error instanceof z.ZodError) return refusal(error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; "));
  throw error;
}

/** Registers tools on `server`: each one's answer compacted, its refusals in the API's words. */
export function toolMaker(server: McpServer) {
  return <Schema extends z.ZodObject>(name: string, title: string, description: string, input: Schema, run: (args: z.output<Schema>) => Promise<Record<string, unknown>>, hints: ToolHints = READ_ONLY) =>
    server.registerTool(
      name,
      { title, description, inputSchema: input, annotations: { title, ...hints } },
      // The SDK checks the arguments against `input` before this runs.
      (async (args: z.output<Schema>) => {
        try {
          return answer(await run(args));
        } catch (error) {
          return failure(error);
        }
      }) as never,
    );
}

type SetDetail = Awaited<ReturnType<SetlistsService["findOne"]>>;

/** A set as the tools give it: in order, each song with the key it's played in. */
export function setAnswer(set: SetDetail): Record<string, unknown> {
  return {
    id: set.id,
    name: set.name,
    date: set.eventDate,
    team: set.teamName,
    // An organisation's set (issue #1037), with the teams that change it.
    organization: set.organizationName ?? undefined,
    editorTeams: "editorTeams" in set ? set.editorTeams : undefined,
    canEdit: set.canEdit,
    // Its segments' headings, in order (Welcome, Worship…); each item says which it's in.
    segments: set.segments.length > 0 ? set.segments : undefined,
    items: set.items.map((item) => {
      // Songs and the other kinds of item carry different fields.
      const one = item as Partial<Record<string, unknown>> & { deck?: SetlistItem["deck"]; song?: { id: string; title: string; key: string | null } | null; arrangement?: { name: string } | null; transposeSteps?: number };
      return {
        id: item.id,
        kind: item.kind,
        segmentId: item.segmentId ?? undefined,
        song: one.song ? { id: one.song.id, title: one.song.title, key: one.song.key } : undefined,
        key: one.song?.key ? playedKey(one.song.key, one.transposeSteps ?? 0) : undefined,
        transposeSteps: one.transposeSteps,
        tempo: one.tempoOverride,
        arrangement: one.arrangement?.name,
        notes: one.notes,
        text: one.text,
        passage: one.passage,
        // Its own photos or video (issue #906) aren't a presentation get_deck opens.
        ...(one.deck?.media ? { media: { name: one.deck.name, ...(one.deck.media.kind === "photos" && { photos: one.deck.slides }), ...one.deck.media } } : { deck: one.deck }),
        timer: one.timer,
        autoplay: one.autoplay,
        autoNext: one.autoNext ?? undefined,
        transition: one.transition,
        transitionNote: one.transitionNote,
      };
    }),
    url: `${songverseUrl()}/sets/${set.id}`,
  };
}

function playedKey(key: string, steps: number): string {
  return transposeKey(key, steps) ?? key;
}
