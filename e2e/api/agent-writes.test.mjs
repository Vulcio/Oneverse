// AI agents making and changing songs and sets (issue #751, step 3): only
// with oneverse:write, only what the person could do, never deleting a song
// or a set, and every change to a song in its history marked "via" the app.
import { api, call, check, finish, sql, user } from "../lib/harness.mjs";
import { connect, registerApp } from "../lib/mcp-agent.mjs";

const owner = await user("Writer Owner");
const stranger = await user("Writer Stranger");
const team = await api(owner, "POST", "/teams", { name: `Writer band ${Date.now()}` });
const strangerSet = await api(stranger, "POST", "/setlists", { name: "Stranger's set" });
const strangerSong = await api(stranger, "POST", "/song-versions", { title: "Stranger's song", language: "en", artists: ["Nobody"], content: "[D]Not yours\n" });
const app = await registerApp("Writer Agent");

// --- Reading only: no write tools
{
  const { client } = await connect(await app.signIn(owner, "openid profile offline_access oneverse:read"));
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  check("allowed to read only, the agent has no write tools", !names.includes("create_song") && !names.includes("add_to_set") && names.includes("get_song"), names.join(", "));
  await client.close();
}

const { client, call: tool } = await connect(await app.signIn(owner, "openid profile offline_access oneverse:read oneverse:write"));
const { tools } = await client.listTools();
const byName = Object.fromEntries(tools.map((one) => [one.name, one]));
check("allowed to write, it has the song and set tools", ["create_song", "update_song", "create_set", "update_set", "add_to_set", "update_set_item", "remove_from_set", "reorder_set"].every((name) => byName[name]), Object.keys(byName).join(", "));
check("no tool deletes a song or a set", !Object.keys(byName).some((name) => /delete/.test(name)));
check("write tools say they change things; remove_from_set that it takes away", byName.create_song?.annotations?.readOnlyHint === false && byName.remove_from_set?.annotations?.destructiveHint === true);

// --- Songs
const created = await tool("create_song", { title: "Agent Psalm", artists: ["Agent Band"], language: "en", key: "G", tempo: 72, writers: ["A. Writer"], chordPro: "{title: Agent Psalm}\n\n{start_of_verse: Verse 1}\n[G]Lord, you [C]are my [G]song\n{end_of_verse}\n\n{start_of_chorus}\n[C]Sing [D]on\n{end_of_chorus}\n" });
check("create_song makes the song in their library, with its address", !created.isError && created.data?.id && created.data.url?.endsWith(`/library/${created.data.id}`), created.text);
const songId = created.data?.id;
const read = await tool("get_song", { songId });
check("its chart, key and tempo are what the agent gave", read.data?.chordPro?.includes("[G]Lord, you") && read.data?.key === "G" && read.data?.tempo === 72 && read.data?.canEdit === true, read.text.slice(0, 400));
const mine = await api(owner, "GET", `/song-versions/${songId}`);
check("it's the person's own song", mine.ownerScope === "USER", mine.ownerScope);

const teamSong = await tool("create_song", { title: "Agent Team Song", artists: ["Agent Band"], language: "en", teamId: team.id, chordPro: "[A]Together\n" });
check("create_song makes a team's song for a member", !teamSong.isError && (await api(owner, "GET", `/song-versions/${teamSong.data.id}`)).ownerScope === "TEAM", teamSong.text);
const badLanguage = await tool("create_song", { title: "X", artists: ["Y"], language: "zz" });
check("a mistake comes back in the API's words", badLanguage.isError && /language/.test(badLanguage.text), badLanguage.text);

const updated = await tool("update_song", { songId, revision: read.data.revision, key: "A", chordPro: "{start_of_verse: Verse 1}\n[A]Lord, you [D]are my [A]song\n{end_of_verse}\n" });
check("update_song changes the key and the chart", !updated.isError && (await tool("get_song", { songId })).data?.chordPro?.includes("[A]Lord, you"), updated.text);
const stale = await tool("update_song", { songId, revision: read.data.revision, title: "Stale" });
check("an update from an old revision is refused", stale.isError, stale.text);
const notTheirs = await tool("update_song", { songId: strangerSong.id, title: "Mine now" });
check("update_song refuses a song the person can't edit", notTheirs.isError && (await api(stranger, "GET", `/song-versions/${strangerSong.id}`)).title === "Stranger's song", notTheirs.text);

const history = await api(owner, "GET", `/song-versions/${songId}/history`);
check("the song's history marks both changes as made through the app", history.length >= 2 && history.every((entry) => entry.viaApp === "Writer Agent" && entry.author?.id === owner.id), JSON.stringify(history.map((entry) => [entry.kind, entry.viaApp])));
await api(owner, "PATCH", `/song-versions/${songId}`, { notes: "By hand" });
const after = await api(owner, "GET", `/song-versions/${songId}/history`);
check("the person's own edit isn't folded into the app's, nor marked", after.length === history.length + 1 && after[0].viaApp === null, JSON.stringify(after.map((entry) => [entry.kind, entry.viaApp])));

// --- Sets
const made = await tool("create_set", { name: "Agent Sunday", teamId: team.id });
check("create_set makes a team's set for its admin", !made.isError && made.data?.team === team.name, made.text);
const setId = made.data?.id;
let set = await tool("add_to_set", { setId, songId: teamSong.data.id });
set = await tool("add_to_set", { setId, songId, key: "C", teamAccess: "share" });
check("add_to_set adds a song in the key asked (G song, written in A now, played in C)", !set.isError && set.data?.items?.[1]?.song?.id === songId && set.data.items[1].key === "C" && set.data.items[1].transposeSteps === 3, set.text.slice(0, 500));
const unshared = await tool("add_to_set", { setId, songId: (await tool("create_song", { title: "Private one", artists: ["Me"], language: "en" })).data.id });
check("a personal song in a team's set needs the person's choice to share or move it", unshared.isError && /share|SONG_NOT_SHARED/i.test(unshared.text), unshared.text);
set = await tool("add_to_set", { setId, text: { title: "Welcome", body: "Good morning!" } });
check("add_to_set adds slides of text", set.data?.items?.length === 3 && set.data.items[2].kind === "TEXT", set.text.slice(0, 300));
const [first, second, third] = set.data.items;
set = await tool("update_set_item", { setId, itemId: second.id, key: "D", notes: "Slow intro", transition: "SEGUE" });
check("update_set_item changes a song's key and notes", !set.isError && set.data.items[1].key === "D" && set.data.items[1].notes === "Slow intro" && set.data.items[1].transition === "SEGUE", set.text.slice(0, 400));
set = await tool("reorder_set", { setId, itemIds: [third.id, first.id, second.id] });
check("reorder_set puts the items in the new order", set.data?.items?.map((item) => item.id).join() === [third.id, first.id, second.id].join(), set.text.slice(0, 300));
set = await tool("remove_from_set", { setId, itemId: third.id });
check("remove_from_set takes an item out", set.data?.items?.length === 2 && !set.data.items.some((item) => item.id === third.id), set.text.slice(0, 300));
check("the song taken out of a set stays in the library", (await call(owner, "GET", `/song-versions/${songId}`)).status === 200);
const renamed = await tool("update_set", { setId, name: "Agent Easter" });
check("update_set renames it", renamed.data?.name === "Agent Easter", renamed.text);

// --- Tags (issue #37): by name from list_tags, in English or French or another word for them
const tagList = await tool("list_tags", {});
const allTags = (tagList.data?.groups ?? []).flatMap((group) => group.tags.map((tag) => tag.name));
check(
  "list_tags gives the built-in list by group, with French names and other words",
  ["Grace", "Christmas", "Communion", "Gospel"].every((name) => allTags.includes(name)) &&
    tagList.data.groups.some((group) => group.group === "Theme · Salvation" && group.tags.some((tag) => tag.name === "Grace" && tag.fr === "Grâce")),
  tagList.text.slice(0, 400),
);
check("list_tags leaves retired tags out", !allTags.includes("Acoustic"));
const slugsOf = async (id) => (await api(owner, "GET", `/song-versions/${id}`)).tags.map((tag) => tag.slug).sort().join();
const tagged = await tool("update_song", { songId, tags: ["grâce", "Hope"] });
check("update_song sets its tags from names in either language", !tagged.isError && (await slugsOf(songId)) === "grace,hope", tagged.text);
const added = await tool("update_song", { songId, addTags: ["Noël", "gracious"] });
check("addTags adds to the tags it has (another word for a tag it has changes nothing)", !added.isError && (await slugsOf(songId)) === "christmas,grace,hope", added.text);
const unknownTag = await tool("update_song", { songId, tags: ["Grace", "Space travel"] });
check("a name that's no tag is refused, and nothing changes", unknownTag.isError && /Space travel/.test(unknownTag.text) && (await slugsOf(songId)) === "christmas,grace,hope", unknownTag.text);
const both = await tool("update_song", { songId, tags: ["Grace"], addTags: ["Hope"] });
check("tags and addTags together are refused", both.isError, both.text);
const cleared = await tool("update_song", { songId, tags: [] });
check("tags: [] removes them", !cleared.isError && (await slugsOf(songId)) === "", cleared.text);
const taggedNew = await tool("create_song", { title: "Agent Carol", artists: ["Agent Band"], language: "en", tags: ["Christmas", "Joie"] });
check("create_song takes tags too", !taggedNew.isError && (await slugsOf(taggedNew.data.id)) === "christmas,joy", taggedNew.text);
const notTheirsTags = await tool("update_song", { songId: strangerSong.id, tags: ["Grace"] });
check("tags can't be put on a song the person can't edit", notTheirsTags.isError && (await api(stranger, "GET", `/song-versions/${strangerSong.id}`)).tags.length === 0, notTheirsTags.text);

// --- Songbook catalogues (issue #37): anyone reads them, server admins tag them
const catalogAdmin = await user("Catalogue Admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${catalogAdmin.id}'`);
const catalog = await api(catalogAdmin, "POST", "/songbook-catalogs", { name: `Agent hymns ${Date.now()}` });
await api(catalogAdmin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { content: "Number,Title,Reference\n1,Thine Be the Glory,\n2,Silent Night,Luke 2\n" });
const hymnBook = await api(catalogAdmin, "POST", "/songbooks/import-from-catalog", { catalogId: catalog.id });
const pendingHymn = (await api(catalogAdmin, "GET", `/songbooks/${hymnBook.id}`)).pendingEntries.find((entry) => entry.entryCode === "1");
const startedHymn = await api(catalogAdmin, "POST", `/songbooks/${hymnBook.id}/catalog-entries/${pendingHymn.catalogEntryId ?? pendingHymn.id}/materialize`);
const readCatalog = await tool("get_catalog", { catalogId: catalog.id });
check("anyone reads a catalogue's entries", readCatalog.data?.entries?.length === 2 && readCatalog.data.entries[1].reference === "Luke 2", readCatalog.text.slice(0, 300));
check("only a server admin is offered update_catalog_entries", !byName.update_catalog_entries);
const { client: adminClient, call: adminTool } = await connect(await app.signIn(catalogAdmin, "openid profile offline_access oneverse:read oneverse:write"));
const catalogTagged = await adminTool("update_catalog_entries", {
  catalogId: catalog.id,
  entries: [
    { number: "1", tags: ["résurrection", "Pâques"], reference: "Matthew 28; 1 Cor 15:55" },
    { number: "2", addTags: ["Noël"] },
  ],
});
const catalogNow = await api(catalogAdmin, "GET", `/songbook-catalogs/${catalog.id}`);
check(
  "update_catalog_entries saves the list's English names and the reference",
  !catalogTagged.isError && catalogNow.entries[0].tags.join() === "Resurrection,Easter" && catalogNow.entries[0].reference === "Matthew 28; 1 Cor 15:55" && catalogNow.entries[1].tags.join() === "Christmas",
  catalogTagged.text,
);
const hymnTags = (await api(catalogAdmin, "GET", `/song-versions/${startedHymn.songVersionId}`)).tags.map((one) => one.slug).sort().join();
check("...and the song already started from an entry gets its new tags", catalogTagged.data?.songsTagged === 1 && hymnTags === "easter,resurrection", `${catalogTagged.data?.songsTagged} ${hymnTags}`);
const catalogUnknown = await adminTool("update_catalog_entries", { catalogId: catalog.id, entries: [{ number: "2", tags: ["Christmas", "Space travel"] }] });
check("a name that's no tag is refused, and nothing changes", catalogUnknown.isError && /Space travel/.test(catalogUnknown.text) && (await api(catalogAdmin, "GET", `/songbook-catalogs/${catalog.id}`)).entries[1].tags.join() === "Christmas", catalogUnknown.text);
await adminClient.close();

const strange = await tool("add_to_set", { setId: strangerSet.id, songId });
check("the agent can't touch a set the person can't edit", strange.isError && (await api(stranger, "GET", `/setlists/${strangerSet.id}`)).items.length === 0, strange.text);
await client.close();
finish();
