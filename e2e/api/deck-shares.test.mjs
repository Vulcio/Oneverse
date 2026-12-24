// Sharing a presentation by name (issue #921), as a set is: with one's people
// and teammates, a team, an organisation; to view or to edit. Who edits it
// through a share changes its slides, and doesn't delete it, give it away,
// share it on, link it or put it in a set.
import { SLIDES, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const owner = await user("deckshares owner");
const mate = await user("deckshares mate");
const friend = await user("deckshares friend");
const singer = await user("deckshares singer");
const stranger = await user("deckshares stranger");
const status = async (who, method, path, body) => (await call(who, method, path, body)).status;
const join = (team, who, role = "MEMBER") => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('ds${team.id.slice(-6)}${who.id.slice(-6)}${stamp}', '${team.id}', '${who.id}', '${role}', now())`);

const band = await api(owner, "POST", "/teams", { name: `Deckshares band ${stamp}` });
join(band, mate);
const choir = await api(owner, "POST", "/teams", { name: `Deckshares choir ${stamp}` });
join(choir, singer);
await api(owner, "POST", "/people/requests", { email: friend.email });
const asked = (await api(friend, "GET", "/people")).incoming.find((one) => one.from.id === owner.id);
await api(friend, "POST", `/people/requests/${asked.id}/accept`);

const quiz = await api(owner, "POST", "/quizzes", { name: `Deckshares quiz ${stamp}` });
const deck = await api(owner, "POST", "/decks", { name: `Deckshares talk ${stamp}` });
const path = `/decks/${deck.id}`;
const words = (id, text) => ({ id, kind: "text", x: 0, y: 0, w: 800, h: 200, paragraphs: [{ runs: [{ text }] }] });
const slides = (from, ...list) => ({ document: { ...from, slides: list } });
const first = { id: "sld_one", notes: "Say hello", elements: [words("el_one", "Hello")] };
const asks = { id: "sld_quiz", quiz: { quizId: quiz.id }, elements: [] };
const made = await call(owner, "PATCH", path, slides(deck.document, first, asks));
check("a presentation with a quiz", made.status === 200, JSON.stringify(made.body).slice(0, 300));
const shareWith = (who, kind, id, canEdit) => call(who, "PUT", `${path}/shares/${kind}/${id}`, { canEdit });
const listed = async (who, query = "") => (await api(who, "GET", `/decks${query}`)).find((one) => one.id === deck.id);

check("nobody else opens it", (await status(mate, "GET", path)) === 404 && !(await listed(mate)));
check("not shared with a stranger", (await shareWith(owner, "users", stranger.id, false)).status === 403);
check("nor by someone who doesn't see it", (await shareWith(mate, "users", friend.id, false)).status === 404);

// --- a teammate, to view
let r = await shareWith(owner, "users", mate.id, false);
check("shared with a teammate, no request needed", r.status === 200 && r.body.length === 1 && r.body[0].user.id === mate.id && r.body[0].canEdit === false && !("email" in r.body[0].user), JSON.stringify(r.body));
let seen = await api(mate, "GET", path);
check("they open it to view, whose it is said", seen.sharedWithYou && seen.canLeave && !seen.canEdit && seen.canManage === false && seen.ownerName === "deckshares owner" && seen.isShared === false, JSON.stringify({ ...seen, document: undefined }));
check("…with its quiz, not theirs otherwise", seen.quizzes?.[quiz.id]?.name === quiz.name && (await status(mate, "GET", `/quizzes/${quiz.id}`)) === 404, JSON.stringify(seen.quizzes));
let card = await listed(mate);
check("it's in their presentations", card?.sharedWithYou && !card.canEdit && card.ownerName === "deckshares owner", JSON.stringify({ ...card, firstSlide: undefined }));
check("…not among their own", !(await listed(mate, "?mine=true")));
card = await listed(owner);
check("its owner is told it's shared, still theirs", card.isShared && card.canManage && !card.sharedWithYou && card.ownerName === null, JSON.stringify({ ...card, firstSlide: undefined }));
const told = async (who) => (await api(who, "GET", "/users/me/notifications?limit=100")).items.filter((item) => item.kind === "DECK_SHARED");
check("they're told, with its address in Slides", (await told(mate)).length === 1 && (await told(mate))[0].data.deck === deck.name && (await told(mate))[0].url === `${SLIDES}/decks/${deck.id}`, JSON.stringify(await told(mate)));
await shareWith(owner, "users", mate.id, false);
check("…once", (await told(mate)).length === 1);
check("to view: not changed, not shared on, its shares not seen", (await status(mate, "PATCH", path, { name: "Mine" })) === 403 && (await shareWith(mate, "teams", band.id, false)).status === 403 && (await status(mate, "GET", `${path}/shares`)) === 403);

// --- to edit
await shareWith(owner, "users", mate.id, true);
check("to edit now: told", (await told(mate)).length === 2 && (await told(mate))[0].data.canEdit === true);
seen = await api(mate, "GET", path);
check("they edit it, not theirs to manage", seen.canEdit && seen.canManage === false && (await listed(mate)).canEdit && (await listed(mate)).canManage === false);
r = await call(mate, "PATCH", path, slides(seen.document, { ...first, elements: [words("el_one", "Hello, all")] }, asks));
check("their change is saved, its quiz kept", r.status === 200 && JSON.stringify(r.body.document).includes("Hello, all") && r.body.sharedWithYou, JSON.stringify(r.body).slice(0, 300));
check("not deleted, archived, given away, shared on or linked by them", (await status(mate, "DELETE", path)) === 403 && (await status(mate, "PATCH", path, { archived: true })) === 403 && (await status(mate, "PUT", `${path}/owner`, {})) === 403 && (await shareWith(mate, "users", owner.id, false)).status === 403 && (await status(mate, "PUT", `${path}/link`, {})) === 403);
const matesSet = await api(mate, "POST", "/setlists", { name: `Deckshares set ${stamp}` });
check("nor put in a set of theirs", (await status(mate, "POST", `/setlists/${matesSet.id}/items`, { deckId: deck.id })) === 404);
r = await call(mate, "POST", `${path}/duplicate`, { name: `Copy ${stamp}` });
check("a copy is theirs", r.status === 201 && r.body.ownerUserId === mate.id && r.body.canManage && !r.body.sharedWithYou, JSON.stringify(r.body).slice(0, 200));

// --- archived: out of their list, back with it
await api(owner, "PATCH", path, { archived: true });
check("archived, it leaves their list", !(await listed(mate)) && !(await listed(mate, "?archived=true")) && !!(await listed(owner, "?archived=true")));
await api(owner, "PATCH", path, { archived: false });

// --- a team, as its members come and go
await shareWith(owner, "teams", choir.id, true);
seen = await api(singer, "GET", path);
check("a team's members edit it, not theirs to leave", seen.canEdit && seen.sharedWithYou && seen.canLeave === false && (await status(singer, "POST", `${path}/leave`)) === 404);
sql(`delete from "TeamMembership" where "teamId" = '${choir.id}' and "userId" = '${singer.id}'`);
check("out of the team, out of it", (await status(singer, "GET", path)) === 404);
join(choir, singer);
check("back in, it's back", (await status(singer, "GET", path)) === 200);
r = await call(owner, "DELETE", `${path}/shares/teams/${choir.id}`);
check("stopped", r.status === 200 && r.body.length === 1 && (await status(singer, "GET", path)) === 404, JSON.stringify(r.body));

// --- an organisation, to view
const org = `dsorg${stamp}`;
sql(`insert into "Organization" (id, slug, name, "updatedAt") values ('${org}', '${org}', 'Deckshares church ${stamp}', now())`);
for (const [at, who] of [owner, stranger].entries()) sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "updatedAt") values ('dsom${at}${stamp}', '${org}', '${who.id}', 'MEMBER', now())`);
check("an organisation doesn't edit", (await shareWith(owner, "organizations", org, true)).status === 400);
check("it views", (await shareWith(owner, "organizations", org, false)).status === 200 && (await api(stranger, "GET", path)).canEdit === false);
sql(`delete from "Organization" where id = '${org}'`);
check("gone with it", (await status(stranger, "GET", path)) === 404);

// --- moved, left, disconnected
await shareWith(owner, "teams", band.id, false);
await api(owner, "PUT", `${path}/owner`, { teamId: band.id });
r = await call(owner, "GET", `${path}/shares`);
check("given to a team it was shared with, only the other share stays", r.body.length === 1 && r.body[0].user?.id === mate.id, JSON.stringify(r.body));
seen = await api(mate, "GET", path);
check("a member it's shared with to edit edits the team's", seen.canEdit && seen.canManage === false && !seen.sharedWithYou && seen.ownerName === band.name, JSON.stringify({ ...seen, document: undefined }));
check("not shared with the team it's of", (await shareWith(owner, "teams", band.id, false)).status === 400);
await api(owner, "PUT", `${path}/owner`, {});
check("back, still shared with them", (await api(mate, "GET", path)).sharedWithYou === true);
check("left", (await status(mate, "POST", `${path}/leave`)) === 204 && (await status(mate, "GET", path)) === 404);
await shareWith(owner, "users", friend.id, false);
check("a friend opens it", (await status(friend, "GET", path)) === 200);
await api(owner, "DELETE", `/people/${friend.id}`);
check("no longer one of one's people, no longer theirs", (await status(friend, "GET", path)) === 404);

finish();
