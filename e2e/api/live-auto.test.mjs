// A set that moves on by itself (issue #895): a presentation plays by its slides' times unless its
// autoplay is off, an item starts the next one after a time or once its countdown is over, a segment that
// repeats goes back to its first item - with only a screen's worth of a connection, that sends nothing.
// Hold stops the time where it is, for who may present; moving by hand wins, and the times go on from there.
import { api, call, check, finish, stamp, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

const leader = await user("Auto leader");
const guest = await user("Auto guest");

const slide = (id, seconds) => ({ id, ...(seconds && { seconds }), elements: [{ id: `el_${id}`, kind: "text", x: 160, y: 400, w: 1600, h: 280, paragraphs: [{ runs: [{ text: id }] }] }] });
const deck = await api(leader, "POST", "/decks", { name: `Notices ${stamp}` });
await api(leader, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [slide("sld_one", 1), slide("sld_two", 1)] } });

const set = await api(leader, "POST", "/setlists", { name: `Auto ${stamp}` });
const add = async (body) => {
  const before = (await api(leader, "GET", `/setlists/${set.id}`)).items.map((one) => one.id);
  return (await api(leader, "POST", `/setlists/${set.id}/items`, body)).items.find((one) => !before.includes(one.id));
};
const text = await add({ text: { title: "Welcome", body: "Hello" } });
const slides = await add({ deckId: deck.id });
const last = await add({ text: { title: "Prayer", body: "Amen" } });
const change = (item, body) => call(leader, "PATCH", `/setlists/${set.id}/items/${item.id}`, body);

check("a presentation in a set plays by itself, and says its slides have times", slides.autoplay === true && slides.deck.timed === true, JSON.stringify(slides.deck));
check("autoplay is a presentation's", (await change(text, { autoplay: false })).status === 400);
check("a time out of range is refused", (await change(text, { autoNext: { when: "after", seconds: 0 } })).status === 400);
let answer = await change(text, { autoNext: { when: "after", seconds: 1 } });
check("the next item after a time: kept", answer.status === 200 && answer.body.items.find((one) => one.id === text.id)?.autoNext?.seconds === 1, JSON.stringify(answer.body.message ?? ""));

const token = (await api(leader, "POST", `/setlists/${set.id}/share-link`)).link.token;
await call(guest, "POST", `/set-invites/${token}/join`);

const devices = [];
let n = 0;
async function joined(who) {
  const device = await syncDevice(who);
  devices.push(device);
  device.send({ type: "join", setId: set.id, deviceId: `auto-${++n}-${stamp}` });
  await device.next((m) => m.type === "session");
  return device;
}
async function command(device, op) {
  const id = `auto-cmd-${++n}-${stamp}`;
  device.send({ type: "command", id, op });
  return device.next((m) => (m.type === "ack" || m.type === "error") && m.id === id);
}
const show = (device, itemId, at = 0, black = false) => command(device, { kind: "present", presenting: { itemId, slide: at, black } });
const when = (device, test, ms = 5000) => device.next((m) => m.type === "session" && !!m.session?.presenting && test(m.session), ms);
const isOn = (item, at) => (session) => session.presenting.itemId === item.id && session.presenting.slide === at;

try {
  const desk = await joined(leader);
  const other = await joined(guest);
  await command(desk, { kind: "lead" });
  await show(desk, text.id);
  let s = await when(other, isOn(text, 0));
  check("the next move is said, with its time", s?.session.auto?.to.itemId === slides.id && s.session.auto.item === true && s.session.auto.at > 0, JSON.stringify(s?.session.auto));

  const from = Date.now();
  s = await when(other, isOn(slides, 0));
  check("its time over, the set goes on to the presentation by itself", !!s && s.session.autoRev === s.session.presentingRev && !!s.session.presenting.slideKey, JSON.stringify(s?.session));
  check("…about when it said", Date.now() - from < 2500, `${Date.now() - from} ms`);
  s = await when(other, isOn(slides, 1));
  check("the presentation goes on to its next slide by itself", !!s && s.session.autoRev !== s.session.presentingRev, JSON.stringify(s?.session.presenting));
  check("its last slide stays: nothing starts the next item", s?.session.auto === null && !(await when(other, isOn(last, 0), 1800)), JSON.stringify(s?.session.auto));

  answer = await change(slides, { autoNext: { when: "finished" } });
  check("the next item once it's finished: kept", answer.status === 200);
  s = await when(other, isOn(last, 0));
  check("changed while its last slide is up: the set goes on", !!s, "");

  await show(desk, slides.id);
  let a = await command(other, { kind: "hold", on: true });
  check("someone who may not present can't hold it", a?.type === "error" && a.code === "forbidden", JSON.stringify(a));
  a = await command(desk, { kind: "hold", on: true });
  other.drain();
  check("held by who may present", a?.type === "ack", JSON.stringify(a));
  check("…it stays where it is", !(await when(other, isOn(slides, 1), 1800)));
  await command(desk, { kind: "hold", on: false });
  s = await when(other, isOn(slides, 1));
  check("let go, it goes on", !!s);

  await show(desk, slides.id, 0, true);
  other.drain();
  check("black: it waits", !(await when(other, isOn(slides, 1), 1800)));

  answer = await change(slides, { autoplay: false });
  check("autoplay off: kept", answer.status === 200 && answer.body.items.find((one) => one.id === slides.id)?.autoplay === false);
  await show(desk, slides.id);
  other.drain();
  check("…its slides wait for someone", !(await when(other, isOn(slides, 1), 1800)));

  // Its countdown at zero starts the next item: started as it comes on the screens, whoever leads.
  await change(text, { timer: { kind: "countdown", duration: 1 }, autoNext: { when: "finished" } });
  other.drain();
  await show(desk, text.id);
  s = await when(other, (session) => isOn(text, 0)(session) && !!session.auto?.at);
  check("the item's countdown starts as it comes up", s?.stage?.timer?.kind === "countdown" && s.stage.timer.startedAt !== null, JSON.stringify(s?.stage?.timer));
  s = await when(other, isOn(slides, 0));
  check("its countdown at zero, the next item", !!s);

  // A segment that repeats: its one presentation again and again.
  const segments = (await api(leader, "POST", `/setlists/${set.id}/segments`, { name: "Before", beforeItemId: slides.id })).segments;
  await api(leader, "POST", `/setlists/${set.id}/segments`, { name: "After", beforeItemId: last.id });
  answer = await call(leader, "PATCH", `/setlists/${set.id}/segments/${segments[0].id}`, { repeats: true });
  check("a segment repeats: kept", answer.status === 200 && answer.body.segments[0].repeats === true && answer.body.segments[1].repeats === false, JSON.stringify(answer.body.segments));
  await change(slides, { autoplay: true, autoNext: null });
  await show(desk, slides.id, 1);
  other.drain();
  s = await when(other, isOn(slides, 0));
  check("a segment that repeats goes back to its first slide", !!s);
  s = await when(other, isOn(slides, 1));
  check("…and on again", !!s);
  await show(desk, last.id);
  other.drain();
  check("someone moves on: the loop is over", !(await when(other, isOn(slides, 0), 1800)));
} finally {
  for (const device of devices) device.close();
}

finish();
