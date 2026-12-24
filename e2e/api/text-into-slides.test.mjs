// "Turn into slides" (issue #648): a set's text item made into a deck, a
// slide a paragraph with its title above - the team's when the person may
// make one for the set's team, else theirs - and the item then shows that
// deck in the same place. Only a text, photos, a video or audio turn into slides, only by someone who can change
// the set, only with Oneverse Slides open to them.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const leader = await user("Text into slides");
const other = await user("Someone else entirely");
const set = await api(leader, "POST", "/setlists", { name: `Text into slides ${stamp}` });
const song = await api(leader, "POST", "/song-versions", { title: `Opening ${stamp}`, language: "en", artists: ["Band"], content: "{start_of_verse}\nOne line\n{end_of_verse}\n", contentFormat: "CHORDPRO" });
await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
let detail = await api(leader, "POST", `/setlists/${set.id}/items`, { text: { title: "Notices", body: "Coffee after\nin the hall\n\nKids: room 2" } });
const textItem = detail.items[1];
await api(leader, "PATCH", `/setlists/${set.id}/items/${textItem.id}`, { notes: "Read slowly" });
await api(leader, "POST", `/setlists/${set.id}/items`, { text: { title: "", body: "Last" } });

let r = await call(other, "POST", `/setlists/${set.id}/items/${textItem.id}/slides`);
check("only someone who can change the set", r.status === 403 || r.status === 404, `${r.status}`);
r = await call(leader, "POST", `/setlists/${set.id}/items/${detail.items[0].id}/slides`);
check("a song doesn't turn into slides", r.status === 400 && /Only a text, photos, a video or audio turn into slides/.test(String(r.body?.message)), `${r.status} ${JSON.stringify(r.body?.message)}`);

r = await call(leader, "POST", `/setlists/${set.id}/items/${textItem.id}/slides`);
const turned = r.body.items?.[1];
check("turned: the item is a deck now, in the same place, its notes kept", r.status === 200 && turned?.id === textItem.id && turned.kind === "DECK" && turned.deck?.name === "Notices" && turned.deck.slides === 2 && turned.notes === "Read slowly" && r.body.items.length === 3, JSON.stringify(turned ?? r.body).slice(0, 400));
check("its text is gone from the item", sql(`select coalesce(text::text, 'null') from "SetlistItem" where id='${textItem.id}'`) === "null");

const deck = await api(leader, "GET", `/decks/${turned.deck.id}`);
const words = (slide) => slide.elements.flatMap((element) => element.paragraphs.map((paragraph) => paragraph.runs.map((run) => run.text).join(""))).join(" | ");
check("the deck: a slide a paragraph, the title above", deck.ownerScope === "USER" && deck.document.slides.map(words).join(" // ") === "Notices | Coffee after | in the hall // Notices | Kids: room 2", `${deck.ownerScope} ${deck.document.slides.map(words).join(" // ")}`);
r = await call(leader, "GET", `/setlists/${set.id}/items/${textItem.id}/song`);
check("opened in the set, it shows the deck", r.status === 200 && r.body.text === null && r.body.deck?.document?.slides?.length === 2, JSON.stringify(r.body.deck ?? r.body).slice(0, 200));
r = await call(leader, "POST", `/setlists/${set.id}/items/${textItem.id}/slides`);
check("a deck doesn't turn into slides again", r.status === 400, `${r.status}`);

// A team's set: the deck is the team's when they're its admin.
const team = await api(leader, "POST", "/teams", { name: `Slides team ${stamp}` });
const teamSet = await api(leader, "POST", "/setlists", { name: `Team text ${stamp}`, teamId: team.id });
detail = await api(leader, "POST", `/setlists/${teamSet.id}/items`, { text: { title: "", body: "Welcome" } });
r = await call(leader, "POST", `/setlists/${teamSet.id}/items/${detail.items[0].id}/slides`);
const teamDeck = r.status === 200 ? await api(leader, "GET", `/decks/${r.body.items[0].deck.id}`) : null;
check("a team's set: the team's deck, named from its first line", teamDeck?.ownerScope === "TEAM" && teamDeck.ownerTeamId === team.id && teamDeck.name === "Welcome", `${r.status} ${JSON.stringify(teamDeck ?? r.body).slice(0, 300)}`);

finish();
