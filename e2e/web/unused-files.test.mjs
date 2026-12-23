// Admin > Storage > Unused files (issue #794): looked for by the Worker, shown with their size, and deleted only
// after a second click.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { ONEVERSE, SP, STORAGE_DIR, finish, signIn, sql, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Unused files page admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const bytes = randomBytes(9_000_000);
const key = createHash("sha256").update(bytes).digest("hex");
const file = path.join(STORAGE_DIR, key);
writeFileSync(file, bytes);
const monthAgo = new Date(Date.now() - 30 * 86_400_000);
utimesSync(file, monthAgo, monthAgo);

const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, admin);
const card = page.getByTestId("unused-files");

await step("looking shows what nothing uses, and deletes nothing", async () => {
  await page.goto(`${ONEVERSE}/admin/storage`);
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: /^Look/ }).click();
  await card.getByTestId("unused-files-largest").getByText(key).waitFor();
  await card.getByText(/\d+ unused, .+ in all, of \d+ files checked/).waitFor();
  await card.getByText("Another Oneverse server keeping its files in the same bucket?").waitFor();
  if (!existsSync(file)) throw new Error("Deleted by looking");
  await card.screenshot({ path: `${SP}/unused-files.png` });
});

await step("nor does the first click on Delete, or Cancel", async () => {
  await card.getByRole("button", { name: "Delete these files" }).click();
  await card.getByRole("button", { name: "Cancel" }).click();
  await card.getByRole("button", { name: "Delete these files" }).waitFor();
  if (!existsSync(file)) throw new Error("Deleted");
});

await step("confirmed: deleted, and how much it freed", async () => {
  await card.getByRole("button", { name: "Delete these files" }).click();
  await card.getByRole("button", { name: "Delete them for good" }).click();
  await card.getByText(/\d+ files? deleted, .+ freed\./).waitFor();
  if (existsSync(file)) throw new Error("Still there");
});

await browser.close();
finish();
