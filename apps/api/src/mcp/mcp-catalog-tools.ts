import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { compareEntryCodes, foldTagName, tagMatcher } from "@oneverse/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { PrismaService } from "../prisma/prisma.service.js";
import { songverseUrl } from "../common/utils/web-apps.js";
import { SongbookCatalogService } from "../songbook-catalog/songbook-catalog.service.js";
import { AGENT_WRITE_SCOPE } from "../auth/oauth-clients.js";
import type { AgentCaller } from "./mcp-tools.js";
import { id, toolMaker, WRITES } from "./tool-kit.js";

const catalogId = id("The catalogue's id, from get_catalog without one");
const tagNames = z.array(z.string().trim().min(1).max(50)).max(30);
const PAGE = 200;

/**
 * Songbook catalogues for AI apps (issue #37): the facts about a published
 * songbook's songs, never their words. Everyone signed in reads them, as in
 * the app; a global admin who allowed oneverse:write can also set entries'
 * tags and Bible references - the tags anyone starting a song from an entry
 * gets, and that reach the songs already started from it.
 */
@Injectable()
export class McpCatalogTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogs: SongbookCatalogService,
  ) {}

  register(server: McpServer, { user, scopes }: AgentCaller): void {
    const tool = toolMaker(server);
    const app = songverseUrl();

    tool(
      "get_catalog",
      "Get a songbook catalogue",
      `Without catalogId: the songbook catalogues (published songbooks such as hymn books), each with how many entries it has. With it: its entries by number - title, credits, Bible reference, tags - ${PAGE} at a time from \`from\`. A catalogue holds no words: to read a song's, find it in a songbook imported from the catalogue (list_songbooks, get_songbook: the same numbers) and read it with get_song.`,
      z.strictObject({
        catalogId: catalogId.optional(),
        from: z.string().trim().max(20).optional().describe("The first entry number to list; from the start when left out"),
        untagged: z.boolean().optional().describe("Only entries without tags"),
      }),
      async ({ catalogId, from, untagged }) => {
        if (!catalogId) {
          const catalogs = await this.prisma.client.songbookCatalog.findMany({
            select: { id: true, name: true, abbreviation: true, language: true, _count: { select: { entries: true } } },
            orderBy: { name: "asc" },
          });
          return { catalogs: catalogs.map(({ _count, ...catalog }) => ({ ...catalog, entries: _count.entries, url: `${app}/songbook-catalogs/${catalog.id}` })) };
        }
        const entries = (await this.catalogs.entriesOf(catalogId)).filter(
          (entry) => (!from || compareEntryCodes(entry.entryCode, from) >= 0) && (!untagged || entry.tags.length === 0),
        );
        const page = entries.slice(0, PAGE);
        return {
          entries: page.map((entry) => ({
            number: entry.entryCode,
            title: entry.title,
            ...(entry.subtitle && { subtitle: entry.subtitle }),
            ...(entry.lyricist && { lyricist: entry.lyricist }),
            ...(entry.composer && { composer: entry.composer }),
            ...(entry.originalLanguage && { originalLanguage: entry.originalLanguage }),
            ...(entry.reference && { reference: entry.reference }),
            tags: entry.tags,
          })),
          ...(entries.length > PAGE && { next: entries[PAGE]!.entryCode }),
          url: `${app}/songbook-catalogs/${catalogId}`,
        };
      },
    );

    if (!user.isGlobalAdmin || !scopes.includes(AGENT_WRITE_SCOPE)) return;

    tool(
      "update_catalog_entries",
      "Tag catalogue entries",
      "Sets catalogue entries' tags and Bible references, up to 100 entries at a time, by number. Tags are names from list_tags (English or French, or another word for one), saved as the list's English names: `tags` replaces an entry's tags, `addTags` adds to them. Whoever starts a song from an entry gets its tags, and songs already started from it gain the new ones. Tag from the song's words, never from its title alone (an entry whose words you can't read stays untagged): a theme when the chorus or a whole verse is about it, usually 2 to 5; a season or an occasion only when the song is clearly for it. `reference` is the scripture the song draws on, like \"Psalm 23; John 10:11\" (empty clears it). Server admins only; a name that's no tag is refused and nothing changes.",
      z.strictObject({
        catalogId,
        entries: z
          .array(
            z.strictObject({
              number: z.string().trim().min(1).max(20).describe("The entry's number, from get_catalog"),
              tags: tagNames.optional().describe("Its tags, replacing those it has; [] removes them"),
              addTags: tagNames.optional().describe("Tags to add to those it has"),
              reference: z.string().trim().max(300).optional().describe("The Bible passages it draws on; \"\" clears it"),
            }),
          )
          .min(1)
          .max(100),
      }),
      async ({ catalogId, entries }) => {
        for (const entry of entries) if (entry.tags && entry.addTags) throw new BadRequestException(`Entry ${entry.number}: give tags or addTags, not both.`);
        const tags = await this.prisma.client.tag.findMany({
          where: { scope: "GLOBAL", isApproved: true },
          select: { id: true, label: true, slug: true, translations: true, aliases: true, retired: true },
        });
        const match = tagMatcher(tags);
        const labelOf = new Map(tags.map((tag) => [tag.id, tag.label]));
        const unknown = [...new Set(entries.flatMap((entry) => [...(entry.tags ?? []), ...(entry.addTags ?? [])]).filter((name) => !match(name)))];
        if (unknown.length > 0) throw new BadRequestException(`No tag is called ${unknown.map((name) => `"${name}"`).join(", ")}: choose from list_tags. Nothing was changed.`);
        const byNumber = new Map((await this.catalogs.entriesOf(catalogId)).map((entry) => [entry.entryCode, entry]));
        const missing = entries.filter((entry) => !byNumber.has(entry.number)).map((entry) => entry.number);
        if (missing.length > 0) throw new BadRequestException(`No entry is numbered ${missing.join(", ")} in this catalogue. Nothing was changed.`);

        const names = (list: readonly string[]) => [...new Set(list.map((name) => labelOf.get(match(name)!)!))];
        let songsTagged = 0;
        let songsUpdated = 0;
        const changed = [];
        for (const { number, tags: replace, addTags, reference } of entries) {
          const current = byNumber.get(number)!;
          let next: string[] | undefined;
          if (replace) next = names(replace);
          else if (addTags) {
            const has = new Set(current.tags.map((name) => match(name) ?? foldTagName(name)));
            next = [...current.tags, ...names(addTags).filter((name) => !has.has(match(name)!))];
          }
          const data = { ...(next && { tags: next }), ...(reference !== undefined && { reference: reference || null }) };
          if (Object.keys(data).length === 0) continue;
          const result = await this.catalogs.changeEntry(catalogId, current.id, data, user.id);
          songsTagged += result.songsTagged;
          songsUpdated += result.songsUpdated;
          changed.push({ number, tags: result.entry.tags, ...(result.entry.reference && { reference: result.entry.reference }) });
        }
        return { changed, songsTagged, songsUpdated, url: `${app}/songbook-catalogs/${catalogId}` };
      },
      WRITES,
    );
  }
}
