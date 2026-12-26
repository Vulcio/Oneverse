// Transposing in Practice (issue #965): − and + around the key, in view with nothing to open, and any other key a tap
// on it away. A library song's is one's own, kept on the account, the song unchanged; its stems go with it. In a set
// it's for now, until whoever can edit the set gives it to the set. Screenshots go to e2e/.artifacts.
import { chromium } from "playwright";
import { API, SP, WEB, api, finish, settledFiles, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Key");
const reader = await user("Reader");
const content = "{start_of_verse}\n[G]Morning has [C]broken\n[Em]Like the first [D]morning\n{end_of_verse}\n";
const song = await api(me, "POST", "/song-versions", { title: `Keyed ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, timeSignature: "4/4", content, contentFormat: "CHORDPRO" });
const keyless = await api(me, "POST", "/song-versions", { title: `Keyless ${stamp}`, language: "en", artists: ["Band"], content: "[D]Here I [A]am\n", contentFormat: "CHORDPRO" });

/** A second of silence, a stem. */
function wav() {
  const header = Buffer.alloc(44);
  const size = 48000 * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + size, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(48000, 24);
  header.writeUInt32LE(96000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(size, 40);
  return Buffer.concat([header, Buffer.alloc(size)]);
}
for (const part of ["VOCALS", "BASS"]) {
  const form = new FormData();
  form.append("type", "AUDIO");
  form.append("stemPart", part);
  form.append("file", new Blob([wav()], { type: "audio/wav" }), `${part}.wav`);
  await fetch(`${API}/song-versions/${song.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: form });
}
await settledFiles(me, song.id);

const set = await api(me, "POST", "/setlists", { name: `Sunday ${stamp}` });
const { items } = await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
const item = items.find((one) => one.song?.id === song.id);
await api(me, "PATCH", `/setlists/${set.id}/items/${item.id}`, { transposeSteps: 2 });

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await signIn(page, me);

const open = async (path) => {
  await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  await page.goto(`${WEB}${path}`);
  await page.waitForLoadState("networkidle");
};
/** Waits for the key shown, and the chart's first chord in it. */
async function plays(id, key, chord) {
  await page.waitForFunction(([id, key]) => document.querySelector(`[data-testid="${id}-now"]`)?.textContent === key, [id, key], { timeout: 10000 });
  await page.waitForFunction((chord) => [...document.querySelectorAll("[data-chord]")].find((one) => one.offsetParent)?.getAttribute("data-chord") === chord, chord, { timeout: 10000 });
}
const mine = async () => (await api(me, "GET", `/chart-preferences?songVersionId=${song.id}`)).transposeSteps ?? null;
const kept = async (steps) => {
  for (let i = 0; i < 30 && (await mine()) !== steps; i++) await page.waitForTimeout(200);
  if ((await mine()) !== steps) throw new Error(`kept ${await mine()}, not ${steps}`);
};
const stems = (label) => page.locator(`[data-testid="stem-transpose-label"]`, { hasText: label }).waitFor();
async function expandPlayer() {
  await page.getByTestId("stem-player").waitFor();
  const button = page.getByTestId("stem-player").getByRole("button", { name: "Expand the player" });
  if (await button.isVisible()) await button.click();
}

await step("on a phone: −, the key and + in view with nothing to open, big enough to hit", async () => {
  await open(`/library/${song.id}`);
  await plays("practice-key", "G", "G");
  for (const id of ["practice-key-down", "practice-key-up"]) {
    const box = await page.getByTestId(id).boundingBox();
    if (!box || box.width < 44 || box.height < 44 || box.y + box.height > 844) throw new Error(`${id}: ${JSON.stringify(box)}`);
  }
  await page.screenshot({ path: `${SP}/practice-key-phone.png` });
});

await step("+ twice: the chart in A at once, kept for me, the song still in G", async () => {
  const up = page.getByTestId("practice-key-up");
  const before = await up.boundingBox();
  await up.tap();
  await up.tap();
  await plays("practice-key", "A", "A");
  // Still under the finger.
  const after = await up.boundingBox();
  if (Math.abs(after.x - before.x) > 1 || Math.abs(after.y - before.y) > 1) throw new Error(`moved: ${JSON.stringify([before, after])}`);
  await kept(2);
  await page.reload();
  await plays("practice-key", "A", "A");
  if ((await api(me, "GET", `/song-versions/${song.id}`)).documentJson.defaults.key !== "G") throw new Error("the song's key changed");
});

await step("the page doesn't scroll sideways with the way back beside it", async () => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 0) throw new Error(`+${over}px`);
});

await step("left right after a tap: kept all the same", async () => {
  await page.getByTestId("practice-key-up").tap();
  await page.getByTestId("practice-more").tap();
  await page.getByTestId("practice-menu-live").tap();
  await page.getByTestId("live-key").waitFor();
  await kept(3);
});

await page.setViewportSize({ width: 1180, height: 820 });

await step("any key from the list, the stems with it; what's chosen for the stems stays on top", async () => {
  await open(`/library/${song.id}`);
  await page.getByTestId("practice-key-select").selectOption({ label: "E (−3)" });
  await plays("practice-key", "E", "E");
  await expandPlayer();
  await stems("E (−3)");
  await page.getByTestId("stem-player").getByRole("button", { name: "Up a semitone" }).click();
  await stems("F (−2)");
  await page.getByTestId("practice-key-up").click();
  await stems(/^F#\s*\(−1\)$/);
  await plays("practice-key", "F", "F");
  await page.getByTestId("stem-player").getByRole("button", { name: "Down a semitone" }).click();
  await stems("F (−2)");
});

await step("back to the song's key, in one tap", async () => {
  await page.getByTestId("practice-key-reset").click();
  await plays("practice-key", "G", "G");
  await stems(/^G$/);
  await kept(null);
  if (await page.getByTestId("practice-key-reset").count()) throw new Error("still a way back");
});

await step("a song without a key: its chords move all the same", async () => {
  await open(`/library/${keyless.id}`);
  await plays("practice-key", "0", "D");
  await page.getByTestId("practice-key-up").click();
  await plays("practice-key", "+1", "D#");
  await page.getByTestId("practice-key-reset").click();
  await plays("practice-key", "0", "D");
});

await step("in a set: from the set's key, for now, the set unchanged", async () => {
  await open(`/sets/${set.id}/songs/${item.id}`);
  await plays("set-key", "A", "A");
  await page.getByTestId("set-key-up").click();
  await plays("set-key", "B♭", "Bb");
  await page.screenshot({ path: `${SP}/practice-key-set.png` });
  if ((await api(me, "GET", `/setlists/${set.id}`)).items[0].transposeSteps !== 2) throw new Error("the set's key changed");
  await page.reload();
  await plays("set-key", "A", "A");
});

await step("Use in the set: the set's key for everyone", async () => {
  await page.getByTestId("set-key-down").click();
  await page.getByTestId("set-key-down").click();
  await page.getByTestId("set-key-down").click();
  await page.getByTestId("set-key-save").click();
  await page.getByTestId("set-key-save").waitFor({ state: "detached" });
  if ((await api(me, "GET", `/setlists/${set.id}`)).items[0].transposeSteps !== -1) throw new Error("not the set's");
  await page.reload();
  await page.locator('[data-testid="set-key"][data-steps="0"]').waitFor();
});

await step("the API refuses a key out of range, and nobody else's is touched", async () => {
  const answer = await api(me, "PUT", "/chart-preferences", { songVersionId: song.id, arrangementId: null, preferences: { transposeSteps: 40 } }).catch((error) => error);
  if (!String(answer?.message ?? answer).includes("transposeSteps")) throw new Error(JSON.stringify(answer));
  const other = await api(reader, "GET", `/chart-preferences?songVersionId=${song.id}`).catch(() => ({}));
  if (other.transposeSteps) throw new Error(JSON.stringify(other));
});

await step("no page errors", async () => {
  if (errors.length) throw new Error(errors.join("\n"));
});

await browser.close();
finish();
