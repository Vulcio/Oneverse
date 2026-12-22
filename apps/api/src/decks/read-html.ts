import { HTML_DECK_LIMITS, HTML_DECK_PAGE_SELECTORS } from "@oneverse/core";
import { parse as parseHtml, type HTMLElement } from "node-html-parser";

/** What an HTML presentation holds (issue #768): its pages' titles (one, untitled, when it has no pages to find), its own title, and how many things it would fetch from elsewhere, which it can't. */
export interface HtmlDeckOutline {
  title: string | null;
  titles: string[];
  outside: number;
}

const words = (element: HTMLElement | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();

/**
 * Reads an HTML presentation's pages, as the bridge finds them while it's
 * shown (`HTML_DECK_PAGE_SELECTORS`): each named by its first heading, else
 * its first words.
 */
export function readHtmlDeck(html: string): HtmlDeckOutline {
  const root = parseHtml(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  let pages: HTMLElement[] = [];
  for (const selector of HTML_DECK_PAGE_SELECTORS) {
    try {
      pages = root.querySelectorAll(selector);
    } catch {
      pages = [];
    }
    if (pages.length >= 2) break;
  }
  if (pages.length < 2) pages = [];
  const titles = pages.slice(0, HTML_DECK_LIMITS.pages).map((page) => {
    const heading = page.querySelector("h1") ?? page.querySelector("h2") ?? page.querySelector("h3");
    return (words(heading) || words(page)).slice(0, HTML_DECK_LIMITS.title);
  });
  const outside = root.querySelectorAll("script[src], link[href], img[src], iframe[src], video[src], audio[src], source[src]").filter((element) => {
    const address = element.getAttribute("src") ?? element.getAttribute("href") ?? "";
    if (element.tagName === "LINK" && !/stylesheet|icon|preload|font/i.test(element.getAttribute("rel") ?? "")) return false;
    return /^(https?:)?\/\//i.test(address.trim());
  }).length;
  const title = words(root.querySelector("title")).slice(0, HTML_DECK_LIMITS.title) || null;
  return { title, titles: titles.length ? titles : [title ?? ""], outside };
}
