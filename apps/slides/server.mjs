// Oneverse Slides' production server (issue #646): the web apps' shared one
// (packages/app/server/web-server.mjs).
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWebApp } from "@oneverse/app/server";

// A slide's YouTube video (issue #688) plays in YouTube's privacy-enhanced player.
await serveWebApp({ dir: dirname(fileURLToPath(import.meta.url)), name: "Oneverse Slides", frameSources: ["https://www.youtube-nocookie.com"] });
