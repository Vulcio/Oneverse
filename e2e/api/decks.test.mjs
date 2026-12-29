// Decks of slides (Oneverse Slides, issue #646): a person's own, a team's or an organisation's, seen by
// its members and changed by its admins; every save checked against the revision it was edited from and
// kept in its history; pictures at signed addresses, counted in storage; a PDF made into slides by the
// Worker, one per page with its words; a deck in a set shown to everyone who opens the set, and cut into
// slides by Live's cues.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { PDFDocument, StandardFonts } from "@pdfme/pdf-lib";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import PptxGenJS from "pptxgenjs";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { noticesOdp } from "../lib/odp.mjs";
import { radarsAsSurfaces } from "../lib/pptx-charts.mjs";
import { embedFonts, eot } from "../lib/pptx-fonts.mjs";

const admin = await user("Decks global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const lead = await user("Decks lead");
const member = await user("Decks member");
const stranger = await user("Decks stranger");
const team = await api(lead, "POST", "/teams", { name: `Deck team ${stamp}` });
const link = await api(lead, "POST", `/teams/${team.id}/invite-links`, { role: "MEMBER" });
await api(member, "POST", `/teams/join/${link.token}`);
const org = await api(lead, "POST", "/organizations", { name: `Deck church ${stamp}` });

const upload = async (who, path, blob, filename) => {
  const form = new FormData();
  form.append("file", blob, filename);
  const res = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};
const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")], { type: "image/png" });
const textBox = (id, text, y) => ({ id, kind: "text", x: 100, y, w: 1720, h: 200, paragraphs: [{ runs: [{ text }] }] });

// --- making them
let r = await call(lead, "POST", "/decks", { name: `Announcements ${stamp}` });
const mine = r.body;
check("one's own deck: empty, 1920×1080, revision 0", r.status === 201 && mine.ownerScope === "USER" && mine.document.$schema === "deck-document/v1" && mine.document.slides.length === 0 && mine.document.size.width === 1920 && mine.document.revision === 0 && mine.canEdit, JSON.stringify(r.body));
r = await call(member, "POST", "/decks", { name: "Not mine", teamId: team.id });
check("only a team's admins make its decks", r.status === 403, String(r.status));
r = await call(lead, "POST", "/decks", { name: `Youth night ${stamp}`, teamId: team.id });
const teams = r.body;
check("a team's deck, by its admin", r.status === 201 && teams.ownerScope === "TEAM" && teams.ownerName === team.name, JSON.stringify(r.body));
r = await call(stranger, "POST", "/decks", { name: "Nope", organizationId: org.id });
check("an organisation's deck is its admins' to make", r.status === 403, String(r.status));
r = await call(lead, "POST", "/decks", { name: `Church ${stamp}`, organizationId: org.id });
check("…as its admin", r.status === 201 && r.body.ownerScope === "ORGANIZATION", JSON.stringify(r.body));
const orgDeck = r.body;
r = await call(lead, "POST", "/decks", { name: "Both", teamId: team.id, organizationId: org.id });
check("a team's or an organisation's, not both", r.status === 400, JSON.stringify(r.body));

// --- saving
const slide = { id: "sld_welcome", name: "Welcome", background: { color: "brand:primary" }, elements: [textBox("el_body", "Coffee after the service", 600), textBox("el_title", "Welcome", 100)], notes: "Smile" };
r = await call(lead, "PATCH", `/decks/${teams.id}`, { document: { ...teams.document, slides: [slide] } });
check("a slide saved: the revision goes up, defaults filled in", r.status === 200 && r.body.document.revision === 1 && r.body.document.slides[0].hidden === false && r.body.document.slides[0].elements[0].size === 48, JSON.stringify(r.body.document));
r = await call(lead, "PATCH", `/decks/${teams.id}`, { document: { ...teams.document, slides: [] } });
check("a save from an older revision is refused: someone saved since", r.status === 409 && r.body.code === "DECK_CHANGED", JSON.stringify(r.body));
r = await call(lead, "PATCH", `/decks/${teams.id}`, { document: { $schema: "deck-document/v1", revision: 1, slides: [slide, slide] } });
check("a slide's id twice is refused", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "PATCH", `/decks/${teams.id}`, { document: { $schema: "deck-document/v1", revision: 1, slides: [{ id: "sld_x", background: { color: "red" } }] } });
check("…a colour that isn't one too", r.status === 400 && r.body.message.some((m) => m.includes("#rrggbb")), JSON.stringify(r.body));
r = await call(lead, "PATCH", `/decks/${teams.id}`, { document: { $schema: "deck-document/v1", revision: 1, slides: [{ id: "sld_x", background: { color: "#000000", file: "someone-elses", kind: "picture" } }] } });
check("…and a file that isn't the deck's", r.status === 400, JSON.stringify(r.body));
const video = { id: "el_video", kind: "youtube", x: 480, y: 270, w: 960, h: 540, video: "dQw4w9WgXcQ", start: 42 };
r = await call(lead, "PATCH", `/decks/${teams.id}`, { document: { $schema: "deck-document/v1", revision: 1, slides: [{ ...slide, elements: [...slide.elements, { ...video, video: "<script>" }] }] } });
check("a YouTube video that isn't one's ID is refused (issue #688)", r.status === 400 && r.body.message.some((m) => m.includes("YouTube")), JSON.stringify(r.body));
r = await call(member, "PATCH", `/decks/${teams.id}`, { name: "Mine now" });
check("a member can't change the team's deck", r.status === 403, String(r.status));
r = await call(lead, "PATCH", `/decks/${teams.id}`, { name: `Youth night (Dec) ${stamp}` });
check("its name changed on its own, the revision kept", r.status === 200 && r.body.name.startsWith("Youth night (Dec)") && r.body.document.revision === 1, JSON.stringify(r.body.name));

// --- who sees them
let seen = await api(member, "GET", "/decks");
check("a member sees the team's decks, read-only, with the first slide for its card", seen.some((one) => one.id === teams.id && !one.canEdit && one.slides === 1 && one.firstSlide?.id === "sld_welcome") && !seen.some((one) => one.id === mine.id), JSON.stringify(seen.map((one) => [one.name, one.canEdit])));
// Its card is the first slide shown (issue #799): a hidden one is counted, not shown.
const hiddenFirst = await api(lead, "POST", "/decks", { name: `Hidden first ${stamp}`, teamId: team.id });
await call(lead, "PATCH", `/decks/${hiddenFirst.id}`, { document: { ...hiddenFirst.document, slides: [{ id: "sld_hidden", hidden: true }, { ...slide, id: "sld_shown" }] } });
const empty = await api(lead, "POST", "/decks", { name: `No slides ${stamp}`, teamId: team.id });
const listed = await api(member, "GET", `/decks?teamId=${team.id}`);
const card = listed.find((one) => one.id === hiddenFirst.id);
check("a deck's card skips a hidden slide", card?.slides === 2 && card.firstSlide?.id === "sld_shown" && card.firstSlide.elements.length === 2 && card.size.width === 1920, JSON.stringify(card));
check("…and a deck without slides has none", listed.some((one) => one.id === empty.id && one.slides === 0 && one.firstSlide === null && one.firstSlideFiles.length === 0));
for (const one of [hiddenFirst, empty]) await call(lead, "DELETE", `/decks/${one.id}`);
check("…and opens one", (await call(member, "GET", `/decks/${teams.id}`)).status === 200);
check("someone else sees none of them", (await api(stranger, "GET", "/decks")).length === 0);
check("…nor one by its id", (await call(stranger, "GET", `/decks/${teams.id}`)).status === 404);
check("…nor an organisation's they're not in", (await call(stranger, "GET", `/decks/${orgDeck.id}`)).status === 404);
seen = await api(lead, "GET", `/decks?teamId=${team.id}`);
check("one owner's only", seen.length === 1 && seen[0].id === teams.id, JSON.stringify(seen.map((one) => one.name)));

// --- files
r = await upload(lead, `/decks/${teams.id}/files?kind=picture`, png, "photo.png");
const photo = r.body;
check("a picture added, its size read, at a signed address", r.status === 201 && photo.width === 1 && photo.height === 1 && photo.url.includes("signature="), JSON.stringify(r.body));
check("…which serves it", (await fetch(photo.url)).status === 200);
check("…and not without its signature", (await fetch(photo.url.replace(/signature=[^&]+/, "signature=x"))).status === 403);
r = await upload(lead, `/decks/${teams.id}/files?kind=picture`, new Blob(["<svg/>"], { type: "image/svg+xml" }), "logo.svg");
check("a file that isn't a picture is refused", r.status === 400, JSON.stringify(r.body));
r = await upload(member, `/decks/${teams.id}/files?kind=picture`, png, "photo.png");
check("…and a member's upload", r.status === 403, String(r.status));
check("the team's deck's file counts in its storage pool, not its uploader's", (await api(lead, "GET", "/users/me/storage")).usedBytes === 0);
const pictured = { ...slide, background: { color: "#000000", file: photo.id, kind: "picture", fit: "cover" } };
r = await call(lead, "PATCH", `/decks/${teams.id}`, { document: { $schema: "deck-document/v1", revision: 1, slides: [pictured, { id: "sld_hidden", hidden: true }] } });
check("a slide showing it saved", r.status === 200 && r.body.document.revision === 2, JSON.stringify(r.body));
r = await call(lead, "DELETE", `/decks/${teams.id}/files/${photo.id}`);
check("a file a slide shows can't be removed", r.status === 409, JSON.stringify(r.body));

// --- history
const history = await api(member, "GET", `/decks/${teams.id}/history`);
check("its saves, newest first, as it is now ahead of them", history.length === 2 && history[0].current && history[0].revision === 2 && !history[1].current && history[1].revision === 0 && history[0].savedBy?.id === lead.id, JSON.stringify(history));
r = await call(lead, "POST", `/decks/${teams.id}/history/${history[1].id}/restore`);
check("an older save brought back as a new one", r.status === 201 && r.body.document.revision === 3 && r.body.document.slides.length === 0, JSON.stringify(r.body.document));
r = await call(lead, "POST", `/decks/${teams.id}/history/${(await api(lead, "GET", `/decks/${teams.id}/history`))[1].id}/restore`);
check("…and the one before it again", r.status === 201 && r.body.document.revision === 4 && r.body.document.slides.length === 2, JSON.stringify(r.body.document));

// --- a PDF made into slides
const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
for (const words of ["Christmas offering", "Food bank drive"]) {
  const page = pdf.addPage([800, 450]);
  page.drawText(words, { x: 50, y: 220, size: 36, font });
}
const pdfBytes = new Blob([await pdf.save()], { type: "application/pdf" });
r = await upload(lead, `/decks/${mine.id}/import`, new Blob(["not a pdf"], { type: "application/pdf" }), "fake.pdf");
check("a file that isn't a PDF isn't made into slides", r.status === 400, JSON.stringify(r.body));
r = await upload(lead, `/decks/${mine.id}/import`, pdfBytes, "Notices.pdf");
check("a PDF taken, the deck says it's being made", r.status === 201 && ["waiting", "working"].includes(r.body.importing?.state), JSON.stringify(r.body));
r = await upload(lead, `/decks/${mine.id}/import`, pdfBytes, "Notices.pdf");
check("…one at a time", r.status === 409 || r.body?.importing === null, JSON.stringify(r.body));
let imported = null;
for (let tries = 0; tries < 120 && !imported; tries++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const deck = await api(lead, "GET", `/decks/${mine.id}`);
  if (deck.importing?.state === "failed" || deck.importing?.state === "done") imported = deck;
}
const slides = imported?.document.slides ?? [];
check("each page a slide showing it whole, with its words and where it came from", slides.length === 2 && slides[0].background.kind === "picture" && slides[0].background.fit === "contain" && slides[0].words.includes("Christmas offering") && slides[1].source?.page === 2 && slides[1].source?.name === "Notices.pdf", JSON.stringify(imported));
check("…the empty deck took the pages' shape", imported?.document.size.height === 1080, JSON.stringify(imported?.document.size));
check("…and the deck says it's done, and how many came in", imported?.importing?.state === "done" && imported.importing.done === 2 && !imported.importing.leftOut, JSON.stringify(imported?.importing));
r = await call(stranger, "DELETE", `/decks/${mine.id}/import`);
check("…which only its editors close", r.status === 403 || r.status === 404, String(r.status));
r = await call(lead, "DELETE", `/decks/${mine.id}/import`);
check("…closed, it's gone", r.status === 204 && (await api(lead, "GET", `/decks/${mine.id}`)).importing === null, String(r.status));
const pagePicture = imported?.files.find((file) => file.id === slides[0]?.background.file);
check("…counted in its owner's storage", (await api(lead, "GET", "/users/me/storage")).usedBytes > 0);
check("…its pictures drawn as JPEGs, served", pagePicture?.mimeType === "image/jpeg" && pagePicture.width === 1920 && (await fetch(pagePicture.url)).headers.get("content-type") === "image/jpeg", JSON.stringify(pagePicture));

// --- a PowerPoint made into editable slides (issue #647)
const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
let one = pptx.addSlide();
one.background = { color: "1F3A5F" };
one.addText("Welcome home", { x: 1, y: 1, w: 11.33, h: 1.5, fontSize: 54, bold: true, color: "FFFFFF", align: "center", fontFace: "Georgia" });
one.addText([{ text: "First point", options: { bullet: true } }, { text: "Second point", options: { bullet: true } }], { x: 1, y: 3, w: 6, h: 2, fontSize: 24, color: "FFCC00" });
one.addNotes("Greet the visitors");
one = pptx.addSlide();
one.addShape(pptx.ShapeType.rect, { x: 7, y: 1, w: 3, h: 2, fill: { color: "FF0000" } });
one.addImage({ data: `image/png;base64,${Buffer.from(await png.arrayBuffer()).toString("base64")}`, x: 1, y: 4, w: 4, h: 2 });
one.addTable([[{ text: "Time" }, { text: "What" }], [{ text: "10:00" }, { text: "Service" }]], { x: 1, y: 6, w: 4 });
one.addShape(pptx.ShapeType.line, { x: 7, y: 4, w: 3, h: 0, line: { color: "000000", width: 2, endArrowType: "triangle" } });
// A YouTube video put in as PowerPoint's Insert > Online Video does (issue #688).
one.addMedia({ type: "online", link: "https://www.youtube.com/embed/dQw4w9WgXcQ?start=30", x: 9, y: 0.5, w: 3.2, h: 1.8 });
// A video and a sound the PowerPoint holds (issue #722): the video plays silent, the sound over and over (their timing, below).
const clipBytes = Buffer.from(`\0\0\0\x18ftypmp42 a video ${stamp}`);
const bellBytes = Buffer.from(`ID3 a sound ${stamp}`);
one.addMedia({ type: "video", data: `video/mp4;base64,${clipBytes.toString("base64")}`, x: 5, y: 4, w: 2, h: 1.125, objectName: "Clip" });
one.addMedia({ type: "audio", data: `audio/mp3;base64,${bellBytes.toString("base64")}`, x: 12, y: 6.5, w: 0.5, h: 0.5, objectName: "Bell" });
// A column chart, drawn as shapes and words; a surface chart, which isn't (left out and counted).
one.addChart(pptx.ChartType.bar, [{ name: "Gifts", labels: ["Jan", "Feb"], values: [3, 5] }], { x: 0.5, y: 0.5, w: 4, h: 3 });
one.addChart(pptx.ChartType.radar, [{ name: "Gifts", labels: ["Jan", "Feb", "Mar"], values: [3, 5, 4] }], { x: 7, y: 5, w: 3, h: 2 });
// Its first slide given what PowerPoint writes for animations and a transition (issue #652): the title flies in
// from the left on a click, the list comes in a point a click, and the slide pushes in from the bottom.
const files = unzipSync(new Uint8Array(await pptx.write({ outputType: "nodebuffer" })));
radarsAsSurfaces(files);
const first = strFromU8(files["ppt/slides/slide1.xml"]);
const idOf = (words) => new RegExp(`<p:cNvPr id="(\\d+)"[^>]*>(?:(?!<p:cNvPr).)*?${words}`, "s").exec(first)?.[1];
const effectXml = (id, spid, preset, subtype, paragraph) => {
  const target = `<p:tgtEl><p:spTgt spid="${spid}">${paragraph === undefined ? "" : `<p:txEl><p:pRg st="${paragraph}" end="${paragraph}"/></p:txEl>`}</p:spTgt></p:tgtEl>`;
  return `<p:par><p:cTn id="${id}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${id + 1}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${id + 2}" presetID="${preset}" presetClass="entr" presetSubtype="${subtype}" fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="${id + 3}" dur="1" fill="hold"/>${target}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${id + 4}" dur="750" fill="hold"/>${target}<p:attrNameLst><p:attrName>ppt_x</p:attrName></p:attrNameLst></p:cBhvr></p:anim></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
};
const titleId = idOf("Welcome home");
const listId = idOf("First point");
const timingXml = `<p:transition spd="med"><p:push dir="u"/></p:transition><p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${effectXml(10, titleId, 2, 8)}${effectXml(20, listId, 2, 4, 0)}${effectXml(30, listId, 2, 4, 1)}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst><p:bldP spid="${listId}" grpId="0" build="p"/></p:bldLst></p:timing>`;
files["ppt/slides/slide1.xml"] = strToU8(first.replace("</p:clrMapOvr>", `</p:clrMapOvr>${timingXml}`));
// The second slide's red box and background given gradients (issue #652's scoring): red to half see-through blue left to
// right, and a background from dark at the top to light at the bottom.
const gradientXml = (stops, angle) => `<a:gradFill><a:gsLst>${stops.map(([at, color, alpha]) => `<a:gs pos="${at * 1000}"><a:srgbClr val="${color}">${alpha === undefined ? "" : `<a:alpha val="${alpha * 1000}"/>`}</a:srgbClr></a:gs>`).join("")}</a:gsLst><a:lin ang="${angle * 60000}" scaled="0"/></a:gradFill>`;
files["ppt/slides/slide2.xml"] = strToU8(
  strFromU8(files["ppt/slides/slide2.xml"])
    .replace('<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>', gradientXml([[0, "FF0000"], [100, "0000FF", 50]], 0))
    .replace(/(<p:cSld[^>]*>)/, `$1<p:bg><p:bgPr>${gradientXml([[0, "102030"], [100, "E0E0F0"]], 90)}<a:effectLst/></p:bgPr></p:bg>`)
    // Hidden in the slide show, and moving on by itself after 4 s.
    .replace(/<p:sld\b/, '<p:sld show="0"')
    .replace("</p:clrMapOvr>", '</p:clrMapOvr><p:transition advTm="4000"/>'),
);
const second = strFromU8(files["ppt/slides/slide2.xml"]);
const mediaId = (name) => new RegExp(`<p:cNvPr id="(\\d+)" name="${name}"`).exec(second)?.[1];
const mediaXml = (kind, spid, id, attributes, repeat) => `<p:${kind}><p:cMediaNode ${attributes}><p:cTn id="${id}" fill="hold" display="0"${repeat}><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cMediaNode></p:${kind}>`;
files["ppt/slides/slide2.xml"] = strToU8(
  second.replace(
    "</p:sld>",
    `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>${mediaXml("video", mediaId("Clip"), 2, 'vol="80000" mute="1"', "")}${mediaXml("audio", mediaId("Bell"), 3, 'vol="80000"', ' repeatCount="indefinite"')}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`,
  ),
);
// Two fonts embedded as PowerPoint does (File > Options > Save > Embed fonts), each in an Embedded OpenType: one its
// maker lets go with the deck (scrambled with XOR, as PowerPoint may), one whose licence is restricted (left out).
const embeddedFont = Buffer.concat([Buffer.from([0, 1, 0, 0, 0, 4, 0, 0x80, 0, 3, 0, 0x20]), Buffer.from(`Brand Sans ${stamp}`)]);
embedFonts(files, [
  { family: "Brand Sans", data: eot(embeddedFont, { xor: true }) },
  { family: "Locked Sans", data: eot(embeddedFont, { fsType: 0x0002 }) },
]);
// Its two slides in two sections, as PowerPoint writes them (issue #719).
const presentationXml = strFromU8(files["ppt/presentation.xml"]);
const slideIds = [...presentationXml.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)].map((match) => match[1]);
const sectionXml = (name, id) => `<p14:section name="${name}" id="{00000000-0000-0000-0000-00000000000${id}}"><p14:sldIdLst><p14:sldId id="${id}"/></p14:sldIdLst></p14:section>`;
files["ppt/presentation.xml"] = strToU8(
  presentationXml.replace(
    "</p:presentation>",
    `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">${sectionXml("Welcome &amp; intro", slideIds[0])}${sectionXml("Notices", slideIds[1])}</p14:sectionLst></p:ext></p:extLst></p:presentation>`,
  ),
);
const pptxBytes = new Blob([zipSync(files)], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
r = await upload(lead, `/decks/${mine.id}/import`, new Blob(["PK\u0003\u0004 not really"], { type: "application/zip" }), "notes.zip");
check("a zip that isn't named as a PowerPoint isn't taken", r.status === 400, JSON.stringify(r.body));
const talk = await api(lead, "POST", "/decks", { name: `Talk ${stamp}` });
r = await upload(lead, `/decks/${talk.id}/import`, pptxBytes, "Talk.pptx");
check("a PowerPoint taken, the deck says it's being made", r.status === 201 && ["waiting", "working"].includes(r.body.importing?.state), JSON.stringify(r.body));
let fromPptx = null;
for (let tries = 0; tries < 120 && !fromPptx; tries++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const deck = await api(lead, "GET", `/decks/${talk.id}`);
  if (deck.importing?.state === "failed" || deck.importing?.state === "done") fromPptx = deck;
}
const [welcome, agenda] = fromPptx?.document.slides ?? [];
const title = welcome?.elements.find((element) => element.kind === "text" && element.paragraphs[0]?.runs[0]?.text === "Welcome home");
check("each slide editable: its text, its looks and its place, its background and notes", fromPptx?.document.slides.length === 2 && welcome.background.color === "#1f3a5f" && welcome.notes === "Greet the visitors" && title?.size === 108 && title.color === "#ffffff" && title.paragraphs[0].align === "center" && title.paragraphs[0].runs[0].bold === true && title.font === "Georgia" && welcome.source?.kind === "pptx", JSON.stringify(fromPptx?.document.slides[0] ?? fromPptx));
check("…a list as a list", welcome?.elements.some((element) => element.kind === "text" && element.paragraphs.length === 2 && element.paragraphs.every((paragraph) => paragraph.list === "bullet") && element.color === "#ffcc00"), JSON.stringify(welcome?.elements));
const pictureOnSlide = agenda?.elements.find((element) => element.kind === "picture");
check("…its shapes, its pictures as the deck's own, a table's cells", agenda?.elements.some((element) => element.kind === "shape" && element.fill === "#ff0000") && fromPptx.files.some((file) => file.id === pictureOnSlide?.file && file.mimeType === "image/png") && agenda.elements.some((element) => element.kind === "text" && element.paragraphs[0]?.runs[0]?.text === "Service"), JSON.stringify(agenda?.elements));
const gradientBox = agenda?.elements.find((element) => element.kind === "shape" && element.gradient);
check("…a gradient, each stop with its transparency, its angle as the screen's", gradientBox?.fill === "#ff0000" && gradientBox.gradient.kind === "linear" && gradientBox.gradient.angle === 90 && gradientBox.gradient.stops.length === 2 && gradientBox.gradient.stops[1].color === "#0000ff" && gradientBox.gradient.stops[1].alpha === 0.5 && gradientBox.gradient.stops[1].at === 1, JSON.stringify(gradientBox));
check("…and on the slide's background, top to bottom", agenda?.background.gradient?.angle === 180 && agenda.background.gradient.stops[0].color === "#102030", JSON.stringify(agenda?.background));
const youtube = agenda?.elements.find((element) => element.kind === "youtube");
check("…a YouTube video as one that plays from YouTube, where it starts (issue #688)", youtube?.video === "dQw4w9WgXcQ" && youtube.start === 30 && youtube.w > 0, JSON.stringify(agenda?.elements.map((element) => element.kind)));
const clip = agenda?.elements.find((element) => element.kind === "video");
const bell = agenda?.elements.find((element) => element.kind === "sound");
const clipFile = fromPptx?.files.find((file) => file.id === clip?.file);
const bellFile = fromPptx?.files.find((file) => file.id === bell?.file);
check("…the video it holds as the deck's, silent as it was set to (issue #722)", clipFile?.kind === "video" && clipFile.mimeType === "video/mp4" && clip.muted === true && clip.loop === false && clip.w > 0, JSON.stringify({ clip, clipFile }));
check("…the sound it holds as the deck's, over and over", bellFile?.kind === "sound" && bellFile.mimeType === "audio/mpeg" && bell.loop === true && bell.w > 0, JSON.stringify({ bell, bellFile }));
check("…their bytes served as they were", clipFile && bellFile && Buffer.from(await (await fetch(clipFile.url)).arrayBuffer()).equals(clipBytes) && Buffer.from(await (await fetch(bellFile.url)).arrayBuffer()).equals(bellBytes));
check("…nothing about them left out", !fromPptx?.importing?.leftOut?.media, JSON.stringify(fromPptx?.importing?.leftOut));
check("…a line's arrowhead", agenda?.elements.some((element) => element.kind === "shape" && element.shape === "line" && element.end?.kind === "triangle"), JSON.stringify(agenda?.elements));
const columns = agenda?.elements.filter((element) => element.kind === "shape" && element.shape === "rect" && element.group && element.h > 20);
const months = agenda?.elements.filter((element) => element.kind === "text" && ["Jan", "Feb"].includes(element.paragraphs[0]?.runs[0]?.text));
check("…a column chart drawn from its figures, as shapes and words grouped together", columns?.length === 2 && columns[1].h > columns[0].h && months?.length === 2 && new Set([...columns, ...months].map((element) => element.group)).size === 1, JSON.stringify(agenda?.elements.filter((element) => element.group)));
check("…a hidden slide kept hidden, with the time it moves on after", agenda?.hidden === true && agenda.seconds === 4 && welcome?.hidden === false && welcome.seconds === null, JSON.stringify({ hidden: agenda?.hidden, seconds: agenda?.seconds }));
check("…and says what it left out: the surface chart", fromPptx?.importing?.state === "done" && fromPptx.importing.done === 2 && fromPptx.importing.leftOut?.charts === 1, JSON.stringify(fromPptx?.importing));
const chartPlace = fromPptx?.importing?.leftOutAt?.find((place) => place.kind === "charts");
check("…and where: the chart's slide and box on the canvas (issue #683)", chartPlace?.slideId === agenda?.id && chartPlace.w > 0 && chartPlace.h > 0 && chartPlace.x > 960, JSON.stringify(fromPptx?.importing));
const flying = welcome?.animations?.find((animation) => animation.target === title?.id);
const list = welcome?.elements.find((element) => element.kind === "text" && element.paragraphs[0]?.runs[0]?.text === "First point");
const points = welcome?.animations?.find((animation) => animation.target === list?.id);
check("…its animations on the elements they move (issue #652): the title flies in from the left", welcome?.animations?.length === 2 && flying?.kind === "entrance" && flying.effect === "fly" && flying.direction === "left" && flying.start === "click" && flying.duration === 0.75, JSON.stringify(welcome?.animations));
check("…the list a point a click", points?.effect === "fly" && points.byParagraph === true && !points.direction, JSON.stringify(points));
check("…the slide's transition: pushed in from below", welcome?.transition?.effect === "push" && welcome.transition.direction === "down" && welcome.transition.duration === 0.75 && !agenda?.transition, JSON.stringify(welcome?.transition));
check("…no animation or transition left out", !fromPptx?.importing?.leftOut?.animations && !fromPptx?.importing?.leftOut?.transitions, JSON.stringify(fromPptx?.importing?.leftOut));
const brandFont = fromPptx?.document.fonts?.[0];
const brandFontFile = fromPptx?.files.find((file) => file.id === brandFont?.file);
check("…the font it carries, as the deck's own, drawn before any stand-in", fromPptx?.document.fonts?.length === 1 && brandFont.family === "Brand Sans" && brandFont.weight === 400 && brandFont.italic === false && brandFontFile?.kind === "font" && brandFontFile.mimeType === "font/ttf", JSON.stringify({ fonts: fromPptx?.document.fonts, files: fromPptx?.files.map((file) => [file.kind, file.mimeType]) }));
check("…its bytes unscrambled and served", brandFontFile && Buffer.from(await (await fetch(brandFontFile.url)).arrayBuffer()).equals(embeddedFont));
check("…the one whose licence doesn't allow it left out and counted", fromPptx?.importing?.leftOut?.fonts === 1, JSON.stringify(fromPptx?.importing?.leftOut));
r = await call(lead, "PATCH", `/decks/${talk.id}`, { document: { ...fromPptx.document, fonts: [{ family: "Brand Sans", file: pictureOnSlide.file }] } });
check("…a deck's font is one of its fonts, not a picture", r.status === 400, JSON.stringify(r.body));
const [welcomeSection, noticesSection] = fromPptx?.document.sections ?? [];
check("…its sections as the deck's, each slide in its own (issue #719)", fromPptx?.document.sections?.length === 2 && welcomeSection.name === "Welcome & intro" && noticesSection.name === "Notices" && welcome?.section === welcomeSection.id && agenda?.section === noticesSection.id, JSON.stringify({ sections: fromPptx?.document.sections, slides: fromPptx?.document.slides.map((slide) => slide.section) }));
check("…the empty deck took the PowerPoint's shape", fromPptx?.document.size.width === 1920 && fromPptx.document.size.height === 1080, JSON.stringify(fromPptx?.document.size));

// --- an old PowerPoint (.ppt, issue #841): read from PowerPoint 97-2003's own format, and drawn as a new one is
const oldBytes = new Blob([gunzipSync(readFileSync(new URL("../fixtures/decks/notices.ppt.gz", import.meta.url)))], { type: "application/vnd.ms-powerpoint" });
r = await upload(lead, `/decks/${mine.id}/import`, oldBytes, "Notices.doc");
check("an old Office file that isn't named as a PowerPoint isn't taken", r.status === 400, JSON.stringify(r.body));
const importedDeck = async (name, blob) => {
  const deck = await api(lead, "POST", "/decks", { name: `${name} ${stamp}` });
  const taken = await upload(lead, `/decks/${deck.id}/import`, blob, name);
  for (let tries = 0; tries < 120 && taken.status === 201; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const now = await api(lead, "GET", `/decks/${deck.id}`);
    if (now.importing?.state === "failed" || now.importing?.state === "done") return now;
  }
  return { ...deck, taken };
};
const fromPpt = await importedDeck("Notices.ppt", oldBytes);
const [oldWelcome, oldSecond] = fromPpt.document.slides;
const oldWords = (slide) => slide?.elements.filter((element) => element.kind === "text").flatMap((element) => element.paragraphs) ?? [];
check("an old PowerPoint (.ppt) taken, nothing left out", fromPpt.importing?.state === "done" && fromPpt.document.slides.length === 2 && !fromPpt.importing.leftOut, JSON.stringify(fromPpt.importing ?? fromPpt.taken));
check("…its words editable, a point's own points under it, its background, notes and transition", oldWelcome?.background.color === "#1f3a5f" && oldWelcome.notes === "Greet the visitors" && oldWelcome.transition?.effect === "push" && JSON.stringify(oldWords(oldWelcome).map((paragraph) => [paragraph.runs[0].text, paragraph.list ?? null, paragraph.level ?? 0])) === JSON.stringify([["Welcome home", null, 0], ["First point", "bullet", 0], ["Under it", "bullet", 1], ["Second point", "bullet", 0]]), JSON.stringify(oldWelcome));
const oldPictures = oldSecond?.elements.filter((element) => element.kind === "picture").map((element) => fromPpt.files.find((file) => file.id === element.file)) ?? [];
check("…its pictures, a Windows drawing (WMF) among them made one screens show, and a Wingdings tick", oldPictures.length === 2 && oldPictures.every((file) => file?.mimeType === "image/png") && oldWords(oldSecond).some((paragraph) => paragraph.runs.map((run) => run.text).join("") === "✓ Coffee is served"), JSON.stringify(oldSecond));
const cutPpt = await importedDeck("Cut.ppt", oldBytes.slice(0, 5000));
check("…a damaged one says so", cutPpt.importing?.state === "failed" && cutPpt.importing.error === "This PowerPoint is damaged", JSON.stringify(cutPpt.importing ?? cutPpt.taken));

// --- an OpenDocument presentation (.odp, issue #837): OpenOffice's and LibreOffice's, drawn as a PowerPoint is
const odpBytes = new Blob([noticesOdp()], { type: "application/vnd.oasis.opendocument.presentation" });
r = await upload(lead, `/decks/${mine.id}/import`, odpBytes, "Notices.odt");
check("an OpenDocument file that isn't named as a presentation isn't taken", r.status === 400, JSON.stringify(r.body));
const fromOdp = await importedDeck("Notices.odp", odpBytes);
const [odpWelcome, odpCoffee] = fromOdp.document.slides;
check("an OpenDocument presentation (.odp) taken, nothing left out", fromOdp.importing?.state === "done" && fromOdp.document.slides.length === 2 && !fromOdp.importing.leftOut && fromOdp.document.size.width === 1920 && fromOdp.document.size.height === 1080, JSON.stringify(fromOdp.importing ?? fromOdp.taken));
check("…its words editable, a point's own points under it, its master's background and colours, notes and transition", odpWelcome?.background.color === "#1f3a5f" && odpWelcome.notes === "Greet the visitors" && odpWelcome.transition?.effect === "push" && JSON.stringify(oldWords(odpWelcome).map((paragraph) => [paragraph.runs.map((run) => run.text).join(""), paragraph.list ?? null, paragraph.level ?? 0])) === JSON.stringify([["Welcome home", null, 0], ["First point", "bullet", 0], ["Under it", "bullet", 1], ["Second point", "bullet", 0]]) && odpWelcome.elements[0].color === "#ffcc00", JSON.stringify(odpWelcome));
const odpPicture = fromOdp.files.find((file) => file.id === odpCoffee?.elements.find((element) => element.kind === "picture")?.file);
check("…the hidden slide still hidden, its picture, and its shape coming in on a click", odpCoffee?.hidden === true && odpPicture?.mimeType === "image/png" && odpCoffee.animations?.[0]?.effect === "fade" && odpCoffee.animations[0].start === "click", JSON.stringify(odpCoffee));
const lockedOdp = await importedDeck("Locked.odp", new Blob([noticesOdp({ password: true })]));
check("…one a password protects says so", lockedOdp.importing?.state === "failed" && lockedOdp.importing.error === "This presentation is protected by a password: save it without one, then import it again", JSON.stringify(lockedOdp.importing ?? lockedOdp.taken));
const cutOdp = await importedDeck("Cut.odp", odpBytes.slice(0, 900));
check("…a damaged one too", cutOdp.importing?.state === "failed" && cutOdp.importing.error === "This presentation is damaged", JSON.stringify(cutOdp.importing ?? cutOdp.taken));

// --- a PowerPoint's design (issue #720): its theme, and the slide layouts its slides use as the deck's layouts
const designed = new PptxGenJS();
designed.layout = "LAYOUT_WIDE";
designed.defineSlideMaster({
  title: "Notices master",
  background: { color: "1F3A5F" },
  objects: [{ rect: { x: 0, y: 6.8, w: "100%", h: 0.7, fill: { color: "FFCC00" } } }, { placeholder: { options: { name: "notice", type: "body", x: 1, y: 1, w: 11, h: 4, fontSize: 40, color: "FFFFFF" }, text: "Write the notice" } }],
});
designed.addSlide({ masterName: "Notices master" }).addText("Coffee after the service", { placeholder: "notice" });
const looks = await api(lead, "POST", "/decks", { name: `Design ${stamp}` });
r = await upload(lead, `/decks/${looks.id}/import`, new Blob([await designed.write({ outputType: "nodebuffer" })]), "Design.pptx");
let withDesign = null;
for (let tries = 0; tries < 120 && !withDesign; tries++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const deck = await api(lead, "GET", `/decks/${looks.id}`);
  if (deck.importing?.state === "failed" || deck.importing?.state === "done") withDesign = deck;
}
check("a PowerPoint's theme as the deck's: its colours and its headings' and body's fonts", withDesign?.document.theme?.colors.some((color) => color.name === "Accent 1" && color.color === "#4472c4") && withDesign.document.theme.fonts.heading === "Calibri Light" && withDesign.document.theme.fonts.body === "Calibri", JSON.stringify(withDesign?.document.theme ?? withDesign?.importing));
const noticeLayout = withDesign?.document.layouts?.find((layout) => layout.name === "Notices master");
const noticeHolder = noticeLayout?.elements.find((element) => element.kind === "text" && element.placeholder);
check("…the layout its slide uses as one of the deck's: its background and shapes, its placeholder empty with its prompt", noticeLayout?.background.color === "#1f3a5f" && noticeLayout.elements.some((element) => element.kind === "shape" && element.fill === "#ffcc00") && noticeHolder?.placeholder === "Write the notice" && noticeHolder.paragraphs.every((paragraph) => paragraph.runs.every((run) => run.text === "")), JSON.stringify(withDesign?.document.layouts));
check("…its slides only its own", withDesign?.document.slides.length === 1 && withDesign.document.slides[0].elements.some((element) => element.kind === "text" && element.paragraphs[0]?.runs[0]?.text === "Coffee after the service"), JSON.stringify(withDesign?.document.slides));

// --- in a set
const set = await api(lead, "POST", "/setlists", { name: `Deck set ${stamp}`, teamId: team.id });
r = await call(stranger, "POST", `/setlists/${set.id}/items`, { deckId: teams.id });
check("someone who can't edit the set can't add to it", r.status === 403 || r.status === 404, String(r.status));
const strangers = await api(stranger, "POST", "/decks", { name: "Private" });
r = await call(lead, "POST", `/setlists/${set.id}/items`, { deckId: strangers.id });
check("a deck one can't see can't be put in a set", r.status === 404, JSON.stringify(r.body));
r = await call(lead, "POST", `/setlists/${set.id}/items`, { deckId: teams.id });
const item = r.body?.items?.find((one) => one.kind === "DECK");
check("a deck in a set: its name and how many slides", (r.status === 201 || r.status === 200) && item?.deck?.id === teams.id && item.deck.slides === 2, JSON.stringify(r.body));
r = await call(lead, "POST", `/setlists/${set.id}/items`, { deckId: teams.id, text: { title: "x", body: "y" } });
check("one thing per item", r.status === 400, JSON.stringify(r.body));
const view = await api(member, "GET", `/setlists/${set.id}/items/${item.id}/song`);
check("the set's member gets its document and its files' addresses", view.deck?.document.slides.length === 2 && view.deck.files.some((file) => file.id === photo.id && file.url.includes("signature=")) && view.song === null, JSON.stringify(view.deck));
const copy = await api(member, "GET", `/setlists/${set.id}/offline`);
check("…and in the set's copy kept offline", copy.songs.some((one) => one.deck?.id === teams.id), JSON.stringify(copy.songs.map((one) => one.item.kind)));

// --- deleting
r = await call(lead, "DELETE", `/teams/${team.id}`);
check("a team with decks can't be deleted", r.status === 409 && /deck/.test(r.body.message), JSON.stringify(r.body));
r = await call(member, "DELETE", `/decks/${teams.id}`);
check("a member can't delete the team's deck", r.status === 403, String(r.status));
r = await call(lead, "DELETE", `/decks/${teams.id}`);
check("its admin can", r.status === 204, String(r.status));
const after = await api(lead, "GET", `/setlists/${set.id}`);
check("…and it leaves the sets it was in", !after.items.some((one) => one.kind === "DECK"), JSON.stringify(after.items));
check("…its files' rows go too", sql(`select count(*) from "DeckFile" where "deckId"='${teams.id}'`) === "0");

// --- an account deleted with what it owns: its decks and their files go too
const leaver = await user("Decks leaver");
const leavers = await api(leaver, "POST", "/decks", { name: "Leaving" });
const leaverPicture = (await upload(leaver, `/decks/${leavers.id}/files?kind=picture`, new Blob([Buffer.concat([await png.arrayBuffer().then(Buffer.from), Buffer.from(String(stamp))])], { type: "image/png" }), "mine.png")).body;
r = await call(admin, "POST", `/admin/users/${leaver.id}/delete`, { contentAction: "delete" });
check("an account deleted with its content takes its decks", (r.status === 200 || r.status === 201) && sql(`select count(*) from "Deck" where id='${leavers.id}'`) === "0", JSON.stringify(r.body));
check("…and the files only they had", (await fetch(leaverPicture.url)).status === 403);

// --- a sound added by hand (issue #722)
const sounding = await api(lead, "POST", "/decks", { name: `Sounding ${stamp}` });
r = await upload(lead, `/decks/${sounding.id}/files?kind=sound`, new Blob([Buffer.from(`ID3 chime ${stamp}`)], { type: "audio/mpeg" }), "chime.mp3");
const chime = r.body;
check("a sound added to a deck", r.status === 201 && chime.kind === "sound" && chime.mimeType === "audio/mpeg", JSON.stringify(r.body));
r = await upload(lead, `/decks/${sounding.id}/files?kind=sound`, new Blob(["not a sound"], { type: "text/plain" }), "chime.txt");
check("…a file that isn't one refused, saying what a sound is", r.status === 400 && JSON.stringify(r.body).includes("A sound is an MP3"), JSON.stringify(r.body));
r = await call(lead, "PATCH", `/decks/${sounding.id}`, { document: { $schema: "deck-document/v1", revision: sounding.document.revision, slides: [{ id: "sld_sound", elements: [{ id: "el_chime", kind: "sound", file: chime.id, x: 1700, y: 900, w: 120, h: 120, loop: true }] }] } });
check("…a slide plays it", r.status === 200 && r.body.document.slides[0].elements[0].kind === "sound" && r.body.document.slides[0].elements[0].loop === true, JSON.stringify(r.body));

// --- managed from the list (issue #867): copied, archived, given to another owner
r = await call(lead, "POST", `/decks/${sounding.id}/duplicate`, { name: `Sounding again ${stamp}` });
const copied = r.body;
check("a copy, with files of its own and no history", r.status === 201 && copied.id !== sounding.id && copied.name === `Sounding again ${stamp}` && copied.document.revision === 0 && copied.document.slides[0].elements[0].file === copied.files[0].id && copied.files[0].id !== chime.id && (await api(lead, "GET", `/decks/${copied.id}/history`)).length === 1, JSON.stringify(r.body).slice(0, 400));
await call(lead, "DELETE", `/decks/${sounding.id}`);
check("…its files kept when the first one goes", (await fetch((await api(lead, "GET", `/decks/${copied.id}`)).files[0].url)).status === 200);
check("someone who can't see it can't copy it", (await call(stranger, "POST", `/decks/${copied.id}/duplicate`, { name: "Mine" })).status === 404);
r = await call(lead, "PUT", `/decks/${copied.id}/owner`, { teamId: team.id });
check("given to the team, the date it was changed kept", r.status === 200 && r.body.ownerTeamId === team.id && r.body.ownerScope === "TEAM" && r.body.ownerUserId === null && r.body.updatedAt === copied.updatedAt, JSON.stringify(r.body).slice(0, 300));
r = await call(member, "POST", `/decks/${copied.id}/duplicate`, { name: `Member's copy ${stamp}` });
check("a member's copy of the team's is their own", r.status === 201 && r.body.ownerScope === "USER" && r.body.ownerUserId === member.id && r.body.canEdit === true, JSON.stringify(r.body).slice(0, 300));
check("…but they can't take or archive the team's", (await call(member, "PUT", `/decks/${copied.id}/owner`, {})).status === 403 && (await call(member, "PATCH", `/decks/${copied.id}`, { archived: true })).status === 403);
check("nor can anyone give theirs to a team they don't run", (await call(member, "PUT", `/decks/${r.body.id}/owner`, { teamId: team.id })).status === 403);
r = await call(lead, "PATCH", `/decks/${copied.id}`, { archived: true });
const [plain, away] = [await api(member, "GET", `/decks?teamId=${team.id}`), await api(member, "GET", `/decks?teamId=${team.id}&archived=true`)];
check("archived: only in the archived ones, for everyone, the date it was changed kept", r.status === 200 && !!r.body.archivedAt && r.body.updatedAt === copied.updatedAt && !plain.some((one) => one.id === copied.id) && away.map((one) => one.id).join() === copied.id, JSON.stringify([plain.map((one) => one.name), away.map((one) => one.name)]));
r = await call(lead, "PATCH", `/decks/${copied.id}`, { archived: false });
check("…and brought back", r.body.archivedAt === null && (await api(member, "GET", `/decks?teamId=${team.id}`)).some((one) => one.id === copied.id));

finish();
