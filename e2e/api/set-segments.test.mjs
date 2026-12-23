// Segments of a set (issue #887): headings in its running order, each
// item in the one above it. Added, renamed, moved with what's in them,
// removed without it; an item goes in the one it's added to; an app that
// knows nothing of them still reorders the items; an event type's usual ones
// start each of its dates' sets. One given to a team: its editors change what's
// in it and nothing else, and its members see the set.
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

// --- a segment that belongs to a team
const join = (teamId, person, role) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('sg${role}${person.id.slice(0, 8)}${stamp}', '${teamId}', '${person.id}', '${role}', now(), now())`);
const news = (await call(admin, "POST", "/teams", { name: `News ${stamp}` })).body;
const stranger = (await call(await user("Segments stranger"), "POST", "/teams", { name: `Elsewhere ${stamp}` })).body;
sql(`insert into "Organization" (id, name, slug, "createdAt", "updatedAt") values ('sgorg${stamp}', 'Segments org ${stamp}', 'sgorg${stamp}', now(), now())`);
sql(`update "Team" set "organizationId" = 'sgorg${stamp}' where id in ('${team.id}', '${news.id}')`);
const editor = await user("Segments editor");
const reader = await user("Segments reader");
join(news.id, editor, "ADMIN");
join(news.id, reader, "MEMBER");
check("before: the other team doesn't see the set", (await call(reader, "GET", base)).status === 404);
r = await call(admin, "GET", `${base}/segment-teams`);
check("the teams it may belong to: the set's and its organisation's", r.status === 200 && r.body.some((one) => one.id === team.id) && r.body.some((one) => one.id === news.id) && !r.body.some((one) => one.id === stranger.id), JSON.stringify(r.body));
r = await segment("News", { teamId: news.id });
const newsSegment = r.body.segments.at(-1);
check("a segment given to a team", r.status === 201 && newsSegment.team?.name === `News ${stamp}` && newsSegment.canEdit === true, JSON.stringify(r.body.segments));
check("…not to a team from elsewhere", (await segment("No", { teamId: stranger.id })).status === 400 && (await call(admin, "PATCH", `${base}/segments/${newsSegment.id}`, { teamId: stranger.id })).status === 400);
r = await call(reader, "GET", base);
check("its members see the set, and change nothing", r.status === 200 && r.body.canEdit === false && r.body.isGuest === false && r.body.segments.every((one) => !one.canEdit), JSON.stringify(r.body.segments));
check("…it's in their list", (await call(reader, "GET", "/setlists")).body.some((one) => one.id === set.id && !one.isGuest));
check("…nor adds to it", (await call(reader, "POST", `${base}/items`, { text: { title: "no", body: "no" }, segmentId: newsSegment.id })).status === 403);
r = await call(editor, "GET", base);
check("its editors may change that one alone", r.body.canEdit === false && r.body.segments.filter((one) => one.canEdit).map((one) => one.id).join() === newsSegment.id, JSON.stringify(r.body.segments));
const put = (title, extra = {}) => call(editor, "POST", `${base}/items`, { text: { title, body: title }, ...extra });
r = await put("n1");
check("what they add goes in it", r.status === 201 && line(r.body).endsWith("[News] n1"), `${r.status} ${line(r.body)}`);
r = await put("n2", { segmentId: newsSegment.id });
const closing = r.body.segments.find((one) => one.name === "Closing").id;
const ids = Object.fromEntries(r.body.items.map((item) => [item.text.title, item.id]));
check("…not in another segment, nor beside what's in one", (await put("x", { segmentId: closing })).status === 403 && (await put("x", { afterItemId: ids.a })).status === 403);
check("they change and take out what's in it", (await call(editor, "PATCH", `${base}/items/${ids.n1}`, { notes: "Short" })).status === 200 && (await call(editor, "DELETE", `${base}/items/${ids.n1}`)).status === 200);
check("…nothing else", (await call(editor, "PATCH", `${base}/items/${ids.a}`, { notes: "No" })).status === 403 && (await call(editor, "DELETE", `${base}/items/${ids.a}`)).status === 403);
r = await put("n3");
ids.n3 = r.body.items.at(-1).id;
r = await call(editor, "PUT", `${base}/items/order`, { itemIds: [ids.a, ids.c, ids.e, closing, ids.d, ids.b, newsSegment.id, ids.n3, ids.n2] });
check("they put it in order", r.status === 200 && line(r.body) === "a c e [Closing] d b [News] n3 n2", `${r.status} ${line(r.body)}`);
const orders = [
  [ids.c, ids.a, ids.e, closing, ids.d, ids.b, newsSegment.id, ids.n3, ids.n2],
  [ids.a, ids.c, ids.e, closing, ids.d, ids.b, ids.n3, newsSegment.id, ids.n2],
  [ids.a, ids.c, ids.e, closing, ids.d, newsSegment.id, ids.b, ids.n3, ids.n2],
  [ids.a, ids.c, ids.e, newsSegment.id, ids.n3, ids.n2, closing, ids.d, ids.b],
];
const moved = await Promise.all(orders.map((itemIds) => call(editor, "PUT", `${base}/items/order`, { itemIds })));
check("…and move nothing in, out or around it", moved.every((one) => one.status === 403) && line(await read()) === "a c e [Closing] d b [News] n3 n2", moved.map((one) => one.status).join());
check("they don't rename it, give it away or add one", (await call(editor, "PATCH", `${base}/segments/${newsSegment.id}`, { name: "Mine" })).status === 403 && (await call(editor, "POST", `${base}/segments`, { name: "Mine" })).status === 403 && (await call(editor, "GET", `${base}/segment-teams`)).status === 403);

// Its team's own song, which the set's team can't read: shared in the set by who adds it.
const song = (await call(editor, "POST", "/song-versions", { title: `News song ${stamp}`, language: "en", artists: ["Someone"], content: "[G]Hello\n", contentFormat: "CHORDPRO", teamId: news.id })).body;
r = await call(editor, "POST", `${base}/items`, { songVersionId: song.id });
check("their team's song goes in it", r.status === 201 && r.body.items.at(-1).song?.title === `News song ${stamp}`, `${r.status} ${JSON.stringify(r.body.message ?? r.body.items?.at(-1)?.song)}`);
r = await read();
check("…read in the set by the set's team", r.items.at(-1).song?.title === `News song ${stamp}`, JSON.stringify(r.items.at(-1).song));
const found = await call(editor, "GET", `/song-versions?addableTo=${set.id}&q=${encodeURIComponent(`News song ${stamp}`)}`);
check("…and is found when adding to the set", found.body.items?.some((one) => one.id === song.id), JSON.stringify(found.body).slice(0, 200));

sql(`delete from "TeamMembership" where "teamId" = '${news.id}' and "userId" = '${admin.id}'`);
sql(`update "Team" set joining = 'HIDDEN' where id = '${news.id}'`);
check("a hidden team isn't named to who doesn't see it", (await read()).segments.at(-1).team === null && (await call(editor, "GET", base)).body.segments.at(-1).team?.id === news.id && !(await call(admin, "GET", `${base}/segment-teams`)).body.some((one) => one.id === news.id));
r = await call(admin, "PATCH", `${base}/segments/${newsSegment.id}`, { name: "News" });
check("…and keeps its segment", (await call(editor, "GET", base)).body.segments.at(-1).canEdit === true);
sql(`update "Team" set joining = 'INVITE' where id = '${news.id}'`);
r = await call(admin, "PATCH", `${base}/segments/${newsSegment.id}`, { teamId: null });
check("taken back: nobody's in particular", r.status === 200 && r.body.segments.at(-1).team === null && r.body.segments.at(-1).name === "News", JSON.stringify(r.body.segments));
check("…its team no longer sees the set", (await call(editor, "GET", base)).status === 404);

// An event type's: the team's, on each new date.
r = await call(admin, "PATCH", `/teams/${team.id}/event-types/${type.id}`, { segments: [{ name: "Welcome" }, { name: "News", teamId: news.id }] });
check("an event type's segment names its team", r.status === 200 && r.body.segments?.[1]?.teamId === news.id, JSON.stringify(r.body.segments ?? r.body));
check("…not one from elsewhere", (await call(admin, "PATCH", `/teams/${team.id}/event-types/${type.id}`, { segments: [{ name: "News", teamId: stranger.id }] })).status === 400);
const later = (await call(admin, "POST", `/teams/${team.id}/events`, { title: "Second", date, startTime: "18:00", timeZone: "UTC", typeId: type.id, withSet: true })).body;
const second = await setOf(later);
check("each new date's set gives it to that team", line(second) === "[Welcome] [News]" && second.segments[1].team?.id === news.id, JSON.stringify(second.segments));
check("…whose editors see it and change that part", (await call(editor, "GET", `/setlists/${second.id}`)).body.segments?.[1]?.canEdit === true);
sql(`delete from "Team" where id = '${news.id}'`);
check("a team deleted: its segment stays, nobody's", (await setOf(later)).segments[1].team === null);
r = (await call(admin, "POST", `/teams/${team.id}/events`, { title: "Third", date, startTime: "20:00", timeZone: "UTC", typeId: type.id, withSet: true })).body;
check("…and new dates still start with it", line(await setOf(r)) === "[Welcome] [News]");
finish();
