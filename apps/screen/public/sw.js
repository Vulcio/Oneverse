// The screen app's service worker (issue #195): a big screen that reloads
// with no network - a venue's Wi-Fi gone, the TV restarted - still opens and
// shows its set, kept on the device (packages/screen/src/lib/screen-kept.ts).
//
// It keeps the app's code and the screen's page as last loaded, and serves
// the screen's template files (pictures, videos, fonts) from the cache the
// page fills. Online, nothing changes: the page is still drawn on the server.
//
// The shared web server (packages/app/server/web-server.mjs) serves this file
// with BUILD and PRECACHE filled in for the running build, so each deploy is
// a new service worker. In development they stay placeholders and it does
// nothing.

const BUILD = "__SONGVERSE_BUILD__";
const PRECACHE = ["__SONGVERSE_PRECACHE__"];

const ENABLED = !BUILD.startsWith("__");
const CACHE = `oneverse-screen-app-${BUILD}`;
/** Filled by the page (screen-kept.ts), keyed by each file's address without its query. */
const FILES = "oneverse-screen-files";
/** The screen's page: only it works offline, not the operator's console. */
const PAGE = "/";
/** The page an HTML presentation is shown in (HTML_DECK_FRAME_PATH in @oneverse/core). */
const FRAME = "/html-deck-frame";
// A network that hangs counts as down after this long.
const NAVIGATION_TIMEOUT_MS = 5000;

self.addEventListener("install", (event) => {
  if (!ENABLED) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(PRECACHE);
      // The page as this build draws it, so a reload right after the update still opens offline.
      await cache.add(PAGE).catch(() => undefined);
      // The page an HTML presentation is shown in (issue #768), with its own policy.
      await cache.add(FRAME).catch(() => undefined);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("oneverse-screen-app-") && key !== CACHE) await caches.delete(key);
      }
      // The first install takes the open page, so a drop works without a reload.
      await self.clients.claim();
    })(),
  );
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await Promise.race([fetch(request), timeout(NAVIGATION_TIMEOUT_MS)]);
    if (response.ok) {
      await cache.put(PAGE, response.clone());
      return response;
    }
    // The server itself down (a deploy, a crash): the page kept rather than an error.
    if (response.status < 500) return response;
  } catch {
    // Offline, or no answer in time.
  }
  return (await cache.match(PAGE)) ?? Response.error();
}

async function cached(request) {
  const hit = await caches.match(request, { cacheName: CACHE });
  if (hit) return hit;
  const response = await fetch(request);
  // Content-hashed, so a copy never goes stale.
  if (response.ok && new URL(request.url).pathname.startsWith("/assets/")) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

// The HTML presentation's page: the network, else the copy kept (offline).
async function frame(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await Promise.race([fetch(request), timeout(NAVIGATION_TIMEOUT_MS)]);
    if (response.ok) {
      await cache.put(FRAME, response.clone());
      return response;
    }
  } catch {
    // Offline.
  }
  return (await cache.match(FRAME)) ?? Response.error();
}

// A template file: the kept copy, else the network (a file not kept yet).
async function file(request, key) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range) return part(request, key, range).catch(() => fetch(request));
  const hit = await caches.match(key, { cacheName: FILES });
  return hit ?? fetch(request);
}

/** The last kept file read in parts: a video moved in is asked for again and again. */
let open = null;

/**
 * A part of a video or a sound. Given the whole file for it, or parts that
 * come some from the network and some from here, a browser stops playing it
 * for good: so what isn't kept yet is answered as what is, and one kept while
 * it plays goes on.
 */
async function part(request, key, [asked, first, last]) {
  if (open?.key !== key) {
    const hit = await caches.match(key, { cacheName: FILES });
    if (!hit) {
      const { body, status, statusText, headers } = await fetch(request.url, { mode: "cors", credentials: "omit", headers: { Range: asked }, signal: request.signal });
      return new Response(body, { status, statusText, headers });
    }
    open = { key, headers: hit.headers, body: await hit.blob() };
  }
  const { size, type } = open.body;
  const from = Number(first);
  const to = Math.min(last ? Number(last) : Infinity, size - 1);
  if (from > to) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const headers = new Headers(open.headers);
  headers.set("Content-Range", `bytes ${from}-${to}/${size}`);
  headers.set("Content-Length", String(to - from + 1));
  return new Response(open.body.slice(from, to + 1, type), { status: 206, headers });
}

/** Events' pictures (issue #947) as calendars showed them, the latest ones: each address names its bytes, so a copy never goes stale. */
const PICTURES = "oneverse-screen-pictures";
const MOST_PICTURES = 80;
async function picture(request) {
  const cache = await caches.open(PICTURES);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  // Read in full, to be kept: an <img>'s own request is answered with nothing to see.
  const response = await fetch(request.url, { mode: "cors", credentials: "omit" }).catch(() => null);
  if (!response?.ok) return fetch(request);
  await cache.put(request.url, response.clone()).catch(() => undefined);
  const kept = await cache.keys();
  for (const old of kept.slice(0, Math.max(0, kept.length - MOST_PICTURES))) await cache.delete(old);
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!ENABLED || request.method !== "GET") return;
  const url = new URL(request.url);
  // The API's template files (screen-theme-assets.ts) and decks' files (deck-files.ts, issue #646), at any origin.
  if (url.pathname.startsWith("/screen-themes/assets/") || url.pathname.startsWith("/decks/files/")) {
    event.respondWith(file(request, url.origin + url.pathname));
    return;
  }
  if (url.pathname.startsWith("/event-pictures/") || /^\/series\/[^/]+\/avatar\//.test(url.pathname)) {
    event.respondWith(picture(request));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (url.pathname === PAGE) event.respondWith(page(request));
    else if (url.pathname === FRAME) event.respondWith(frame(request));
    return;
  }
  if (url.pathname.startsWith("/assets/") || PRECACHE.includes(url.pathname)) event.respondWith(cached(request));
});
