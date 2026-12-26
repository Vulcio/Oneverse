// Events' pictures (issue #947): a team's event has one, one of its dates its own, and an event type one for its
// events without; an organisation's event too, on every group's date. Without one, a date shows its event's, its
// series' or its type's. Uploaded, made smaller and never counted, or picked from Media, cropped as it is there and
// "used in" there. Its admins change it, whoever sees the event sees it, calendars have it, and its file goes with it.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

// From when it starts, so a run over midnight keeps its dates.
const started = Date.now();
const plus = (days) => new Date(started + days * 86_400_000).toISOString().slice(0, 10);
const leader = await user("Picture leader");
const member = await user("Picture member");
const outsider = await user("Picture outsider");
const admin = await user("Picture admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = await api(leader, "POST", "/organizations", { name: `Picture church ${stamp}` });
const group = (name) => api(leader, "POST", `/organizations/${org.id}/groups`, { name: `${name} ${stamp}`, adminUserId: leader.id });
const youth = await group("Youth");
const kids = await group("Kids");
sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omep${member.id}', '${org.id}', '${member.id}', 'MEMBER', now(), now())`);
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmep${member.id}', '${youth.id}', '${member.id}', 'MEMBER', now(), now())`);

const tmp = mkdtempSync("/tmp/event-pictures-");
/** Left half one colour, right half another; each run's own, by a size nothing else has. */
const picture = (left, right, w = 2400, h = 1200) => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `color=${left}:size=${w / 2}x${h}`, "-f", "lavfi", "-i", `color=${right}:size=${w / 2}x${h}`, "-filter_complex", `[0][1]hstack,drawbox=x=0:y=${stamp % h}:w=8:h=8:color=white:t=fill`, "-frames:v", "1", `${tmp}/p.png`]);
  return readFileSync(`${tmp}/p.png`);
};
const send = async (who, method, path, bytes, type = "image/png") => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), "Poster.png");
  const answer = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return { status: answer.status, body: await answer.json().catch(() => null) };
};
/** An image as anyone gets it: its size, and the colour of its middle. */
const seen = async (address) => {
  const answer = await fetch(address);
  if (!answer.ok) return { status: answer.status };
  const file = `${tmp}/seen.webp`;
  const { writeFileSync } = await import("node:fs");
  writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
  const [width, height] = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim().split(",").map(Number);
  const [r, , b] = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-vf", "crop=2:2,format=rgb24", "-frames:v", "1", "-f", "rawvideo", "-"]);
  return { status: 200, width, height, red: r > 128, blue: b > 128, type: answer.headers.get("content-type"), cache: answer.headers.get("cache-control") };
};
const stored = (key) => Number(sql(`select (select count(*) from "TeamEvent" where "pictureStorageKey"='${key}') + (select count(*) from "TeamEventDate" where "pictureStorageKey"='${key}')`));
const keyOf = (address) => new URL(address).pathname.split("/").at(-1);

const at = (title, days, fields = {}) => ({ title, date: plus(days), startTime: "18:00", durationMinutes: 60, timeZone: "UTC", ...fields });
const type = await api(leader, "POST", `/teams/${youth.id}/event-types`, { name: "Youth night", onScreens: true });
const night = await api(leader, "POST", `/teams/${youth.id}/events`, at("Youth night", 2, { typeId: type.id, onScreens: true, repeat: { everyWeeks: 1, until: plus(16) } }));
const path = (days, id = night.id) => `/event-dates/${id}/${plus(days)}/picture`;

// --- where a date's comes from
let r = await call(member, "GET", path(2));
check("an event starts without a picture", r.status === 200 && r.body.picture === null && r.body.from === null && r.body.repeats && !r.body.canSet, JSON.stringify(r.body));
r = await send(leader, "PUT", `/event-types/${type.id}/picture`, picture("red", "red"));
check("a type's is its events' without one", r.status === 200 && (await api(member, "GET", path(2))).from === "type" && (await api(leader, "GET", `/teams/${youth.id}/event-types`))[0].picture?.small === r.body.picture.small, JSON.stringify(r.body));
const series = await api(leader, "POST", `/teams/${youth.id}/series`, { name: `Advent ${stamp}` });
await send(leader, "PUT", `/series/${series.id}/avatar`, picture("green", "green"));
await api(leader, "PUT", `/event-dates/${night.id}/${plus(9)}/series`, { seriesId: series.id });
check("a series' comes before it", (await api(member, "GET", path(9))).from === "series" && (await api(member, "GET", path(2))).from === "type");
r = await send(leader, "PUT", `${path(2)}?whole=true`, picture("blue", "blue"));
const whole = r.body.event;
check("the event's own before those, on every date", r.status === 200 && r.body.from === "event" && (await api(member, "GET", path(9))).from === "event", JSON.stringify(r.body));
r = await send(leader, "PUT", `${path(9)}?whole=false`, picture("red", "blue"));
const own = r.body.date;
check("one date's own before all, there only", r.status === 200 && r.body.from === "date" && r.body.event?.small === whole.small && (await api(member, "GET", path(2))).from === "event", JSON.stringify(r.body));

// --- as it's served
let image = await seen(own.large);
check("made smaller, kept whole, and shown to anyone with its address, for good", image.width === 1536 && image.height === 768 && image.type === "image/webp" && image.cache.includes("immutable"), JSON.stringify(image));
image = await seen(own.small);
check("…and small for a list", image.width === 256 && image.height === 128, JSON.stringify(image));
check("an address made up shows nothing", (await seen(own.small.replace(keyOf(own.small), keyOf(whole.small)))).status === 404 && (await seen(own.small.replace("/dates/", "/things/"))).status === 404);

// --- who
check("a member sees it but doesn't change it", (await send(member, "PUT", `${path(2)}?whole=true`, picture("red", "red"))).status === 403 && (await call(member, "DELETE", `${path(2)}?whole=true`)).status === 403 && (await send(member, "PUT", `/event-types/${type.id}/picture`, picture("red", "red"))).status === 403);
check("someone else sees nothing", (await call(outsider, "GET", path(2))).status === 404);
check("a file that isn't an image is refused", (await send(leader, "PUT", `${path(2)}?whole=true`, Buffer.from("<svg/>"), "image/svg+xml")).status === 415);

// --- calendars
const calendar = async (body = { teamId: youth.id }) => (await api(leader, "POST", "/deck-calendars/preview", body)).events;
let events = await calendar();
check("calendars have each date's", JSON.stringify(events.map((one) => one.picture?.small)) === JSON.stringify([whole.small, own.small, whole.small]), JSON.stringify(events.map((one) => one.picture)));

// --- from Media
r = await send(leader, "POST", `/media?teamId=${youth.id}`, picture("red", "blue", 800, 400));
const kept = r.body;
await api(leader, "PATCH", `/media/${kept.id}`, { use: { crop: { l: 0.5, t: 0, r: 0, b: 0 }, focus: { x: 0.8, y: 0.3 } } });
r = await call(leader, "PUT", `${path(2)}/from-media?whole=true`, { mediaId: kept.id });
image = await seen(r.body.event.large);
check("one of Media's, cropped and centred as it is there", r.status === 200 && image.width === 400 && image.height === 400 && image.blue && !image.red && r.body.event.focus.x === 0.8, JSON.stringify([r.body, image]));
check("…the file it replaced is gone", (await seen(whole.small)).status === 404 && stored(keyOf(whole.small)) === 0);
check("…and Media says where it's used", (await api(leader, "GET", `/media/${kept.id}`)).uses.events.map((one) => one.name).join() === "Youth night" && !(await api(leader, "GET", `/media?teamId=${youth.id}&unused=true`)).items.some((one) => one.id === kept.id));
check("nobody uses what they don't see", (await call(outsider, "PUT", `${path(2)}/from-media?whole=true`, { mediaId: kept.id })).status === 404);

// --- moved, removed
await api(leader, "POST", `/teams/${youth.id}/events/${night.id}/dates/${plus(9)}/move`, { to: plus(10) });
const moved = await call(leader, "GET", path(10));
check("a date moved keeps its picture", moved.status === 200 && moved.body.from === "date", JSON.stringify(moved.body));
r = await call(leader, "DELETE", `${path(10)}?whole=false`);
check("removed, its event's shows again", r.status === 200 && r.body.date === null && r.body.from === "event" && (await seen(own.small)).status === 404, JSON.stringify(r.body));

// --- an organisation's event
const lunch = await api(leader, "POST", `/organizations/${org.id}/events`, at("Christmas lunch", 6, { hostUserId: leader.id, onScreens: true, needs: [{ teamId: youth.id, parts: [] }, { teamId: kids.id, parts: [] }] }));
r = await send(leader, "PUT", `${path(6, lunch.id)}?whole=true`, picture("blue", "red"));
check("an organisation's event has one, once for its groups", r.status === 200 && r.body.organizationId === org.id && r.body.teamId === null, JSON.stringify(r.body));
const lunchPicture = r.body.event;
events = await calendar({ organizationId: org.id });
const part = sql(`select id from "TeamEvent" where "organizationEventId"='${lunch.id}' and "teamId"='${youth.id}'`);
check("…on its calendar and on each group's page", events[0]?.picture?.small === lunchPicture.small && (await api(member, "GET", path(6, part))).picture?.small === lunchPicture.small, JSON.stringify(events));
r = await send(leader, "PUT", `${path(6, part)}?whole=false`, picture("green", "red"));
check("one date's own is on every group's", r.status === 200 && sql(`select count(distinct d."pictureStorageKey") || '/' || count(*) from "TeamEventDate" d join "TeamEvent" e on e.id = d."eventId" where e."organizationEventId"='${lunch.id}' and d."pictureStorageKey" is not null`) === "1/2", JSON.stringify(r.body));
await call(leader, "DELETE", `/organizations/${org.id}/events/${lunch.id}`);
check("deleted, its pictures go with it", (await seen(lunchPicture.small)).status === 404 && (await seen(r.body.date.small)).status === 404);
await call(leader, "DELETE", `/teams/${youth.id}/events/${night.id}`);
check("…Media keeps its own", (await seen((await api(leader, "GET", `/media/${kept.id}`)).url)).status === 200);

finish();
