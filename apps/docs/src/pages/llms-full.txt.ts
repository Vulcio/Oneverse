import type { APIRoute } from "astro";
import { INTRO, englishPages, pageMarkdown, pageUrl } from "../lib/llms";

export const GET: APIRoute = async () => {
  const pages = await englishPages();
  const body = pages.map((entry) => `# ${entry.data.title}\n\nSource: ${pageUrl(entry)}\n\n${pageMarkdown(entry)}`).join("\n\n---\n\n");
  return new Response(`${INTRO}\n\n---\n\n${body}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
