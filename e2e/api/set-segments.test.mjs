// Segments of a set (issue #887): headings in its running order, each
// item in the one above it. Added, renamed, moved with what's in them,
// removed without it; an item goes in the one it's added to; an app that
// knows nothing of them still reorders the items; an event type's usual ones
// start each of its dates' sets.
import { call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Segments admin");
const member = await user("Segments member");
const team = (await call(admin, "POST", "/teams", { name: `Segments church ${stamp}` })).body;
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsg${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const set = (await call(admin, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: team.id })).body;
const base = `/setlists/${set.id}`;

/** The set in one line: its segments in brackets, its items under them. */
const line = (one) => {
  const under = (id) => one.items.filter((item) => (item.segmentId ?? null) === id).map((item) => item.text.title);
  return [...under(null), ...one.segments.flatMap((segment) => [`[${segment.name}]`, ...under(segment.id)])].join(" ");
};
const read = async () => (await call(admin, "GET", base)).body;
const add = (title, extra = {}) => call(admin, "POST", `${base}/items`, { text: { title, body: title }, ...extra });
const segment = (name, extra = {}) => call(admin, "POST", `${base}/segments`, { name, ...extra });

let r = await add("a");
check("a set without segments has none", r.body.segments.length === 0 && r.body.items[0].segmentId === null, JSON.stringify(r.body.segments));
await add("b");
r = await segment("Worship");
check("a segment goes at the end, empty", r.status === 201 && line(r.body) === "a b [Worship]", `${r.status} ${line(r.body)}`);
r = await add("c");
check("what's added at the end is in the last one", line(r.body) === "a b [Worship] c", line(r.body));
const first = r.body.items[0].id;
r = await segment("Welcome", { beforeItemId: first });
check("one put above an item takes what's under it", line(r.body) === "[Welcome] a b [Worship] c", line(r.body));
r = await segment("Worship");
check("two may have the same name", line(r.body) === "[Welcome] a b [Worship] c [Worship]", line(r.body));
const [welcome, worship, again] = r.body.segments.map((one) => one.id);
r = await add("d", { segmentId: welcome });
check("an item added in a segment goes at its end", line(r.body) === "[Welcome] a b d [Worship] c [Worship]", line(r.body));
check("…its place in the whole set too", r.body.items.map((item) => item.text.title).join("") === "abdc" && r.body.items.every((item, index) => item.position === index), JSON.stringify(r.body.items.map((item) => item.position)));
r = await add("e", { afterItemId: first });
check("after an item: in its segment", line(r.body) === "[Welcome] a e b d [Worship] c [Worship]", line(r.body));

const id = Object.fromEntries((await read()).items.map((item) => [item.text.title, item.id]));
r = await call(admin, "PUT", `${base}/items/order`, { itemIds: [worship, id.c, id.a, welcome, id.e, again, id.b, id.d] });
check("items and segments in one order", r.status === 200 && line(r.body) === "[Worship] c a [Welcome] e [Worship] b d", `${r.status} ${line(r.body)}`);
r = await call(admin, "PUT", `${base}/items/order`, { itemIds: [id.a, id.c, id.e, id.d, id.b] });
check("only the items, as an older app does: they keep their segments", line(r.body) === "[Worship] a c [Welcome] e [Worship] d b", line(r.body));
r = await call(admin, "PUT", `${base}/items/order`, { itemIds: [worship, id.a, id.c, id.e, id.d, id.b] });
check("some of the segments: refused", r.status === 400, JSON.stringify(r.body));

r = await call(admin, "PATCH", `${base}/segments/${again}`, { name: "Closing" });
check("renamed", line(r.body) === "[Worship] a c [Welcome] e [Closing] d b", line(r.body));
check("a name is needed", (await call(admin, "PATCH", `${base}/segments/${again}`, { name: "  " })).status === 400);
r = await call(admin, "DELETE", `${base}/segments/${welcome}`);
check("removed: what was in it stays, in the one above", line(r.body) === "[Worship] a c e [Closing] d b", line(r.body));
r = await call(admin, "DELETE", `${base}/segments/${worship}`);
check("…the first removed: in none", line(r.body) === "a c e [Closing] d b", line(r.body));

check("another set's segment isn't found", (await call(admin, "POST", `/setlists/${(await call(admin, "POST", "/setlists", { name: "Other" })).body.id}/items`, { text: { title: "x", body: "x" }, segmentId: again })).status === 404);
const seen = (await call(member, "GET", base)).body;
check("a member sees them", line(seen) === "a c e [Closing] d b" && seen.canEdit === false, line(seen));
const refused = await Promise.all([call(member, "POST", `${base}/segments`, { name: "Mine" }), call(member, "PATCH", `${base}/segments/${again}`, { name: "Mine" }), call(member, "DELETE", `${base}/segments/${again}`)]);
check("…and doesn't change them", refused.every((one) => one.status === 403), refused.map((one) => one.status).join());

// --- an event type's usual ones
const usual = ["Welcome", "Worship", "Message", "Worship"];
r = await call(admin, "POST", `/teams/${team.id}/event-types`, { name: "Service", startTime: "10:00", durationMinutes: 90, segments: usual.map((name) => ({ name })) });
check("an event type keeps its usual segments", r.status === 201 && r.body.segments?.map((one) => one.name).join() === usual.join(), JSON.stringify(r.body));
const type = r.body;
const date = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
const event = (await call(admin, "POST", `/teams/${team.id}/events`, { title: "Service", date, startTime: "10:00", timeZone: "UTC", typeId: type.id, withSet: true })).body;
const setOf = async (one) => (await call(admin, "GET", `/setlists/${(await call(admin, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`)).body.find((found) => found.eventId === one.id).setlistId}`)).body;
check("a date's set starts with them", line(await setOf(event)) === "[Welcome] [Worship] [Message] [Worship]", line(await setOf(event)));
r = await call(admin, "PATCH", `/teams/${team.id}/event-types/${type.id}`, { name: "Sunday service" });
check("changing something else keeps them", r.status === 200 && r.body.segments?.length === 4, `${r.status} ${JSON.stringify(r.body.segments)}`);
await call(admin, "PATCH", `/teams/${team.id}/event-types/${type.id}`, { segments: [] });
check("a set already made keeps its own", (await setOf(event)).segments.length === 4);
finish();
