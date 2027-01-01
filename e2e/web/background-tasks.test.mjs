// Going elsewhere while the server works (issue #1098): the bell shows stems
// being separated and a songbook's files being sent, with how far they are;
// each one over is said in a toast on the page one is on, which opens it.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { API, ONEVERSE, SP, WEB, api, finish, giveRole, railLink, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { FAKE_DEMUCS_KEY, FAKE_DEMUCS_URL, startFakeDemucs, toneWav } from "../lib/fake-demucs.mjs";

let page;
const step = stepper(() => page);
const demucs = await startFakeDemucs();
demucs.timing.fastMs = 9000;
const admin = await user("Tasks page admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/stem-separation", { apiUrl: FAKE_DEMUCS_URL, apiKey: FAKE_DEMUCS_KEY });
const me = await user("Tasks page singer");
giveRole(me.id, "STEM_SEPARATION");
const song = await api(me, "POST", "/song-versions", { title: `Walk away ${stamp}`, language: "en", artists: ["Band"], content: "[G]Hello\n", contentFormat: "CHORDPRO" });
const form = new FormData();
form.append("type", "AUDIO");
form.append("file", new Blob([toneWav(300, 2)], { type: "audio/wav" }), "Full mix.wav");
await fetch(`${API}/song-versions/${song.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: form });

const COUNT = 120;
const book = await api(me, "POST", "/songbooks", { name: `Walk away book ${stamp}`, kind: "NUMBERED", abbreviation: "WB" });
const dir = path.join(SP, `tasks-${stamp}`);
mkdirSync(dir, { recursive: true });
const files = [];
for (let start = 1; start <= COUNT; start += 20) {
  await Promise.all(
    Array.from({ length: 20 }, async (_, i) => {
      const number = start + i;
      const made = await api(me, "POST", "/song-versions", { title: `Walk ${number} ${stamp}`, language: "en", artists: ["Band"] });
      await api(me, "POST", `/songbooks/${book.id}/entries`, { songVersionId: made.id, entryCode: String(number) });
      const file = path.join(dir, `${number}.chordpro`);
      writeFileSync(file, `{title: Walk ${number}}\n[G]Line ${number}\n`);
      files.push(file);
    }),
  );
}

const browser = await chromium.launch();
const toast = (title) => page.locator('[data-slot="toast"]').filter({ hasText: title });
const bell = () => page.getByTestId("notification-bell");
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await signIn(page, me);

  await step("stems started, then another page: the bell says something runs, and what", async () => {
    await page.goto(`${WEB}/library/${song.id}?tab=audio`);
    await page.getByTestId("separate-stems").click();
    await page.getByTestId("separate-start").click();
    await page.getByTestId("tasks-running").waitFor();
    await railLink(page, "Library").click();
    await page.waitForURL(/\/library$/);
    await bell().click();
    const task = page.getByTestId("running-task").filter({ hasText: "Separating into stems" });
    await task.getByText(song.title).waitFor();
    await page.screenshot({ path: `${SP}/tasks-running.png` });
    await page.keyboard.press("Escape");
  });

  await step("they're ready: a toast there, which opens the song's audio, and marks it read", async () => {
    await toast("Stems are ready").getByText(song.title).waitFor({ timeout: 30_000 });
    await page.screenshot({ path: `${SP}/tasks-toast.png` });
    await toast("Stems are ready").getByRole("button", { name: "Open" }).click();
    await page.waitForURL(new RegExp(`/library/${song.id}\\?tab=audio`));
    await page.getByTestId("stems-recording").waitFor();
    await page.getByTestId("notification-count").waitFor({ state: "detached" });
    await toast("Stems are ready").waitFor({ state: "detached" });
  });

  await step("…the finer version still to come is said in the bell", async () => {
    await bell().click();
    await page.locator('[data-testid="running-task"][data-step="refining"]').getByText("a finer version is coming").waitFor();
    await page.keyboard.press("Escape");
    await demucs.completeHq(demucs.received.at(-1).id);
    await page.getByTestId("tasks-running").waitFor({ state: "detached", timeout: 20_000 });
    if (await page.locator('[data-slot="toast"]').count()) throw new Error("said again for the finer stems");
  });

  await step("a songbook's files: sent while one is elsewhere, counted in the bell, then said", async () => {
    await page.goto(`${WEB}/songbooks/${book.id}`);
    await page.waitForLoadState("networkidle");
    await page.setInputFiles("#bulk-upload-files", files);
    await page.locator('[data-testid="bulk-upload-row"][data-status="MATCHED"]').nth(COUNT - 1).waitFor();
    // The second part waits, so there's something to see.
    let parts = 0;
    let letGo;
    const held = new Promise((resolve) => (letGo = resolve));
    await page.route(/\/bulk-upload$/, async (route) => {
      if (route.request().method() === "POST" && ++parts === 2) await held;
      await route.continue();
    });
    await page.getByRole("button", { name: "Confirm upload" }).click();
    await page.getByTestId("bulk-upload-sending").getByText("You can go elsewhere").waitFor();
    await railLink(page, "Library").click();
    await page.waitForURL(/\/library$/);
    await bell().click();
    await page.locator('[data-testid="running-task"][data-step="sending"]').getByText(`Sending 100 of ${COUNT}: keep this tab open`).waitFor({ timeout: 30_000 });
    if ((await page.getByTestId("running-task").count()) !== 1) throw new Error("the same upload twice");
    await page.screenshot({ path: `${SP}/tasks-sending.png` });
    await page.keyboard.press("Escape");
    letGo();
    await toast("Files imported").getByText(`${book.name} · ${COUNT} done`).waitFor({ timeout: 60_000 });
    await page.unroute(/\/bulk-upload$/);
  });

  await step("in Oneverse, and on a phone: the backup made there, said on its own page without Open", async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`${ONEVERSE}/settings/backups`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("archive-make").click();
    await toast("Backup ready to download").waitFor({ timeout: 30_000 });
    if (await toast("Backup ready to download").getByRole("button", { name: "Open" }).count()) throw new Error("opens the page one is on");
    await page.screenshot({ path: `${SP}/tasks-phone.png` });
  });

  await step("Settings > Notifications: background tasks in a section of their own", async () => {
    await page.goto(`${ONEVERSE}/settings/notifications`);
    await page.getByText("Background tasks", { exact: true }).first().waitFor();
  });
} finally {
  await browser.close();
  await api(admin, "DELETE", "/admin/stem-separation");
  await demucs.close?.();
}
finish();
