// A church whose services are in the play record (issue #1077), for api/sung and web/sung.
import { api, call, sql, stamp, user } from "./harness.mjs";

export const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

/**
 * An organisation with a team that plays its services, its songs in a songbook of
 * the organisation's: Often (sung 4 times lately, 5 in all), Old (3 times, long ago),
 * Fresh (never); and a set of the organisation's to fill.
 */
export async function sungChurch() {
  const admin = await user("sung global admin");
  sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
  const lead = await user("sung lead");
  await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
  const org = await api(lead, "POST", "/organizations", { name: `Sung church ${stamp}` });
  const music = await api(lead, "POST", `/organizations/${org.id}/groups`, { name: `Sung music ${stamp}`, usesSongverse: true, adminUserId: lead.id });
  const song = (title) => api(lead, "POST", "/song-versions", { artists: ["Test Artist"], title: `${title} ${stamp}`, language: "en", teamId: music.id });
  const [often, old, fresh] = [await song("Often"), await song("Old"), await song("Fresh")];
  /** A song sung `ago` days ago, in a service of the church's or, on its own, the team's. */
  let plays = 0;
  const sung = (one, ago, { church = true, type = null, teamId = music.id } = {}) =>
    sql(
      `insert into "SongPlay" (id, "teamId", "organizationId", date, "songVersionId", "workId", title, "typeName", key, source) select 'sp${stamp}${plays++}', '${teamId}', ${church ? `'${org.id}'` : "null"}, '${day(-ago)}', v.id, v."workId", v.title, ${type ? `'${type}'` : "null"}, 'G', 'IMPORT' from "SongVersion" v where v.id='${one.id}'`,
    );
  for (const ago of [7, 14, 30, 100]) sung(often, ago, { type: "Sunday service" });
  sung(often, 500);
  for (const ago of [400, 420, 500]) sung(old, ago);
  const next = await api(lead, "POST", "/setlists", { name: `Next service ${stamp}`, organizationId: org.id, editorTeamIds: [music.id], eventDate: day(5) });
  return { admin, lead, org, music, often, old, fresh, next, sung };
}
