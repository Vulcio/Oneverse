// Songverse's production server: the web apps' shared one
// (packages/app/server/web-server.mjs), with what's Songverse's own.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWebApp } from "@oneverse/app/server";
import { redirectToWebUrl } from "@oneverse/app/server/redirect-hosts";

await serveWebApp({
  dir: dirname(fileURLToPath(import.meta.url)),
  name: "Songverse web",
  // A song's YouTube video, played in the page.
  scriptSources: ["https://www.youtube.com", "https://s.ytimg.com"],
  frameSources: ["https://www.youtube-nocookie.com", "https://www.youtube.com"],
  // Not Tesseract, the OCR (its core and language data, 8 MB): it reads a
  // scan or a photo dropped on a new song, which is online only, and the
  // server reads it when the device can't. Everything else is kept, pdf.js
  // and the set's PDF export included: what's left out is gone from the
  // server after an update, and a page opened before it fails (issue #805).
  precacheSkip: /^tesseract/,
  redirect: redirectToWebUrl,
});
