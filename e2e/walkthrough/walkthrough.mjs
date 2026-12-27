// The UI walkthrough (polish before 1.0): every page of every app, on a
// laptop and a phone, in French, with the docs' demo content. Run by
// `node e2e/docs/screenshots.mjs --walkthrough`, after capture.mjs has made
// that content. Writes the pictures and a manifest (`pages.json`: each page's
// address, pictures, sideways overflow and console errors) to
// WALKTHROUGH_OUT (default e2e/.artifacts/walkthrough).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { API, ONEVERSE, ORIGIN, PLANIVERSE, SCREEN, WEB, api, sql } from "../lib/harness.mjs";

const OUT = process.env.WALKTHROUGH_OUT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.artifacts/walkthrough");
const EMAIL = "camille.durand@example.com";
const one = (query) => sql(query).split("\n")[0] ?? "";

// --- the demo content's ids (capture.mjs's French run)
const me = one(`select id from "User" where email = '${EMAIL}'`);
if (!me) throw new Error("No demo user: run capture.mjs first (screenshots.mjs --walkthrough does).");
// capture.mjs may stop before its planning part (a docs picture failing): what's missing is made here.
async function bearerOf(email) {
  const res = await fetch(`${API}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email, password: "hunter2pass" }) });
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return { bearer: (await (await fetch(`${API}/api/auth/token`, { headers: { cookie, Origin: ORIGIN } })).json()).token };
}
const nextSunday = () => {
  const date = new Date();
  date.setDate(date.getDate() + ((7 - date.getDay()) % 7 || 7));
  return date.toISOString().slice(0, 10);
};
// Admin pages too.
sql(`update "User" set "isGlobalAdmin" = true where id = '${me}'`);
{
  const who = await bearerOf(EMAIL);
  const teamId = one(`select id from "Team" where name = 'Groupe du matin' order by "createdAt" desc`);
  if (!one(`select id from "TeamEvent" where "teamId" = '${teamId}'`)) {
    console.log("Making the team's events");
    const service = nextSunday();
    await api(who, "POST", `/teams/${teamId}/events`, { title: "Culte du matin", date: service, startTime: "10:00", durationMinutes: 120, timeZone: "Europe/Paris", place: "Grande salle", repeat: { everyWeeks: 1 } });
    await api(who, "POST", `/teams/${teamId}/events`, { title: "Répétition", date: new Date(Date.parse(`${service}T00:00:00Z`) - 3 * 86400000).toISOString().slice(0, 10), startTime: "19:30", timeZone: "Europe/Paris", repeat: { everyWeeks: 2 } });
  }
  if (!one(`select id from "Organization" where name = 'Église de la Grâce'`)) {
    console.log("Making the organisation, its welcome team and its service");
    await api(who, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
    const organization = await api(who, "POST", "/organizations", { name: "Église de la Grâce" });
    if (!organization?.id) throw new Error(`The organisation wasn't made: ${JSON.stringify(organization)}`);
    await api(who, "PUT", `/teams/${teamId}/organization`, { organizationId: organization.id });
    const welcome = await api(who, "POST", `/organizations/${organization.id}/groups`, { name: "Équipe d'accueil" });
    const greeter = await api(who, "POST", `/teams/${welcome.id}/positions`, { name: "Accueil" });
    await api(who, "POST", `/teams/${welcome.id}/positions`, { name: "Café" });
    await api(who, "POST", `/organizations/${organization.id}/events`, {
      title: "Culte du matin",
      date: nextSunday(),
      startTime: "10:00",
      durationMinutes: 120,
      timeZone: "Europe/Paris",
      place: "Grande salle",
      repeat: { everyWeeks: 1 },
      needs: [
        { teamId, parts: [{ part: "DRUMS", count: 1 }, { part: "BASS_GUITAR", count: 1 }] },
        { teamId: welcome.id, parts: [{ position: greeter.id, count: 2 }] },
      ],
    });
  }
}
const team = one(`select id from "Team" where name = 'Groupe du matin' order by "createdAt" desc`);
const welcome = one(`select id from "Team" where name = 'Équipe d''accueil' order by "createdAt" desc`);
const organization = one(`select id from "Organization" where name = 'Église de la Grâce' order by "createdAt" desc`);
const grace = one(`select id from "SongVersion" where title = 'Amazing Grace' and "ownerTeamId" = '${team}'`);
const arrangement = one(`select id from "Arrangement" where "songVersionId" = '${grace}' order by "createdAt" limit 1`);
const set = one(`select id from "Setlist" where name = 'Culte du dimanche' and "ownerTeamId" = '${team}'`);
const item = one(`select id from "SetlistItem" where "setlistId" = '${set}' order by position limit 1`);
const songbook = one(`select id from "Songbook" where name = 'Cantiques' order by "createdAt" desc`);
const brand = one(`select id from "Brand" where name = 'Dimanche matin' order by "createdAt" desc`);
const ids = { me, team, welcome, organization, grace, arrangement, set, item, songbook, brand };
for (const [name, value] of Object.entries(ids)) if (!value) console.log(`(no ${name} found: its pages are skipped)`);

const S = (area, name, url, extra = {}) => ({ area, name, url: `${WEB}${url}`, ...extra });
const P = (area, name, url, extra = {}) => ({ area, name, url: `${PLANIVERSE}${url}`, ...extra });
const O = (area, name, url, extra = {}) => ({ area, name, url: `${ONEVERSE}${url}`, ...extra });
const clickText = (text) => async (page) => {
  await page.getByText(text, { exact: true }).first().click({ timeout: 5000 });
  await page.waitForTimeout(800);
};

const ADMIN = ["", "users", "teams", "organizations", "roles", "auth", "security", "storage", "backups", "stem-separation", "metadata", "catalogs", "bibles", "instruments", "notifications", "announcements", "collaboration", "error-reporting", "plugins", "server", "agents", "features", "free-pictures"];

const PAGES = [
  // Oneverse: what's yours.
  O("01 Oneverse", "home", "/"),
  O("01 Oneverse", "calendar-month", "/calendar"),
  O("01 Oneverse", "teams", "/teams"),
  O("01 Oneverse", "team", `/teams/${team}`),
  O("01 Oneverse", "team-welcome", `/teams/${welcome}`),
  O("01 Oneverse", "running-order", `/sets/${set}`),
  O("01 Oneverse", "event-date", null, { from: `${ONEVERSE}/`, link: 'a[href*="/events/"]' }),
  O("01 Oneverse", "settings-account", "/settings/account"),
  O("01 Oneverse", "settings-notifications", "/settings/notifications"),
  // Songverse: the library and a song.
  S("02 Library", "home", "/library"),
  S("02 Library", "songs", "/library/songs"),
  S("02 Library", "artists", "/library/artists"),
  S("02 Library", "artist", "/library/artists/John%20Newton"),
  S("02 Library", "progressions", "/library/progressions"),
  S("02 Library", "bin", "/library/bin"),
  S("02 Library", "new-song", "/library/new"),
  S("02 Library", "import", "/import"),
  S("02 Library", "quick-selection", "/quick-selection"),
  S("03 Song", "chart", `/library/${grace}`),
  S("03 Song", "practice", `/library/${grace}`, { act: clickText("Session") }),
  S("03 Song", "edit", `/library/${grace}`, { act: clickText("Édition") }),
  S("03 Song", "live", `/library/${grace}/live`),
  S("03 Song", "version", `/library/${grace}/arrangements/${arrangement}`),
  // Sets.
  S("04 Sets", "sets", "/sets"),
  S("04 Sets", "new-set", "/sets/new"),
  S("04 Sets", "set", `/sets/${set}`),
  S("04 Sets", "set-song", `/sets/${set}/songs/${item}`),
  S("04 Sets", "set-live", `/sets/${set}/live/${item}`),
  S("04 Sets", "operate", `/sets/${set}/operate`),
  // Songbooks.
  S("05 Songbooks", "songbooks", "/songbooks"),
  S("05 Songbooks", "songbook", `/songbooks/${songbook}`),
  S("05 Songbooks", "new-songbook", "/songbooks/new"),
  S("05 Songbooks", "catalogs", "/songbook-catalogs"),
  // Teams, people, calendar in Songverse.
  S("06 Teams in Songverse", "dashboard", "/dashboard"),
  S("06 Teams in Songverse", "teams", "/teams"),
  S("06 Teams in Songverse", "team", `/teams/${team}`),
  S("06 Teams in Songverse", "my-calendar", "/calendar"),
  S("06 Teams in Songverse", "organizations", "/organizations"),
  S("06 Teams in Songverse", "organization", `/organizations/${organization}`),
  S("06 Teams in Songverse", "organization-events", `/organizations/${organization}/events`),
  S("06 Teams in Songverse", "people", "/people"),
  S("06 Teams in Songverse", "notifications", "/notifications"),
  // Tools.
  S("07 Tools", "metronome", "/metronome"),
  S("07 Tools", "tuner", "/tuner"),
  S("07 Tools", "chord-transitions", "/transitions"),
  S("07 Tools", "bible", "/bible"),
  S("07 Tools", "offline", "/offline"),
  S("07 Tools", "review", "/review"),
  // Screens.
  S("08 Screens", "screens", "/screens"),
  S("08 Screens", "brand", `/brands/${brand}`),
  { area: "08 Screens", name: "screen-console", url: `${SCREEN}/operate` },
  { area: "08 Screens", name: "screen-console-set", url: `${SCREEN}/operate/${set}` },
  { area: "08 Screens", name: "screen-pairing", url: `${SCREEN}/`, signedOut: true },
  // Settings.
  S("09 Settings", "account", "/settings/account"),
  S("09 Settings", "notifications", "/settings/notifications"),
  S("09 Settings", "songverse", "/settings/songverse"),
  S("09 Settings", "calendar", "/settings/calendar"),
  // Plan: organising.
  P("10 Plan", "calendar", "/calendar?of=me"),
  P("10 Plan", "calendar-month", "/calendar?of=me", { act: async (page) => { await page.getByTestId("calendar-view-month").click({ timeout: 5000 }); await page.waitForTimeout(800); } }),
  P("10 Plan", "calendar-team", `/calendar?of=${encodeURIComponent(`team:${team}`)}`),
  P("10 Plan", "calendar-team-events", `/calendar?of=${encodeURIComponent(`team:${team}`)}&tab=events`),
  P("10 Plan", "calendar-team-types", `/calendar?of=${encodeURIComponent(`team:${team}`)}&tab=types`),
  P("10 Plan", "calendar-organization", `/calendar?of=${encodeURIComponent(`organization:${organization}`)}`),
  P("10 Plan", "availability", "/calendar?of=me&tab=availability"),
  P("10 Plan", "subscribe", "/calendar?of=me&tab=subscribe"),
  P("10 Plan", "teams", "/teams"),
  P("10 Plan", "team", `/teams/${team}`),
  P("10 Plan", "team-welcome", `/teams/${welcome}`),
  P("10 Plan", "new-team", "/teams?new=1"),
  P("10 Plan", "organizations", "/organizations"),
  P("10 Plan", "organization", `/organizations/${organization}`),
  P("10 Plan", "organization-events", `/organizations/${organization}/events`),
  // The same date's page, in Plan (its paths match Oneverse's).
  P("10 Plan", "event-date", null, { from: `${ONEVERSE}/`, link: 'a[href*="/events/"]', on: PLANIVERSE }),
  P("10 Plan", "notifications", "/notifications"),
  P("10 Plan", "settings-calendar", "/settings/calendar"),
  // Admin.
  ...ADMIN.map((section) => O("11 Admin", section || "overview", `/admin${section ? `/${section}` : ""}`)),
  // Signed out.
  { area: "12 Signed out", name: "sign-in", url: `${ONEVERSE}/sign-in`, signedOut: true },
  // A page whose id wasn't found ("/teams/") is left out.
].filter((p) => p.from || !/\/\/|\/$|\/\?/.test(p.url.replace(/^https?:\/\/[^/]+/, "").replace(/^\/$/, "")));

const DEVICES = {
  laptop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const MAX_HEIGHT = 5000;

async function signIn(page) {
  await page.goto(WEB);
  await page.waitForURL(`${ONEVERSE}/sign-in**`);
  await page.waitForLoadState("networkidle");
  await page.fill("#signin-email", EMAIL);
  await page.fill("#signin-password", "hunter2pass");
  await page.getByRole("button", { name: /Se connecter|Sign in/ }).first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
  await page.waitForLoadState("networkidle");
}

mkdirSync(OUT, { recursive: true });
const manifest = new Map();
const browser = await chromium.launch();
try {
  for (const [device, options] of Object.entries(DEVICES)) {
    const base = { ...options, locale: "fr-FR", colorScheme: "light" };
    const context = await browser.newContext(base);
    const outside = await browser.newContext(base);
    // Songverse remembers Live on the device: each page opens in Edit unless it's a Live page (which switches itself).
    await context.addInitScript(() => {
      try {
        localStorage.setItem("songverse.mode", "edit");
      } catch {
        // Storage blocked: the default is Edit anyway.
      }
    });
    const page = await context.newPage();
    await signIn(page);
    for (const entry of PAGES) {
      const tab = entry.signedOut ? await outside.newPage() : page;
      const errors = [];
      const onError = (message) => message.type() === "error" && errors.push(message.text().slice(0, 300));
      const onPageError = (error) => errors.push(`pageerror: ${String(error.message).slice(0, 300)}`);
      tab.on("console", onError);
      tab.on("pageerror", onPageError);
      const key = `${entry.area}/${entry.name}`;
      const record = manifest.get(key) ?? { area: entry.area, name: entry.name, shots: {}, overflow: {}, errors: {} };
      try {
        let url = entry.url;
        if (entry.from) {
          await tab.goto(entry.from);
          await tab.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
          const href = await tab.locator(entry.link).first().getAttribute("href", { timeout: 10_000 });
          url = new URL(href, entry.from).href;
          if (entry.on) url = `${entry.on}${new URL(url).pathname}`;
        }
        await tab.goto(url);
        await tab.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
        await tab.waitForTimeout(700);
        if (entry.act) await entry.act(tab).catch((error) => errors.push(`step: ${String(error.message).split("\n")[0]}`));
        record.url = tab.url().replace(/^https?:\/\/localhost:\d+/, (origin) => ({ [WEB]: "songverse", [PLANIVERSE]: "plan", [ONEVERSE]: "oneverse", [SCREEN]: "screen" })[origin] ?? origin);
        const { scrollWidth, scrollHeight } = await tab.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight }));
        record.overflow[device] = Math.max(0, scrollWidth - options.viewport.width);
        const file = `${entry.area.replace(/\s+/g, "-")}--${entry.name}--${device}.jpg`;
        const full = scrollHeight <= MAX_HEIGHT;
        await tab.screenshot({ path: path.join(OUT, file), type: "jpeg", quality: 70, fullPage: full, ...(full ? {} : { clip: { x: 0, y: 0, width: options.viewport.width, height: MAX_HEIGHT } }) });
        record.shots[device] = file;
      } catch (error) {
        errors.push(`failed: ${String(error.message).split("\n")[0]}`);
      }
      record.errors[device] = errors;
      manifest.set(key, record);
      tab.off("console", onError);
      tab.off("pageerror", onPageError);
      if (entry.signedOut) await tab.close();
      console.log(`${device} ${key}${record.overflow[device] ? ` (overflow ${record.overflow[device]})` : ""}${errors.length ? ` (${errors.length} errors)` : ""}`);
    }
    await context.close();
    await outside.close();
  }
} finally {
  await browser.close();
}
writeFileSync(path.join(OUT, "pages.json"), JSON.stringify([...manifest.values()], null, 2));
console.log(`\n${manifest.size} pages in ${OUT}`);
