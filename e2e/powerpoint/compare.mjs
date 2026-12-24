// How close imported PowerPoints come to the originals (issue #923): imports
// every .pptx, .ppt and .odp of a folder with the API's own code, draws the
// slides as screens do, and scores each against a picture of the original.
// Needs LibreOffice (soffice) and poppler (pdftoppm), but no running stack.
//
//   node e2e/powerpoint/compare.mjs ~/samples --save    # before a change: keep how it is now
//   node e2e/powerpoint/compare.mjs ~/samples           # after it: what came closer, what went further
//   node e2e/powerpoint/compare.mjs ~/samples table     # only the files with "table" in their name
//
// The original is the PDF of the same name beside the file (Talk.pptx,
// Talk.pdf), as PowerPoint exports it: the best there is. Without one,
// LibreOffice draws it. The rest goes in the folder's `.compare`, with the
// pictures side by side in `report.html`. The samples are other people's
// files: never put them in the repository.
import { execFile, fork, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";
import sharp from "sharp";

const REPO = path.resolve(import.meta.dirname, "../..");
const TYPES = { ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".ppt": "application/vnd.ms-powerpoint", ".odp": "application/vnd.oasis.opendocument.presentation" };
const typeOf = (name) => TYPES[path.extname(name).toLowerCase()];
/** How wide the pictures compared are. */
const WIDTH = 480;
/** A pixel is off when one of its colours is this far from the original's (of 255), both blurred a little: letters a hair apart aren't. */
const OFF = 40;
/** A file or slide changed when its share of pixels off did by this many points. */
const CHANGED = 0.05;
/** Slides drawn at once: a page of every slide of a long deck takes too much memory. */
const AT_ONCE = 6;

/** A process of its own that imports the files it's told, one at a time: reading a big one would hold up everything else. */
async function importing(out) {
  // The API's reflect-metadata, which its classes need before they load.
  const api = path.join(REPO, "apps/api");
  createRequire(path.join(api, "package.json"))("reflect-metadata");
  const { DecksProcessor } = await import(pathToFileURL(path.join(api, "dist/decks/decks.processor.js")));
  const processor = new DecksProcessor({}, {}, {}, {});
  process.on("message", async ({ folder, name }) => {
    const made = { files: [], slides: [], fonts: [], sections: [], layouts: [], theme: null, page: null, added: null, loose: [] };
    const files = new Map();
    // Kept as the API's storage does, by its content.
    const keep = async (data, type, _name, _width, _height, kind = "picture") => {
      const id = createHash("sha256").update(data).digest("hex").slice(0, 24);
      if (!files.has(id)) writeFileSync(path.join(out, id), data);
      files.set(id, { id, url: `/files/${id}`, kind, type });
      return id;
    };
    try {
      await processor.fromPptx(new Uint8Array(readFileSync(path.join(folder, name))), typeOf(name), name, null, 500, made, keep, async () => {});
      process.send({ deck: { size: made.page, slides: made.slides, fonts: made.fonts, layouts: made.layouts, theme: made.theme, sections: made.sections }, files: [...files.values()] });
    } catch (error) {
      process.send({ error: String(error?.message ?? error) });
    }
  });
  process.on("disconnect", () => process.exit());
  process.send("ready");
}

async function main() {
  const [folderGiven, only = "", ...extra] = process.argv.slice(2).filter((arg) => arg !== "--save");
  const save = process.argv.includes("--save");
  if (!folderGiven || extra.length || only.startsWith("--") || !existsSync(folderGiven)) stop("Usage: node e2e/powerpoint/compare.mjs <folder of samples> [part of a file's name] [--save]");
  const folder = path.resolve(folderGiven);
  const names = readdirSync(folder).filter((name) => typeOf(name) && name.toLowerCase().includes(only.toLowerCase())).sort();
  if (!names.length) stop(`No .pptx, .ppt or .odp ${only ? `with "${only}" in its name ` : ""}in ${folder}`);
  if (spawnSync("pdftoppm", ["-v"]).error) stop("This needs pdftoppm (the poppler-utils package)");
  // Only what the import and the slides are made of: a package that hasn't changed isn't built again.
  for (const args of [["exec", "vp", "run", "--filter", "@oneverse/api...", "build"], ["--filter", "@oneverse/slides", "build:compare"]]) {
    const built = spawnSync("pnpm", args, { cwd: REPO, encoding: "utf8" });
    if (built.status !== 0) stop(`${built.stdout}${built.stderr}\npnpm ${args.join(" ")} failed`);
  }

  const browser = await chromium.launch();

  const work = path.join(folder, ".compare");
  const at = (...parts) => path.join(work, ...parts);
  mkdirSync(at("original"), { recursive: true });
  mkdirSync(at("before"), { recursive: true });
  // Only the last run's: what a file no longer draws mustn't look as if it did.
  rmSync(at("now"), { recursive: true, force: true });
  const temp = mkdtempSync(path.join(tmpdir(), "compare-"));
  mkdirSync(path.join(temp, "files"));
  const before = existsSync(at("before.json")) ? JSON.parse(readFileSync(at("before.json"), "utf8")) : {};

  const server = createServer((request, response) => {
    const address = new URL(request.url, "http://localhost").pathname;
    const file = address.startsWith("/files/") ? path.join(temp, "files", path.basename(address)) : path.join(REPO, "apps/slides/dist/compare", address);
    if (!existsSync(file)) return void response.writeHead(404).end();
    const data = readFileSync(file);
    const known = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" }[path.extname(file)];
    // A picture shows whatever type it's sent with, except an SVG.
    response.writeHead(200, { "content-type": known ?? (data[0] === 0x3c ? "image/svg+xml" : "application/octet-stream") }).end(data);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  const now = {};
  const waiting = [...names];
  let done = 0;
  const worker = async (index) => {
    const importer = fork(fileURLToPath(import.meta.url), { env: { ...process.env, COMPARE_IMPORTS: path.join(temp, "files") }, stdio: ["ignore", "ignore", "inherit", "ipc"] });
    await answerOf(importer, "Starting an import");
    const page = await browser.newPage({ viewport: { width: 960, height: 800 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/compare.html`);
    await page.waitForFunction(() => window.showSlides);
    for (let name; (name = waiting.shift()); ) {
      const [originals, read] = await Promise.all([originalOf(folder, name, at("original", name), path.join(temp, `office-${index}`)), importedBy(importer, folder, name)]);
      now[name] = read.error ? { error: read.error } : { by: originals.by, slides: await drawn(page, read, originals, at("now", name), at("before", name)) };
      done++;
      if (process.stdout.isTTY) process.stdout.write(`\r${done} of ${names.length} files`);
    }
    importer.disconnect();
  };
  try {
    await Promise.all(Array.from({ length: Math.min(4, availableParallelism(), names.length) }, (_, index) => worker(index)));
  } finally {
    await browser.close();
    server.close();
    rmSync(temp, { recursive: true, force: true });
  }
  console.log("\n");

  writeFileSync(at("report.html"), report(names, before, now));
  const lost = tell(names, before, now);
  if (save) {
    for (const name of names) {
      rmSync(at("before", name), { recursive: true, force: true });
      if (existsSync(at("now", name))) cpSync(at("now", name), at("before", name), { recursive: true });
    }
    writeFileSync(at("before.json"), JSON.stringify({ ...before, ...Object.fromEntries(names.map((name) => [name, { read: !now[name].error }])) }));
    console.log("\nKept: the next run is compared with this one.");
  }
  console.log(`\nSide by side: ${at("report.html")}`);
  if (lost) process.exitCode = 1;
}

function stop(why) {
  console.error(why);
  process.exit(1);
}

/** What a file imports as, or why it doesn't. */
function importedBy(importer, folder, name) {
  const answer = answerOf(importer, `Importing ${name}`);
  importer.send({ folder, name });
  return answer;
}

/** The next thing an importing process says. */
function answerOf(importer, doing) {
  return new Promise((resolve, reject) => {
    const died = (code) => reject(new Error(`${doing} ended its process (${code})`));
    importer.once("exit", died);
    importer.once("message", (answer) => {
      importer.off("exit", died);
      resolve(answer);
    });
  });
}

/** Pictures of the original's pages, in order, and who drew them. Made once, and again when its file changes. */
async function originalOf(folder, name, into, profile) {
  const beside = [`${path.basename(name, path.extname(name))}.pdf`, `${name}.pdf`].map((pdf) => path.join(folder, pdf)).find((pdf) => existsSync(pdf));
  const source = beside ?? path.join(folder, name);
  const { size, mtimeMs } = statSync(source);
  const made = { by: beside ? "PowerPoint" : "LibreOffice", size, mtimeMs };
  const stamp = path.join(into, "made.json");
  if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== JSON.stringify(made)) {
    rmSync(into, { recursive: true, force: true });
    mkdirSync(into, { recursive: true });
    const run = promisify(execFile);
    try {
      if (!beside) await run("soffice", [`-env:UserInstallation=${pathToFileURL(profile)}`, "--headless", "--convert-to", "pdf", "--outdir", into, source], { timeout: 180_000 });
      const pdf = beside ?? readdirSync(into).map((file) => path.join(into, file)).find((file) => file.endsWith(".pdf"));
      if (pdf) await run("pdftoppm", ["-png", "-scale-to-x", String(WIDTH), "-scale-to-y", "-1", pdf, path.join(into, "page")]);
      if (pdf && !beside) rmSync(pdf);
      // Named by their number alone: pdftoppm pads it by how many there are.
      for (const file of readdirSync(into)) renameSync(path.join(into, file), path.join(into, `${Number(/(\d+)\.png$/.exec(file)[1])}.png`));
    } catch (error) {
      if (error.code === "ENOENT") throw new Error("This needs LibreOffice (soffice), or a PDF beside each file", { cause: error });
      // One LibreOffice can't open: imported and drawn all the same, with nothing to score it against.
    }
    writeFileSync(stamp, JSON.stringify(made));
  }
  return { by: made.by, folder: into, pages: readdirSync(into).filter((file) => file.endsWith(".png")).length };
}

/**
 * Draws a deck's slides, and scores each: the share of its pixels that are off, in %, or null without an original.
 * The picture kept before is scored here too, so both are held against the same original, whoever drew it since.
 */
async function drawn(page, { deck, files }, originals, into, kept) {
  mkdirSync(into, { recursive: true });
  // A PDF leaves hidden slides out, unless it was asked for them.
  const shown = deck.slides.flatMap((slide, index) => (slide.hidden ? [] : [index]));
  const order = originals.pages === deck.slides.length ? deck.slides.map((_, index) => index) : originals.pages === shown.length ? shown : [];
  const slides = [];
  for (let from = 0; from < deck.slides.length; from += AT_ONCE) {
    await page.evaluate(([one, its, first, last]) => window.showSlides(one, its, first, last), [deck, files, from, from + AT_ONCE]);
    for (const element of await page.$$("[data-slide]")) {
      const index = Number(await element.getAttribute("data-slide"));
      const picture = await sharp(await element.screenshot()).resize({ width: WIDTH }).png().toBuffer();
      writeFileSync(path.join(into, `${index + 1}.png`), picture);
      const at = order.indexOf(index);
      if (at < 0) {
        slides[index] = { off: null, was: null };
        continue;
      }
      const original = path.join(originals.folder, `${at + 1}.png`);
      const last = path.join(kept, `${index + 1}.png`);
      slides[index] = { page: at + 1, off: await offBetween(original, picture), was: existsSync(last) ? await offBetween(original, last) : null };
    }
  }
  return slides;
}

async function offBetween(original, picture) {
  const { data: a, info } = await sharp(original).removeAlpha().blur(1).raw().toBuffer({ resolveWithObject: true });
  const resized = await sharp(picture).resize(info.width, info.height, { fit: "fill" }).png().toBuffer();
  const b = await sharp(resized).removeAlpha().blur(1).raw().toBuffer();
  let off = 0;
  for (let at = 0; at < a.length; at += info.channels) {
    if (Math.abs(a[at] - b[at]) > OFF || Math.abs(a[at + 1] - b[at + 1]) > OFF || Math.abs(a[at + 2] - b[at + 2]) > OFF) off++;
  }
  return Math.round((off / (info.width * info.height)) * 10_000) / 100;
}

function mean(numbers) {
  return numbers.length ? numbers.reduce((sum, one) => sum + one, 0) / numbers.length : null;
}
/** A file's slides that have a score. */
function pairsOf(name, now) {
  return (now[name].slides ?? []).flatMap((slide, index) => (slide.off === null ? [] : [{ name, index, page: slide.page, now: slide.off, was: slide.was }]));
}
function byFile(names, before, now) {
  return names.map((name) => {
    const pairs = pairsOf(name, now);
    const both = pairs.filter((pair) => pair.was !== null);
    const change = both.length ? mean(both.map((pair) => pair.now)) - mean(both.map((pair) => pair.was)) : null;
    return { name, slides: pairs.length, was: mean(both.map((pair) => pair.was)), now: mean(pairs.map((pair) => pair.now)), change, by: now[name].by, error: now[name].error, lost: Boolean(now[name].error && before[name]?.read) };
  });
}
const points = (number) => (number === null ? "-" : `${number.toFixed(2)}%`);
const signed = (number) => `${number > 0 ? "+" : ""}${number.toFixed(2)}`;

/** Sums it up in the terminal; answers whether a file that opened before no longer does. */
function tell(names, before, now) {
  const files = byFile(names, before, now);
  const pairs = names.flatMap((name) => pairsOf(name, now));
  const both = pairs.filter((pair) => pair.was !== null);
  const ours = files.filter((file) => file.by === "PowerPoint").length;
  console.log(`${pairs.length} slides of ${files.filter((file) => file.slides).length} files scored, ${ours} files against PowerPoint's own PDF: ${points(mean(pairs.map((pair) => pair.now)))} of the pixels are off.`);
  const unread = files.filter((file) => file.error);
  if (unread.length) console.log(`\nNot read:\n${unread.map((file) => `  ${file.name}: ${file.error}${file.lost ? "  (IT WAS BEFORE)" : ""}`).join("\n")}`);
  const unscored = files.filter((file) => !file.error && !file.slides);
  if (unscored.length) console.log(`\nRead but not scored (no original, or not as many pages as slides):\n${unscored.map((file) => `  ${file.name}`).join("\n")}`);
  if (!both.length) {
    console.log("\nNothing kept to compare with: run it with --save before a change.");
    return false;
  }
  const changed = files.filter((file) => file.change !== null && Math.abs(file.change) > CHANGED).sort((a, b) => b.change - a.change);
  console.log(`\nAgainst what was kept: ${points(mean(both.map((pair) => pair.was)))} before, ${points(mean(both.map((pair) => pair.now)))} now, over the same ${both.length} slides.`);
  for (const [title, some] of [["Further from the original", changed.filter((file) => file.change > 0)], ["Closer to it", changed.filter((file) => file.change < 0).reverse()]]) {
    console.log(`\n${title}: ${some.length} files`);
    for (const file of some.slice(0, 20)) console.log(`  ${signed(file.change).padStart(7)}  ${file.name} (${file.slides} slides)`);
  }
  return files.some((file) => file.lost);
}

/** The pictures side by side: the slides that changed most first, then those furthest from the original. */
function report(names, before, now) {
  const safe = (text) => String(text).replace(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`);
  const picture = (kind, name, number) => (number ? `<img loading="lazy" alt="" src="${encodeURI(kind)}/${encodeURIComponent(name)}/${number}.png">` : "<i>nothing kept</i>");
  const pairs = names.flatMap((name) => pairsOf(name, now));
  const changeOf = (pair) => (pair.was === null ? 0 : pair.now - pair.was);
  const rows = (some) =>
    some
      .map((pair) => `<tr><th colspan="3">${safe(pair.name)}, slide ${pair.index + 1}: ${pair.was === null ? "" : `${points(pair.was)}, now `}${points(pair.now)}</th></tr><tr><td>${picture("original", pair.name, pair.page)}</td><td>${picture("before", pair.name, pair.was === null ? 0 : pair.index + 1)}</td><td>${picture("now", pair.name, pair.index + 1)}</td></tr>`)
      .join("");
  const section = (title, some) => `<h2>${title} (${some.length})</h2>${some.length ? `<table class="slides"><tr><th>Original</th><th>Before</th><th>Now</th></tr>${rows(some)}</table>` : ""}`;
  const further = pairs.filter((pair) => changeOf(pair) > CHANGED).sort((a, b) => changeOf(b) - changeOf(a));
  const closer = pairs.filter((pair) => changeOf(pair) < -CHANGED).sort((a, b) => changeOf(a) - changeOf(b));
  const furthest = [...pairs].sort((a, b) => b.now - a.now);
  const files = byFile(names, before, now)
    .map((file) => `<tr><td>${safe(file.name)}</td><td>${file.error ? safe(file.error) : `${file.slides} slides, ${file.by}`}</td><td>${points(file.was)}</td><td>${points(file.now)}</td><td>${file.change === null ? "" : signed(file.change)}</td></tr>`)
    .join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Imported PowerPoints</title>
<style>body{font:15px system-ui;margin:2rem;color:#222;background:#eee}img{width:100%;display:block;border:1px solid #bbb}table{border-collapse:collapse}.slides{width:100%;table-layout:fixed}td,th{padding:.25rem .5rem;text-align:left;vertical-align:top}</style>
<h1>Imported PowerPoints beside the originals</h1>
${section("Further from the original than before", further.slice(0, 60))}
${section("Closer to it than before", closer.slice(0, 60))}
${section("Furthest from the original", furthest.slice(0, 60))}
<h2>Every file</h2><table><tr><th>File</th><th></th><th>Before</th><th>Now</th><th>Change</th></tr>${files}</table></html>`;
}

if (process.env.COMPARE_IMPORTS) await importing(process.env.COMPARE_IMPORTS);
else await main();
