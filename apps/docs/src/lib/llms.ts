import { getCollection, type CollectionEntry } from "astro:content";

/**
 * The docs for AI apps and agents (issue #751, step 6; llmstxt.org): what
 * Oneverse is, its English pages with what each is about (llms.txt), and the
 * pages themselves as Markdown (llms-full.txt) - made from the pages at
 * build, so they never fall behind them.
 */

const SITE = "https://docs.oneverse.top";

/** The English pages, in the sidebar's spirit: Start here first, then by name. */
export async function englishPages(): Promise<CollectionEntry<"docs">[]> {
  const first = ["getting-started", "whats-new", "account", "ai-apps"];
  const rank = (id: string) => (first.includes(id) ? first.indexOf(id) : first.length);
  return (await getCollection("docs", (entry) => entry.id !== "fr" && !entry.id.startsWith("fr/") && entry.id !== "index")).sort((a, b) => rank(a.id) - rank(b.id) || a.data.title.localeCompare(b.data.title));
}

export const pageUrl = (entry: CollectionEntry<"docs">) => `${SITE}/${entry.id}/`;

export const INTRO = `# Oneverse

> Oneverse is a family of apps for churches, worship teams and bands, on one account: Songverse (songs, chord charts, songbooks, sets, practice with stems, Live and Sync play), Oneverse Plan (calendars, events, availability, line-ups), Oneverse Slides (slide decks, quizzes) and the screens that show them. These are its user docs, in English (French under /fr/).

AI apps can use Oneverse for someone through its MCP server: the API's address followed by /mcp (https://api.oneverse.top/mcp on Oneverse's own server), signed in through Oneverse. See "AI apps" below. A skill for agents: ${SITE}/skills/oneverse/SKILL.md`;

/** A page's Markdown, without the wrappers that keep a part to some readers. */
export const pageMarkdown = (entry: CollectionEntry<"docs">) =>
  (entry.body ?? "")
    .split("\n")
    .filter((line) => !/^\s*<\/?div( data-audience="[^"]*")?>\s*$/.test(line))
    .join("\n")
    .trim();
