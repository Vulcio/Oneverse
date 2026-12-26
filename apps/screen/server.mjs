// The screen app's production server: the web apps' shared one
// (packages/app/server/web-server.mjs).
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWebApp } from "@oneverse/app/server";

// Its service worker keeps the app for a reload with no network (issue #195): every font as WOFF2, which every
// browser a screen runs takes, not their WOFF copies too. A slide's YouTube video (issue #688) plays in YouTube's
// privacy-enhanced player, run by the operator through YouTube's own API (issue #995).
await serveWebApp({ dir: dirname(fileURLToPath(import.meta.url)), name: "Screen", precacheSkip: /\.woff$/, scriptSources: ["https://www.youtube.com", "https://s.ytimg.com"], frameSources: ["https://www.youtube-nocookie.com"] });
