// Handing the lead (issue #732): the leader offers it to someone in the set
// who can edit it - not to someone who can't - and they take it, or say no;
// the leader can take the offer back. Who's in carries who can lead and
// whose browser can't make a sound yet.
import { api, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

const leader = await user("Handing leader");
const deputy = await user("Deputy");
const singer = await user("Offered singer");
const team = await api(leader, "POST", "/teams", { name: `Offer band ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('tmo1${stamp}', '${team.id}', '${deputy.id}', 'ADMIN', now()), ('tmo2${stamp}', '${team.id}', '${singer.id}', 'MEMBER', now())`);
const set = await api(leader, "POST", "/setlists", { name: `Offer set ${stamp}`, teamId: team.id });

const devices = [];
async function joined(who, name) {
  const device = await syncDevice(who);
  devices.push(device);
  device.send({ type: "join", setId: set.id, deviceId: `offer-${name}-${stamp}` });
  await device.next((m) => m.type === "session");
  return device;
}
const sessionWhere = (device, test, ms = 3000) => device.next((m) => m.type === "session" && test(m), ms);
const answer = (device, id) => device.next((m) => (m.type === "ack" || m.type === "error") && m.id === id);

try {
  const desk = await joined(leader, "desk");
  desk.send({ type: "lead" });
  await sessionWhere(desk, (m) => m.leading);
  const second = await joined(deputy, "deputy");
  const voice = await joined(singer, "voice");

  let seen = await sessionWhere(desk, (m) => m.members.length === 3);
  const member = (id) => seen?.members.find((one) => one.id === id);
  check("who's in says who can lead", member(deputy.id)?.canLead === true && !member(singer.id)?.canLead && member(leader.id)?.canLead === true, JSON.stringify(seen?.members));

  voice.send({ type: "audio", silent: true });
  seen = await sessionWhere(desk, (m) => m.members.some((one) => one.id === singer.id && one.silent));
  check("a browser that can't make a sound yet: the others see it", !!seen);
  voice.send({ type: "audio", silent: false });
  seen = await sessionWhere(desk, (m) => m.members.some((one) => one.id === singer.id && !one.silent));
  check("…and when it can", !!seen);

  desk.send({ type: "command", id: `offer-singer-${stamp}`, op: { kind: "offer", userId: singer.id } });
  let a = await answer(desk, `offer-singer-${stamp}`);
  check("the lead isn't offered to someone who can't edit the set", a?.type === "error" && a.code === "bad-request", JSON.stringify(a));

  second.send({ type: "command", id: `offer-self-${stamp}`, op: { kind: "offer", userId: deputy.id } });
  a = await answer(second, `offer-self-${stamp}`);
  check("only the leader offers it", a?.type === "error" && a.code === "forbidden", JSON.stringify(a));

  desk.send({ type: "command", id: `offer-${stamp}`, op: { kind: "offer", userId: deputy.id } });
  a = await answer(desk, `offer-${stamp}`);
  check("the leader offers it to someone who can edit the set", a?.type === "ack", JSON.stringify(a));
  seen = await sessionWhere(second, (m) => m.session?.leadOffer?.id === deputy.id);
  check("…who's told, by name", seen?.session.leadOffer.name === "Deputy", JSON.stringify(seen?.session?.leadOffer));

  second.send({ type: "command", id: `no-${stamp}`, op: { kind: "offer", userId: null } });
  a = await answer(second, `no-${stamp}`);
  seen = await sessionWhere(desk, (m) => m.session && !m.session.leadOffer);
  check("they say no: the offer's gone, the leader still leads", a?.type === "ack" && seen?.leading === true, JSON.stringify(a));

  desk.send({ type: "command", id: `again-${stamp}`, op: { kind: "offer", userId: deputy.id } });
  await answer(desk, `again-${stamp}`);
  await sessionWhere(second, (m) => m.session?.leadOffer?.id === deputy.id);
  second.send({ type: "lead" });
  seen = await sessionWhere(second, (m) => m.leading);
  check("offered again, they take it: they lead, the offer's gone", seen?.session.leader.id === deputy.id && !seen.session.leadOffer, JSON.stringify(seen?.session));
  seen = await sessionWhere(desk, (m) => !m.leading && m.session?.leader.id === deputy.id);
  check("…and the one who led follows them", !!seen);
} finally {
  for (const device of devices) device.close();
}

finish();
