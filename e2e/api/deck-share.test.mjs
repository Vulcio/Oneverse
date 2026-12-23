// One's own presentation in a team's set (issue #898): asked whether to share
// it or move it to the team. Shared, who changes the set - or the segment it's
// in - changes its slides while it's there, and nothing else of it: not whose
// it is, nor whether it's kept. Moved, it's the team's.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Deckshare admin");
const maker = await user("Deckshare maker");
const member = await user("Deckshare member");
const outsider = await user("Deckshare outsider");
const team = await api(admin, "POST", "/teams", { name: `Deckshare team ${stamp}` });
const other = await api(maker, "POST", "/teams", { name: `Deckshare other ${stamp}` });
const join = (teamId, who, role) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmds${teamId}${who.id}', '${teamId}', '${who.id}', '${role}', now(), now())`);
join(team.id, maker, "ADMIN");
join(team.id, member, "MEMBER");
const set = await api(admin, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: team.id });
const items = `/setlists/${set.id}/items`;
const newDeck = (who, name) => api(who, "POST", "/decks", { name });
const rename = (who, deck, name) => call(who, "PATCH", `/decks/${deck.id}`, { name });
const own = (deck) => sql(`select "ownerScope" from "Deck" where id='${deck.id}'`);

// --- asked, then shared
const talk = await newDeck(maker, "Talk");
let r = await call(maker, "POST", items, { deckId: talk.id });
check("one's own in a team's set is asked about first", r.status === 409 && r.body.code === "DECK_NOT_SHARED" && r.body.team?.id === team.id && r.body.canMove === true, JSON.stringify(r.body));
check("…and isn't in it", (await api(maker, "GET", `/setlists/${set.id}`)).items.length === 0);
check("before that, the set's other admin can't open it", (await call(admin, "GET", `/decks/${talk.id}`)).status === 404);
r = await call(maker, "POST", items, { deckId: talk.id, teamAccess: "share" });
const item = r.body.items?.find((one) => one.deck?.id === talk.id);
check("shared, it's in the set and stays theirs", r.status === 201 && !!item && own(talk) === "USER", JSON.stringify(r.body));
r = await call(admin, "GET", `/decks/${talk.id}`);
check("who changes the set opens it to change it, not to manage it", r.status === 200 && r.body.canEdit === true && r.body.canManage === false, JSON.stringify([r.status, r.body.canEdit, r.body.canManage]));
r = await call(admin, "PATCH", `/decks/${talk.id}`, { document: { ...r.body.document, slides: [...r.body.document.slides, { id: "sld_fixed", elements: [] }] } });
check("…and saves its slides", r.status === 200 && r.body.document.slides.some((slide) => slide.id === "sld_fixed") && r.body.canEdit && r.body.canManage === false, JSON.stringify(r.body).slice(0, 300));
check("…what it was before kept in its history", (await api(maker, "GET", `/decks/${talk.id}/history`)).length === 1);
const picture = new FormData();
picture.append("file", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")], { type: "image/png" }), "dot.png");
check("…and adds a picture", (await fetch(`${API}/decks/${talk.id}/files?kind=picture`, { method: "POST", headers: { Authorization: `Bearer ${admin.bearer}` }, body: picture })).status === 201);
const file = await fetch((await api(admin, "POST", `/decks/${talk.id}/download`)).url);
check("…and downloads it as a file", file.status === 200 && Buffer.from(await file.arrayBuffer()).subarray(0, 2).toString() === "PK", String(file.status));
check("they can't delete it", (await call(admin, "DELETE", `/decks/${talk.id}`)).status === 403);
check("…nor give it away", (await call(admin, "PUT", `/decks/${talk.id}/owner`, { teamId: team.id })).status === 403);
check("…nor put it away", (await call(admin, "PATCH", `/decks/${talk.id}`, { archived: true })).status === 403);
check("its owner still does", (await api(maker, "GET", `/decks/${talk.id}`)).canManage === true);
check("it isn't in their list of presentations", !(await api(admin, "GET", "/decks")).some((deck) => deck.id === talk.id));
r = await call(admin, "POST", `/decks/${talk.id}/duplicate`, { name: "My copy" });
check("a copy they make is their own", r.status === 201 && r.body.ownerUserId === admin.id, JSON.stringify([r.status, r.body.ownerUserId]));
check("who only sees the set doesn't open it in Slides", (await call(member, "GET", `/decks/${talk.id}`)).status === 404);
check("…nor does anyone else", (await call(outsider, "GET", `/decks/${talk.id}`)).status === 404);
const adminsSet = await api(admin, "POST", "/setlists", { name: "Admin's own" });
check("they can't put it in another set", (await call(admin, "POST", `/setlists/${adminsSet.id}/items`, { deckId: talk.id })).status === 404);

// --- through a segment's team
const seg = (await api(admin, "POST", `/setlists/${set.id}/segments`, { name: "Message" })).segments.at(-1);
const speakers = await api(outsider, "POST", "/teams", { name: `Deckshare speakers ${stamp}` });
sql(`update "SetSegment" set "teamId"='${speakers.id}' where id='${seg.id}'`);
check("a segment's team doesn't change one outside its segment", (await rename(outsider, talk, "No")).status === 404);
sql(`update "SetlistItem" set "segmentId"='${seg.id}' where id='${item.id}'`);
check("…and does in it", (await rename(outsider, talk, "Talk")).status === 200);
const sermon = await newDeck(outsider, "Sermon");
r = await call(outsider, "POST", items, { deckId: sermon.id, segmentId: seg.id });
check("who doesn't run the set's team is only offered to share", r.status === 409 && r.body.canMove === false, JSON.stringify(r.body));
check("…and can't move it there", (await call(outsider, "POST", items, { deckId: sermon.id, segmentId: seg.id, teamAccess: "move" })).status === 403 && own(sermon) === "USER");
check("…but shares it", (await call(outsider, "POST", items, { deckId: sermon.id, segmentId: seg.id, teamAccess: "share" })).status === 201 && (await rename(admin, sermon, "Sermon 2")).status === 200);

// --- the share ends
await call(maker, "PUT", `/decks/${talk.id}/owner`, { teamId: other.id });
check("given to another team, it's no longer shared", (await call(admin, "GET", `/decks/${talk.id}`)).status === 404);
await call(maker, "PUT", `/decks/${talk.id}/owner`, {});
check("…and back with its owner, it is again", (await call(admin, "GET", `/decks/${talk.id}`)).status === 200);
await call(admin, "DELETE", `${items}/${item.id}`);
check("out of the set, it's theirs alone", (await call(admin, "GET", `/decks/${talk.id}`)).status === 404 && (await call(maker, "GET", `/decks/${talk.id}`)).status === 200);
const moving = await api(maker, "POST", "/setlists", { name: "Moving", teamId: team.id });
const shown = await newDeck(maker, "Shown");
await call(maker, "POST", `/setlists/${moving.id}/items`, { deckId: shown.id, teamAccess: "share" });
check("shared in a second set", (await call(admin, "GET", `/decks/${shown.id}`)).status === 200);
join(speakers.id, admin, "ADMIN");
r = await call(admin, "PATCH", `/setlists/${moving.id}`, { teamId: speakers.id });
check("a set someone else gives to another team doesn't take the share along", r.status === 200 && (await call(outsider, "GET", `/decks/${shown.id}`)).status === 404 && r.body.items.some((one) => one.deck?.id === shown.id), `${r.status}`);

// --- moved
const notices = await newDeck(maker, "Notices");
r = await call(maker, "POST", items, { deckId: notices.id, teamAccess: "move" });
check("moved, it's the team's", r.status === 201 && own(notices) === "TEAM" && (await api(admin, "GET", `/decks/${notices.id}`)).canManage === true);
check("…which its members see in Slides", (await call(member, "GET", `/decks/${notices.id}`)).body.canEdit === false);
check("a team's presentation asks nothing", (await call(maker, "POST", items, { deckId: notices.id })).status === 201);
check("…and takes no answer", (await call(maker, "POST", items, { deckId: notices.id, teamAccess: "share" })).status === 400);
const mine = await api(maker, "POST", "/setlists", { name: "Mine" });
check("nor does one's own set", (await call(maker, "POST", `/setlists/${mine.id}/items`, { deckId: talk.id })).status === 201);

// --- a text turned into slides by who can't make the team's presentations
r = await call(outsider, "POST", items, { text: { title: "Verse", body: "Love\n\nJoy" }, segmentId: seg.id });
const text = r.body.items.find((one) => one.text?.title === "Verse");
r = await call(outsider, "POST", `${items}/${text.id}/slides`);
const made = r.body.items?.find((one) => one.id === text.id)?.deck;
check("a text turned into slides is shared with the set", !!made && own(made) === "USER" && (await rename(admin, made, "Verses")).status === 200, JSON.stringify([r.status, made]));
finish();
