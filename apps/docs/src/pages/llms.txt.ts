import type { APIRoute } from "astro";
import { INTRO, englishPages, pageUrl } from "../lib/llms";

export const GET: APIRoute = async () => {
  const pages = await englishPages();
  const list = pages.map((entry) => `- [${entry.data.title}](${pageUrl(entry)})${entry.data.description ? `: ${entry.data.description}` : ""}`).join("\n");
  const text = `${INTRO}\n\n## Docs\n\n${list}\n\n## Optional\n\n- [Every page in one file](https://docs.oneverse.top/llms-full.txt)\n- [French docs](https://docs.oneverse.top/fr/)\n`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
