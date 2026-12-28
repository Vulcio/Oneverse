// The operator's view (issue #1025), as the API has it: something nobody planned put in a set, passed over by the
// set's order, shown with the place it came over kept, out of the set once the screens leave it, unless it's kept;
// a screen's template changed for the set alone, for songs or passages apart, its own again or kept for good - by
// whoever may.
import { API, SCREEN, api, call, check, finish, stamp, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

const leader = await user("View leader");
const editor = await user("View editor");
const member = await user("View member");
const outsider = await user("View outsider");
const team = await api(leader, "POST", "/teams", { name: `View team ${stamp}` });
for (const [who, role] of [
  [editor, "ADMIN"],
  [member, "MEMBER"],
]) {
  const link = await api(leader, "POST", `/teams/${team.id}/invite-links`, { role });
  await api(who, "POST", `/teams/join/${link.token}`);
}
const song = (title) =>
  api(leader, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], teamId: team.id, content: "{start_of_verse}\nOne line\n{end_of_verse}\n\n{start_of_chorus}\nAnother line\n{end_of_chorus}\n", contentFormat: "CHORDPRO" });
const [first, second, extra] = [await song("First"), await song("Second"), await song("Extra")];
const set = await api(leader, "POST", "/setlists", { name: `View ${stamp}`, teamId: team.id });
for (const one of [first, second]) await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: one.id });
const itemsOf = async () => (await api(leader, "GET", `/setlists/${set.id}`)).items;
const [one, two] = await itemsOf();

// --- something unplanned
const addExtra = async (afterItemId) => {
  const added = await call(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: extra.id, afterItemId, unplanned: true });
  return { status: added.status, item: added.body?.items?.find((item) => item.unplanned) };
};
let { status, item: unplanned } = await addExtra(one.id);
check("a song goes in the set only for now", status === 201 && unplanned?.song?.id === extra.id, JSON.stringify({ status, unplanned }).slice(0, 300));
check("…the planned ones say nothing of it", (await itemsOf()).filter((item) => "unplanned" in item).length === 1);
let r = await call(leader, "POST", `/setlists/${set.id}/items`, { text: { title: "A text", body: "Words" }, unplanned: true });
check("…a text can't be", r.status === 400, JSON.stringify(r.body));
r = await call(leader, "PATCH", `/setlists/${set.id}/items/${one.id}`, { unplanned: true });
check("…nor a planned item turned into one", r.status === 400, JSON.stringify(r.body));
r = await call(leader, "GET", `/setlists/${set.id}/items/${one.id}/song`);
check("the set's order passes over it", r.status === 200 && r.body.nextItemId === two.id, JSON.stringify(r.body).slice(0, 300));

const desk = await syncDevice(leader);
desk.send({ type: "join", setId: set.id });
await desk.next((m) => m.type === "session");
desk.send({ type: "lead" });
await desk.next((m) => m.type === "session" && m.leading);
const present = async (presenting) => {
  desk.drain();
  desk.send({ type: "update", presenting: { black: false, ...presenting } });
  return (await desk.next((m) => m.type === "session" && m.session?.presenting?.itemId === presenting.itemId && m.session.presenting.slide === presenting.slide, 5000))?.session.presenting;
};
const gone = async (id) => {
  for (let i = 0; i < 20; i++) {
    if (!(await itemsOf()).some((item) => item.id === id)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
};
await present({ itemId: one.id, slide: 1 });
let up = await present({ itemId: unplanned.id, slide: 0, from: { itemId: one.id, slide: 1 } });
check("put up, the place it came over is kept", up?.from?.itemId === one.id && up.from.slide === 1, JSON.stringify(up));
up = await present({ itemId: unplanned.id, slide: 1 });
check("…on its next slide too, said or not", up?.from?.slide === 1, JSON.stringify(up));
check("…and it stays in the set while it shows", (await itemsOf()).some((item) => item.id === unplanned.id));
desk.drain();
up = await present({ itemId: one.id, slide: 1 });
check("back in the set, the place is forgotten", !!up && !up.from, JSON.stringify(up));
check("…the consoles are told the set changed", !!(await desk.next((m) => m.type === "set-changed" && m.setId === set.id, 5000)));
check("…and it's out of the set, the rest numbered again", (await gone(unplanned.id)) && (await itemsOf()).map((item) => item.position).join() === "0,1");

({ item: unplanned } = await addExtra(one.id));
await present({ itemId: unplanned.id, slide: 0, from: { itemId: one.id, slide: 1 } });
r = await call(leader, "PATCH", `/setlists/${set.id}/items/${unplanned.id}`, { unplanned: false });
check("one kept in the set is planned from then on", r.status === 200 && !r.body.items.find((item) => item.id === unplanned.id)?.unplanned, JSON.stringify(r.body).slice(0, 200));
await present({ itemId: two.id, slide: 0 });
await new Promise((resolve) => setTimeout(resolve, 1000));
check("…and stays once the screens have moved on", (await itemsOf()).some((item) => item.id === unplanned.id));

const again = await call(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: extra.id, unplanned: true });
const forgotten = again.body.items.find((item) => item.unplanned);
desk.send({ type: "end" });
check("whatever is left of them goes when Live is over", !!forgotten && (await gone(forgotten.id)));
desk.close();

// --- a screen's template for this set alone
const pairing = await (await fetch(`${API}/screens/pairings`, { method: "POST", headers: { "Content-Type": "application/json", Origin: SCREEN }, body: "{}" })).json();
const paired = await call(leader, "POST", `/screens/pairings/${String(pairing.code).replace("-", "")}/confirm`, { name: `Hall ${stamp}`, mode: "LYRICS", setlistId: set.id });
const screen = (await api(leader, "GET", "/screens")).find((one) => one.name === `Hall ${stamp}`);
check("the leader's own screen shows the set", paired.status < 300 && !!screen, JSON.stringify(paired.body));
const lookOf = async (who = leader) => (await api(who, "GET", `/screens/looks?setlistId=${set.id}`)).screens?.find((one) => one.id === screen.id);
const setTemplate = (who, change) => call(who, "PUT", `/screens/${screen.id}/template`, { setlistId: set.id, for: "songs", ...change });
const mine = await api(leader, "POST", "/screen-themes", { name: `Ours ${stamp}`, content: { builtIn: "chapel" }, background: { builtIn: "chapel" } });

r = await call(editor, "GET", `/screens/${screen.id}/templates?setlistId=${set.id}`);
check("whoever edits the set sees the templates it offers", r.status === 200 && r.body.templates.some((one) => one.id === mine.id) && Array.isArray(r.body.assets), JSON.stringify(r.body).slice(0, 300));
check("…and whether they may keep one", r.body.canKeep === false && (await api(leader, "GET", `/screens/${screen.id}/templates?setlistId=${set.id}`)).canKeep === true, JSON.stringify(r.body.canKeep));
for (const [who, name] of [
  [member, "a member who can't edit it"],
  [outsider, "someone outside the team"],
]) {
  r = await setTemplate(who, { themeTemplate: "stage-display" });
  check(`${name} can't change it`, r.status === 403 || r.status === 404, JSON.stringify(r));
}
r = await setTemplate(editor, { themeTemplate: "stage-display" });
let look = await lookOf();
check("another template for this set alone", r.status === 204 && look.templates.songs.builtIn === "stage-display" && look.changed?.songs?.builtIn === "classic", JSON.stringify({ status: r.status, templates: look.templates, changed: look.changed }));
check("…the screen's own stays as it was", (await api(leader, "GET", "/screens")).find((one) => one.id === screen.id).themeTemplate !== "stage-display");
r = await setTemplate(editor, { for: "scripture", themeId: mine.id });
look = await lookOf();
check("…a saved one for its passages, songs apart", r.status === 204 && look.templates.scripture?.id === mine.id && look.templates.songs.builtIn === "stage-display" && look.changed.scripture === null, JSON.stringify({ status: r.status, body: r.body, templates: look.templates, changed: look.changed }));
r = await setTemplate(editor, {});
look = await lookOf();
check("its own again, for songs alone", r.status === 204 && look.templates.songs.builtIn === "classic" && !look.changed?.songs && look.templates.scripture?.id === mine.id, JSON.stringify({ templates: look.templates, changed: look.changed }));
r = await setTemplate(editor, { themeTemplate: "stage-display", keep: true });
check("only whoever manages the screen keeps one", r.status === 403, JSON.stringify(r.body));
r = await setTemplate(leader, { themeTemplate: "stage-display", keep: true });
look = await lookOf();
check("…who does: the screen's own from then on", r.status === 204 && look.templates.songs.builtIn === "stage-display" && !look.changed?.songs, JSON.stringify({ status: r.status, templates: look.templates, changed: look.changed }));
r = await setTemplate(leader, { themeId: mine.id, themeTemplate: "classic" });
check("two at once are refused", r.status === 400, JSON.stringify(r.body));
const other = await api(leader, "POST", "/setlists", { name: `Next ${stamp}`, teamId: team.id });
await api(leader, "PATCH", `/screens/${screen.id}`, { setlistId: other.id });
const elsewhere = (await api(leader, "GET", `/screens/looks?setlistId=${other.id}`)).screens?.find((one) => one.id === screen.id);
check("on another set, what was changed for this one is over", !!elsewhere && !elsewhere.changed && elsewhere.templates.scripture === null, JSON.stringify(elsewhere?.templates));

await api(leader, "DELETE", `/screens/${screen.id}`);
finish();
