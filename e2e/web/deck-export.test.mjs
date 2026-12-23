// A deck sent out of Oneverse Slides (issue #721): a PowerPoint brought in (two sections, a hidden slide, a
// picture, a path shape, notes), then "Download as PowerPoint" gives a .pptx with its words, notes, sections,
// hidden slide, picture and drawn shape as PowerPoint's own; "Print or save as PDF" prints a page for each
// slide shown (the hidden one left out), the slide's size; "Download as a Oneverse file" (issue #848) gives
// one that opens as the same slides; no page errors.
import { strFromU8, unzipSync } from "fflate";
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck export");
const deck = await api(maker, "POST", "/decks", { name: `Export ${stamp}` });

const tmp = `/tmp/deck-export-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
pptx.addSection({ title: "Welcome" });
let slide = pptx.addSlide({ sectionTitle: "Welcome" });
slide.background = { color: "1F3A5F" };
slide.addText("Hello again", { x: 1, y: 1, w: 11, h: 1.5, fontSize: 54, bold: true, color: "FFFFFF" });
slide.addNotes("Say it slowly");
slide = pptx.addSlide({ sectionTitle: "Welcome" });
slide.hidden = true;
slide.addText("Only for rehearsals", { x: 1, y: 1, w: 11, h: 1.5, fontSize: 40 });
pptx.addSection({ title: "Teaching" });
slide = pptx.addSlide({ sectionTitle: "Teaching" });
slide.addImage({ data: `image/png;base64,${png}`, x: 1, y: 3, w: 4, h: 3 });
slide.addShape(pptx.ShapeType.star5, { x: 7, y: 2, w: 3, h: 3, fill: { color: "FFCC00" }, shadow: { type: "outer", color: "112233", opacity: 0.5, blur: 6, offset: 4, angle: 90 } });
slide.addText("Three points", { x: 1, y: 1, w: 11, h: 1, fontSize: 40 });
fs.writeFileSync(`${tmp}/talk.pptx`, new Uint8Array(await pptx.write({ outputType: "nodebuffer" })));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // The print dialog can't be answered here: printing is marked, and the page then printed as a PDF.
  await page.addInitScript(() => {
    window.print = () => {
      window.__printed = (window.__printed ?? 0) + 1;
    };
  });

  await step("signed in, a PowerPoint with sections and a hidden slide imported", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-import-file").setInputFiles(`${tmp}/talk.pptx`);
    await page.locator('[data-testid="deck-importing"][data-state="done"]').waitFor({ timeout: 60000 });
    await page.getByTestId("deck-stage").getByText("Hello again").waitFor();
  });

  let files;
  await step("Download as PowerPoint gives its slides as PowerPoint's own", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-pptx").click()]);
    if (download.suggestedFilename() !== `Export ${stamp}.pptx`) throw new Error(download.suggestedFilename());
    files = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
    const slides = Object.keys(files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    if (slides.length !== 3) throw new Error(`${slides.length} slides`);
    const text = (name) => strFromU8(files[name]);
    if (!text("ppt/slides/slide1.xml").includes("Hello again")) throw new Error("slide 1's words");
    if (!text("ppt/slides/slide2.xml").includes('show="0"')) throw new Error("slide 2 not hidden");
    const third = text("ppt/slides/slide3.xml");
    if (!third.includes("Three points") || !third.includes("<p:pic>") || !third.includes("<a:custGeom>")) throw new Error("slide 3's words, picture or drawn shape");
    if (!Object.keys(files).some((name) => name.startsWith("ppt/media/"))) throw new Error("no picture");
    // The star's shadow, kept on the way in and out (issue #846): 6 points soft, 4 down.
    if (!/<a:custGeom>.*?<\/a:ln>\s*<a:effectLst><a:outerShdw blurRad="76200" dist="50800" dir="5400000"[^>]*><a:srgbClr val="112233"><a:alpha val="50000"\/>/s.test(third)) throw new Error(`shadow: ${/<a:effectLst>.*?<\/a:effectLst>/s.exec(third)?.[0]}`);
  });

  await step("…with its notes and its sections", async () => {
    const notes = Object.keys(files).filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name));
    if (!notes.some((name) => strFromU8(files[name]).includes("Say it slowly"))) throw new Error("notes");
    const presentation = strFromU8(files["ppt/presentation.xml"]);
    if (!/<p14:section name="Welcome"[^>]*>.*?<p14:sldId [^>]*\/>.*?<p14:sldId [^>]*\/>.*?<\/p14:section>/s.test(presentation)) throw new Error("Welcome section");
    if (!presentation.includes('<p14:section name="Teaching"')) throw new Error("Teaching section");
  });

  await step("Download as a Oneverse file, opened again as a new presentation, is the same", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-oneverse").click()]);
    if (download.suggestedFilename() !== `Export ${stamp}.oneverse`) throw new Error(download.suggestedFilename());
    await download.saveAs(`${tmp}/Again ${stamp}.oneverse`);
    await page.goto(`${SLIDES}/decks`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("import-file").click();
    await page.getByTestId("new-deck-file").setInputFiles(`${tmp}/Again ${stamp}.oneverse`);
    await page.getByTestId("new-deck-create").click();
    // Shown once imported (issue #876), then edited.
    await page.getByTestId("deck-preview-stage").getByText("Hello again").waitFor({ timeout: 30000 });
    await page.getByTestId("deck-preview-edit").click();
    await page.getByTestId("deck-stage").getByText("Hello again").waitFor();
    const again = (await api(maker, "GET", "/decks")).find((one) => one.name === `Again ${stamp}`);
    const [was, is] = await Promise.all([deck.id, again.id].map((id) => api(maker, "GET", `/decks/${id}`)));
    const plain = ({ document }) => JSON.stringify(document.slides).replace(/"file":"[^"]+"/g, "");
    if (plain(was) !== plain(is) || is.files.length !== is.files.filter((file) => file.kind !== "source").length) throw new Error("not the same slides");
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("deck-stage").getByText("Hello again").waitFor();
  });

  await step("Print or save as PDF prints a page for each slide shown", async () => {
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-print-pdf").click();
    await page.waitForFunction(() => window.__printed === 1, null, { timeout: 15000 });
    if ((await page.getByTestId("deck-print-page").count()) !== 2) throw new Error("pages");
    await page.emulateMedia({ media: "print" });
    // Each slide drawn on its own page, not all stacked on the first.
    const placed = await page.getByTestId("deck-print-page").evaluateAll((pages) =>
      pages.map((one) => {
        const page = one.getBoundingClientRect();
        const slide = one.firstElementChild.getBoundingClientRect();
        return Math.abs(slide.top - page.top) < 2 && Math.abs(slide.height - page.height) < 2 && one.textContent;
      }),
    );
    if (!(String(placed[0]).includes("Hello again") && String(placed[1]).includes("Three points"))) throw new Error(`slides not on their pages: ${JSON.stringify(placed)}`);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    if (pages !== 2) throw new Error(`${pages} PDF pages`);
    const size = pdf.toString("latin1").match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/);
    // 13.33 by 7.5 inches: PowerPoint's wide slide, in points.
    if (!size || Math.abs(Number(size[1]) - 960) > 2 || Math.abs(Number(size[2]) - 540) > 2) throw new Error(`page size ${size?.slice(1)}`);
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();
