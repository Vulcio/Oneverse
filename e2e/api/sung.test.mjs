// How often songs are sung (issue #1077): counted by date for a team or an organisation's
// own sets, said beside each song that can go in a set, filtered, on a song, and in statistics.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { day, sungChurch } from "../lib/sung-church.mjs";

const { admin, lead, org, music, often, old, fresh, next, sung } = await sungChurch();
const outsider = await user("sung outsider");
const until = async (test) => {
  for (let i = 0; i < 40; i++) {
    if (test()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
};
// The same date twice, by another group: once. A prayer evening of the team's own: the team's only.
const youth = await api(lead, "POST", `/organizations/${org.id}/groups`, { name: `Sung youth ${stamp}`, usesSongverse: true, adminUserId: lead.id });
sung(often, 7, { teamId: youth.id });
sung(fresh, 20, { church: false });

const list = async (query) => (await api(lead, "GET", `/song-versions?addableTo=${next.id}&${query}`)).items;
const titles = (songs) => songs.map((song) => song.title.split(" ")[0]).join();

// --- Adding to the organisation's set
let songs = await list(`q=${stamp}`);
const of = (song, among = songs) => among.find((one) => one.id === song.id)?.sung;
check("each song says how often the church sang it, a date once", of(often)?.last6Months === 4 && of(often).last12Months === 4 && of(often).total === 5 && of(often).last === day(-7), JSON.stringify(of(often)));
check("…one not sung for long: its last date, and how often in all", of(old)?.last6Months === 0 && of(old).total === 3 && of(old).last === day(-400), JSON.stringify(of(old)));
check("…one its services never sang is new, though the team sang it elsewhere", of(fresh)?.total === 0 && of(fresh).isNew === true && of(fresh).since === day(-500), JSON.stringify(of(fresh)));
check("most sung: those of the last 12 months, the most first", titles(await list("sung=most")) === "Often");
check("not lately: those not sung in 6 months", titles(await list("sung=notLately")) === "Old");
check("never sung: the others", titles(await list(`sung=never&q=${stamp}`)) === "Fresh");
let r = await call(lead, "GET", "/song-versions?sung=most");
check("a filter needs the set", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "GET", `/song-versions?addableTo=${next.id}&sung=sometimes`);
check("…and one there is", r.status === 400, JSON.stringify(r.body));

// --- In a set
const teamSet = await api(lead, "POST", "/setlists", { name: `Team set ${stamp}`, teamId: music.id, eventDate: day(6) });
const mine = await api(lead, "POST", "/setlists", { name: `Mine ${stamp}`, eventDate: day(6) });
for (const song of [often, fresh]) {
  await api(lead, "POST", `/setlists/${next.id}/items`, { songVersionId: song.id });
  await api(lead, "POST", `/setlists/${teamSet.id}/items`, { songVersionId: song.id });
  await api(lead, "POST", `/setlists/${mine.id}/items`, { songVersionId: song.id });
}
const items = async (set) => (await api(lead, "GET", `/setlists/${set.id}`)).items;
const inSet = (all, song) => all.find((item) => item.song?.id === song.id)?.sung;
let shown = await items(next);
check("a set's songs say it too", inSet(shown, often)?.last6Months === 4 && inSet(shown, fresh)?.isNew === true, JSON.stringify(shown.map((item) => item.sung)));
shown = await items(teamSet);
check("a team's set counts the team's own sets as well", inSet(shown, fresh)?.total === 1 && inSet(shown, fresh).isNew === false, JSON.stringify(inSet(shown, fresh)));
check("one's own set says nothing", (await items(mine)).every((item) => item.sung === undefined));
sql(`update "Setlist" set "eventDate"='${day(-14)}' where id='${next.id}'`);
shown = await items(next);
check("a past set counts what was sung before it", inSet(shown, often)?.last6Months === 2 && inSet(shown, often).last === day(-30), JSON.stringify(inSet(shown, often)));
sql(`update "Setlist" set "eventDate"='${day(5)}' where id='${next.id}'`);
const forSong = await api(lead, "GET", `/setlists/for-song/${old.id}`);
check("Add to set says it for the organisation's set", forSong.find((set) => set.id === next.id)?.sung?.total === 3, JSON.stringify(forSong.find((set) => set.id === next.id)?.sung));

// --- A set dated by hand goes in the record once its date has passed
const byHand = await api(lead, "POST", "/setlists", { name: `By hand ${stamp}`, organizationId: org.id, editorTeamIds: [music.id], eventDate: day(1) });
await api(lead, "POST", `/setlists/${byHand.id}/items`, { songVersionId: fresh.id });
sql(`update "Setlist" set "eventDate"='${day(-3)}' where id='${byHand.id}'`);
await call(admin, "POST", "/admin/jobs/run/record-plays");
const recorded = () => sql(`select string_agg("teamId" || ' ' || "organizationId", ',') from "SongPlay" where "setlistId"='${byHand.id}'`);
check("a set dated by hand is recorded once it's over, as the organisation's", await until(() => recorded() === `${music.id} ${org.id}`), recorded());
check("…so its song isn't new any more", of(fresh, await list(`q=${stamp}`))?.total === 1);

// --- A song, and statistics
r = await call(lead, "GET", `/song-versions/${often.id}/sung`);
const church = r.body.find?.((one) => one.by.id === org.id);
check("a song's page: by whom, over 3, 6 and 12 months", church?.by.kind === "organization" && church.last3Months === 3 && church.last12Months === 4 && church.first === day(-500), JSON.stringify(r.body).slice(0, 600));
check("…month by month, by event type, in which key, on which dates", church?.months.length === 12 && church.months.reduce((sum, month) => sum + month.count, 0) === 4 && church.types[0]?.name === "Sunday service" && church.types[0].count === 4 && church.usualKey === "G" && church.dates.length === 5, JSON.stringify(church));
check("…only for who sees the song", (await call(outsider, "GET", `/song-versions/${often.id}/sung`)).status === 403);
const scopes = await api(lead, "GET", "/sung/scopes");
check("one's organisations and teams with a record", scopes.map((scope) => scope.id).join() === [org.id, music.id, youth.id].join(), JSON.stringify(scopes));
const year = await api(lead, "GET", `/sung/statistics?organizationId=${org.id}&months=12`);
check("statistics: the most sung, over the period", year.most[0]?.songVersionId === often.id && year.most[0].count === 4 && year.most[0].total === 5 && year.dates === 5 && year.songs === 2, JSON.stringify(year));
check("…sung for the first time, and not lately", titles(year.firstTimes) === "Fresh" && titles(year.notLately) === "Old", JSON.stringify([year.firstTimes, year.notLately]));
const all = await api(lead, "GET", `/sung/statistics?organizationId=${org.id}`);
check("…or since the record begins", all.from === null && all.most[0]?.count === 5 && all.songs === 3, JSON.stringify(all.most));
const typed = await api(lead, "GET", `/sung/statistics?organizationId=${org.id}&months=12&type=Sunday%20service`);
check("…for one event type", typed.songs === 1 && typed.dates === 4 && typed.types.join() === "Sunday service" && typed.firstTimes.length === 0, JSON.stringify(typed));
check("nobody else's", (await call(outsider, "GET", `/sung/statistics?organizationId=${org.id}`)).status === 404 && (await api(outsider, "GET", "/sung/scopes")).length === 0);
check("one team or one organisation", (await call(lead, "GET", "/sung/statistics")).status === 400);

finish();
