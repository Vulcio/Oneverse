// Series (issue #612): a theme some events share - an organisation's or a team's, made by their admins,
// with a colour and a picture. A one-off event or one date of a repeating event is in one series or none,
// put there by the admins or the date's set leader, several dates ahead at once from the series' page.
// Anyone who sees a date asks for a new one; the admins make it as asked, changed, or decline, and the one
// who asked is told. An organisation's event is in it once, for every group it needs.
import sharp from "sharp";
import { API, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("Series global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const lead = await user("Series org admin");
const leader = await user("Series set leader");
const member = await user("Series member");
const stranger = await user("Series stranger");
const org = (await call(lead, "POST", "/organizations", { name: `Series church ${stamp}` })).body;
const team = (await call(lead, "POST", "/teams", { name: `Series band ${stamp}` })).body;
await call(lead, "PUT", `/teams/${team.id}/organization`, { organizationId: org.id });
const invite = (await call(lead, "POST", `/teams/${team.id}/invite-links`, { role: "MEMBER" })).body.token;
await call(member, "POST", `/teams/join/${invite}`);
await call(leader, "POST", `/teams/join/${invite}`);
const notes = async (who, kind) => (await call(who, "GET", "/users/me/notifications?limit=100")).body.items.filter((item) => item.kind === kind);

// --- making them
let r = await call(member, "POST", `/organizations/${org.id}/series`, { name: "Advent" });
check("only an organisation's admins make its series", r.status === 403, String(r.status));
r = await call(lead, "POST", `/organizations/${org.id}/series`, { name: "Advent", description: "Waiting for the light", color: "violet" });
const advent = r.body;
check("its admin does: a name, a description, a colour", r.status === 201 && advent.name === "Advent" && advent.color === "violet" && advent.dateCount === 0, JSON.stringify(r.body));
r = await call(lead, "POST", `/organizations/${org.id}/series`, { name: "Advent" });
check("…one of each name", r.status === 409, String(r.status));
r = await call(lead, "POST", `/organizations/${org.id}/series`, { name: "Psalms", color: "nope" });
check("a colour from the palette only", r.status === 400, JSON.stringify(r.body));
const romans = (await call(lead, "POST", `/teams/${team.id}/series`, { name: "Romans" })).body;
check("a team's own series", romans.teamId === team.id && romans.organizationId === null, JSON.stringify(romans));
r = await call(member, "GET", `/teams/${team.id}/series`);
check("its members see the team's and its organisation's, without the requests", r.status === 200 && r.body.series.map((one) => one.name).join() === "Advent,Romans" && !r.body.canManage && r.body.requests.length === 0, JSON.stringify(r.body));
r = await call(stranger, "GET", `/organizations/${org.id}/series`);
check("someone outside doesn't", r.status === 404 || r.status === 403, String(r.status));

// --- its picture
const png = await sharp({ create: { width: 120, height: 80, channels: 3, background: { r: 90, g: 40, b: 200 } } }).png().toBuffer();
const form = new FormData();
form.append("file", new Blob([png], { type: "image/png" }), "advent.png");
const uploaded = await fetch(`${API}/series/${advent.id}/avatar`, { method: "PUT", headers: { Authorization: `Bearer ${lead.bearer}` }, body: form });
const picture = await uploaded.json();
check("a picture, served at its own address", uploaded.status === 200 && /\/series\/.+\/avatar\//.test(picture.avatarUrl), JSON.stringify(picture));
check("…to anyone", (await fetch(picture.avatarUrl)).status === 200);

// --- a team's events in it
const sunday = plus(7);
const oneOff = (await call(lead, "POST", `/teams/${team.id}/events`, { title: "Carols", date: sunday, startTime: "18:00", timeZone: "UTC", parts: [{ part: "DRUMS", count: 1 }] })).body;
const weekly = (await call(lead, "POST", `/teams/${team.id}/events`, { title: "Sunday", date: plus(3), startTime: "10:00", timeZone: "UTC", repeat: { everyWeeks: 1 } })).body;
r = await call(member, "GET", `/event-dates/${oneOff.id}/${sunday}/series`);
check("a member sees a date's series and may only ask", r.status === 200 && r.body.series === null && !r.body.canSet && r.body.canAsk && r.body.options.length === 0, JSON.stringify(r.body));
r = await call(member, "PUT", `/event-dates/${oneOff.id}/${sunday}/series`, { seriesId: romans.id });
check("…and doesn't put it in one", r.status === 403, String(r.status));
await call(lead, "POST", `/teams/${team.id}/events/${oneOff.id}/dates/${sunday}/lineup`, { userId: leader.id, part: "LEAD" });
r = await call(leader, "GET", `/event-dates/${oneOff.id}/${sunday}/series`);
check("its set leader may, from the team's and its organisation's", r.body.canSet && r.body.options.map((one) => one.name).join() === "Advent,Romans", JSON.stringify(r.body));
r = await call(leader, "PUT", `/event-dates/${oneOff.id}/${sunday}/series`, { seriesId: romans.id, part: "Part 1" });
check("…and puts it in one", r.status === 200 && r.body.series?.id === romans.id && r.body.series.part === "Part 1", JSON.stringify(r.body));
r = await call(member, "GET", `/teams/${team.id}/event-dates?from=${sunday}&to=${sunday}`);
check("the calendar shows it", r.body.find((one) => one.eventId === oneOff.id)?.series?.name === "Romans", JSON.stringify(r.body));
r = await call(lead, "PUT", `/event-dates/${oneOff.id}/${sunday}/series`, { seriesId: advent.id });
check("one series at a time: another replaces it", r.body.series?.id === advent.id, JSON.stringify(r.body));
r = await call(lead, "PUT", `/event-dates/${oneOff.id}/${sunday}/series`, { seriesId: null });
check("…or it's taken out", r.body.series === null, JSON.stringify(r.body));

// --- several dates ahead, not in a row
const weeks = [plus(3), plus(17), plus(31)];
r = await call(lead, "GET", `/series/${romans.id}/candidates?from=${plus(0)}`);
check("its admins pick from the coming dates", r.status === 200 && weeks.every((date) => r.body.some((one) => one.eventId === weekly.id && one.date === date)), JSON.stringify(r.body).slice(0, 400));
r = await call(member, "POST", `/series/${romans.id}/dates`, { dates: [{ eventId: weekly.id, date: weeks[0] }] });
check("a member doesn't add dates", r.status === 403, String(r.status));
r = await call(lead, "POST", `/series/${romans.id}/dates`, { dates: weeks.map((date) => ({ eventId: weekly.id, date })) });
check("three dates of a repeating event at once", r.status === 201 && r.body.dates.map((one) => one.date).join() === weeks.join() && r.body.dateCount === 3, JSON.stringify(r.body));
r = await call(member, "GET", `/teams/${team.id}/event-dates?from=${plus(0)}&to=${plus(35)}`);
const inRomans = r.body.filter((one) => one.eventId === weekly.id && one.series?.id === romans.id).map((one) => one.date);
check("…only those dates, the others not", inRomans.join() === weeks.join(), JSON.stringify(inRomans));
r = await call(member, "GET", `/series/${romans.id}`);
check("its page lists them for its members, each opening its date", r.status === 200 && r.body.dates.length === 3 && r.body.dates.every((one) => one.eventId === weekly.id), JSON.stringify(r.body));
r = await call(stranger, "GET", `/series/${romans.id}`);
check("…not for someone outside", r.status === 404 || r.status === 403, String(r.status));

// --- an organisation's event: once, for all its groups
const welcome = (await call(lead, "POST", `/organizations/${org.id}/groups`, { name: `Welcome ${stamp}` })).body;
const christmas = plus(10);
const orgEvent = (await call(lead, "POST", `/organizations/${org.id}/events`, { title: "Christmas Eve", date: christmas, startTime: "19:00", durationMinutes: 90, timeZone: "UTC", hostUserId: lead.id, needs: [{ teamId: team.id }, { teamId: welcome.id }] })).body;
r = await call(lead, "PUT", `/event-dates/${orgEvent.id}/${christmas}/series`, { seriesId: romans.id });
check("an organisation's event takes only the organisation's series", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "PUT", `/event-dates/${orgEvent.id}/${christmas}/series`, { seriesId: advent.id });
check("…named by its own id", r.status === 200 && r.body.series?.id === advent.id, JSON.stringify(r.body));
const groupDates = sql(`select count(*) from "TeamEventDate" d join "TeamEvent" e on e.id = d."eventId" where e."organizationEventId" = '${orgEvent.id}' and d."seriesId" = '${advent.id}'`);
check("…written on every group's date", groupDates === "2", groupDates);
r = await call(lead, "GET", `/series/${advent.id}`);
check("…and in the series once", r.body.dateCount === 1 && r.body.dates.length === 1 && r.body.dates[0].title === "Christmas Eve", JSON.stringify(r.body));
r = await call(lead, "GET", `/organizations/${org.id}/event-dates?from=${christmas}&to=${christmas}`);
check("the organisation's events show it", r.body.find((one) => one.eventId === orgEvent.id)?.series?.name === "Advent", JSON.stringify(r.body));

// --- asking for one
const easter = plus(14);
const service = (await call(lead, "POST", `/teams/${team.id}/events`, { title: "Easter", date: easter, startTime: "10:00", timeZone: "UTC" })).body;
r = await call(member, "POST", `/event-dates/${service.id}/${easter}/series-requests`, { name: "Resurrection", description: "Three weeks" });
const asked = r.body;
check("a member asks for a new series for a date", r.status === 201 && asked.name === "Resurrection", JSON.stringify(r.body));
r = await call(member, "POST", `/event-dates/${service.id}/${easter}/series-requests`, { name: "Again" });
check("…once per date", r.status === 409, String(r.status));
const told = (await notes(lead, "SERIES_REQUESTED")).find((one) => one.data.series === "Resurrection");
check("the team's admins are told", told?.url === `/teams/${team.id}#series`, JSON.stringify(told));
r = await call(lead, "GET", `/teams/${team.id}/series`);
check("…and see it waiting", r.body.canManage && r.body.requests.some((one) => one.id === asked.id && one.eventId === service.id && one.date === easter), JSON.stringify(r.body.requests));
r = await call(member, "POST", `/series-requests/${asked.id}/decide`, { accept: true });
check("a member doesn't answer it", r.status === 403, String(r.status));
r = await call(lead, "POST", `/series-requests/${asked.id}/decide`, { accept: true, name: "Risen", color: "amber" });
check("its admin makes it, changed", r.status === 201 && r.body.name === "Risen" && r.body.color === "amber" && r.body.teamId === team.id, JSON.stringify(r.body));
r = await call(member, "GET", `/event-dates/${service.id}/${easter}/series`);
check("…with the date in it", r.body.series?.name === "Risen" && r.body.asked.length === 0, JSON.stringify(r.body));
const accepted = (await notes(member, "SERIES_ACCEPTED"))[0];
check("who asked is told, with a link to it", accepted?.data.series === "Risen" && accepted.url.startsWith("/series/"), JSON.stringify(accepted));
const again = (await call(member, "POST", `/event-dates/${oneOff.id}/${sunday}/series-requests`, { name: "Joy" })).body;
r = await call(lead, "POST", `/series-requests/${again.id}/decide`, { accept: false });
check("or declines it", r.status === 201 && (await notes(member, "SERIES_DECLINED")).some((one) => one.data.series === "Joy"), JSON.stringify(r.body));
const takeBack = (await call(member, "POST", `/event-dates/${oneOff.id}/${sunday}/series-requests`, { name: "Hope" })).body;
r = await call(member, "DELETE", `/series-requests/${takeBack.id}`);
check("who asked takes it back", r.status === 204 && (await call(lead, "GET", `/teams/${team.id}/series`)).body.requests.every((one) => one.id !== takeBack.id), String(r.status));

// --- changing and deleting
r = await call(lead, "PATCH", `/series/${romans.id}`, { name: "Romans 1-8", description: null });
check("its admin renames it", r.status === 200 && r.body.name === "Romans 1-8", JSON.stringify(r.body));
r = await call(member, "DELETE", `/series/${advent.id}`);
check("a member doesn't delete it", r.status === 403, String(r.status));
r = await call(lead, "DELETE", `/series/${advent.id}`);
check("its admin does", r.status === 204, String(r.status));
r = await call(lead, "GET", `/organizations/${org.id}/event-dates?from=${christmas}&to=${christmas}`);
const kept = r.body.find((one) => one.eventId === orgEvent.id);
check("…its events stay, in no series", kept && !kept.series, JSON.stringify(kept));
check("…and its picture goes", (await fetch(picture.avatarUrl)).status === 404);

finish();
