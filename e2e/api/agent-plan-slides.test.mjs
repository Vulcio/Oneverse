// AI agents in Oneverse Plan and Oneverse Slides (issue #751, steps 4 and 5):
// a member answers dates, takes a place, says when they're away; whoever
// runs the team makes events and fills line-ups; decks are made from an
// outline of layouts, in the owner's brand, their saves marked "via" the app.
// Only with oneverse:write, and only what the person could do in the app.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { connect, registerApp } from "../lib/mcp-agent.mjs";

const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const lead = await user("Plan Agent Lead");
const member = await user("Plan Agent Member");
const stranger = await user("Plan Agent Stranger");
sql(`update "User" set instruments='{DRUMS}' where id='${member.id}'`);
const team = await api(lead, "POST", "/teams", { name: `Agent plan ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmagent${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const app = await registerApp("Planner Agent");
const WRITE = "openid profile offline_access oneverse:read oneverse:write";

// --- Reading only: Plan's reads, none of its writes
{
  const { client } = await connect(await app.signIn(member, "openid profile offline_access oneverse:read"));
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  check("allowed to read only, the agent lists open places but can't answer or make events", names.includes("list_open_places") && names.includes("list_slide_layouts") && !names.includes("answer_event_date") && !names.includes("create_event") && names.includes("get_slides") && names.includes("check_deck") && !names.includes("create_deck") && !names.includes("remove_slides"), names.join(", "));
  const prompts = (await client.listPrompts()).prompts.map((one) => one.name);
  check("…and only the prompts that read (step 6)", prompts.includes("my_week") && prompts.includes("find_song") && !prompts.includes("plan_set") && !prompts.includes("make_deck"), prompts.join(", "));
  await client.close();
}

const asLead = await connect(await app.signIn(lead, WRITE));
const asMember = await connect(await app.signIn(member, WRITE));
const asStranger = await connect(await app.signIn(stranger, WRITE));
const names = (await asLead.client.listTools()).tools.map((tool) => tool.name);
check("allowed to write, it has Plan's and Slides' tools", ["answer_event_date", "respond_to_place", "add_days_away", "take_open_place", "create_event", "update_event", "change_event_date", "assign_part", "unassign_part", "create_deck", "add_slides", "update_slide", "arrange_deck", "remove_slides", "search_free_pictures", "add_free_picture"].every((name) => names.includes(name)), names.join(", "));
check("still nothing that deletes an event or a deck", !names.some((name) => /delete/.test(name)));
const prompts = (await asLead.client.listPrompts()).prompts.map((one) => one.name);
check("allowed to write, it has every ready-made prompt", ["my_week", "find_song", "plan_set", "add_song", "answer_dates", "fill_lineup", "make_deck"].every((name) => prompts.includes(name)), prompts.join(", "));
const planSet = await asLead.client.getPrompt({ name: "plan_set", arguments: { date: "next Sunday", theme: "Psalm 23" } });
const planText = planSet.messages[0]?.content?.text ?? "";
check("a prompt is written out with what the person gave, and waits for their yes", planText.includes("Psalm 23") && planText.includes("next Sunday") && /add_to_set/.test(planText) && /yes/.test(planText), planText.slice(0, 300));

// --- Events, by whoever runs the team
const date = plus(5);
const refused = await asMember.call("create_event", { teamId: team.id, title: "Not mine to make", date, startTime: "10:00", timeZone: "UTC" });
check("a member's agent can't make the team's events", refused.isError && /admin/i.test(refused.text), refused.text);
const made = await asLead.call("create_event", { teamId: team.id, title: "Agent Sunday", date, startTime: "10:00", timeZone: "UTC", repeatEveryWeeks: 1, parts: [{ part: "DRUMS", count: 1 }, { name: "Sound", count: 1 }] });
check("create_event makes a weekly event with its parts, and its date's address", !made.isError && made.data?.id && made.data.url?.endsWith(`/events/${made.data.id}/${date}`), made.text.slice(0, 400));
const eventId = made.data?.id;
const listed = await api(lead, "GET", `/teams/${team.id}/events/${eventId}`);
check("…as the app has it", listed.title === "Agent Sunday" && listed.repeat?.everyWeeks === 1 && listed.parts?.length === 2, JSON.stringify(listed).slice(0, 300));
const renamed = await asLead.call("update_event", { eventId, title: "Agent Service" });
check("update_event renames it", !renamed.isError && (await api(lead, "GET", `/teams/${team.id}/events/${eventId}`)).title === "Agent Service", renamed.text.slice(0, 300));
const badTime = await asLead.call("create_event", { teamId: team.id, title: "X", date, startTime: "25:99", timeZone: "UTC" });
check("a mistake comes back in the API's words", badTime.isError && /startTime/.test(badTime.text), badTime.text);

// --- Answers, by a member
const notMember = await asStranger.call("answer_event_date", { eventId, date, answer: "AVAILABLE" });
check("someone outside the team can't answer its dates", notMember.isError, notMember.text);
const answered = await asMember.call("answer_event_date", { eventId, date, answer: "AVAILABLE", note: "Arriving at 9:45", wishes: ["DRUMS"] });
check("answer_event_date answers for the person, with a note and a wish", !answered.isError && answered.data?.myAnswer?.answer === "AVAILABLE" && answered.data.myAnswer.note === "Arriving at 9:45", answered.text.slice(0, 400));
const answers = await asLead.call("get_date_answers", { eventId, date });
const theirs = answers.data?.members?.find((one) => one.userId === member.id);
check("get_date_answers shows the lead every member's answer, without emails", theirs?.answer === "AVAILABLE" && theirs.wishes?.includes("DRUMS") && !answers.text.includes("@"), answers.text.slice(0, 400));
check("…but not to a member", (await asMember.call("get_date_answers", { eventId, date })).isError);

// --- The line-up
const assigned = await asLead.call("assign_part", { eventId, date, part: "DRUMS", userId: member.id });
const place = assigned.data?.lineup?.find((one) => one.userId === member.id);
check("assign_part puts the member on drums, asked", !assigned.isError && place?.status === "PENDING", assigned.text.slice(0, 500));
check("a member's agent can't fill the line-up", (await asMember.call("assign_part", { eventId, date, part: "DRUMS", userId: member.id })).isError);
const accepted = await asMember.call("respond_to_place", { eventId, date, assignmentId: place?.id, accept: true, note: "Gladly" });
check("respond_to_place accepts the place", !accepted.isError && accepted.data?.lineup?.find((one) => one.id === place?.id)?.status === "ACCEPTED", accepted.text.slice(0, 400));
const off = await asLead.call("unassign_part", { eventId, date, assignmentId: place?.id });
check("unassign_part takes them off again", !off.isError && !(off.data?.lineup ?? []).some((one) => one.id === place?.id), off.text.slice(0, 300));

// --- One date, days away
const next = plus(12);
const cancelled = await asLead.call("change_event_date", { eventId, date: next, cancelled: true });
check("change_event_date cancels one date only", !cancelled.isError && (await api(lead, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${next}`)).filter((one) => one.eventId === eventId).map((one) => one.cancelled).join() === "false,true", cancelled.text.slice(0, 300));
const away = await asMember.call("add_days_away", { from: plus(18), to: plus(20), note: "Holidays" });
check("add_days_away keeps the person's days away", !away.isError && (await api(member, "GET", "/users/me/away")).some((one) => one.note === "Holidays"), away.text);
const places = await asMember.call("list_open_places", {});
check("list_open_places answers", !places.isError, places.text.slice(0, 200));

// --- Slides: decks from an outline, in the team's brand
const brand = await api(lead, "POST", "/brands", { name: `Agent brand ${stamp}`, teamId: team.id });
await api(lead, "PATCH", `/brands/${brand.id}`, { colors: [{ id: "accent", name: "Accent", light: "#d97706", dark: "#fbbf24" }] });
const layouts = await asLead.call("list_slide_layouts", {});
const titleText = layouts.data?.layouts?.find((one) => one.id === "title-text");
check("list_slide_layouts names each layout's places", titleText?.slots?.map((one) => one.slot).join() === "title,body" && titleText.slots[1].list === true, JSON.stringify(titleText));
const outline = [
  { layout: "title", texts: { title: "Sunday 21", kicker: "Welcome" }, notes: "Smile" },
  { texts: { title: "This week", body: "Choir at 7\nPrayer at 8" } },
];
check("a member's agent can't make the team's deck", (await asMember.call("create_deck", { name: "Nope", teamId: team.id, slides: outline })).isError);
const deck = await asLead.call("create_deck", { name: "Agent notices", teamId: team.id, slides: outline });
check("create_deck makes the team's deck from the outline", !deck.isError && deck.data?.slides?.length === 2 && deck.data.slides[1].texts.some((one) => one.place === "body" && one.text.includes("Prayer at 8")) && deck.data.revision === 0, deck.text.slice(0, 500));
const deckId = deck.data?.id;
const stored = await api(lead, "GET", `/decks/${deckId}`);
check("…its slides from the layouts, in the team's brand", stored.document.slides[0].layout === "title" && stored.document.slides[0].notes === "Smile" && JSON.stringify(stored.document.slides[0]).includes("brand:accent") && stored.brand?.id === brand.id, JSON.stringify(stored.document.slides[0]).slice(0, 300));
const unknown = await asLead.call("create_deck", { name: "Bad", slides: [{ layout: "quote", texts: { title: "x" } }] });
check("an unknown place is refused, naming the layout's places", unknown.isError && /quote/.test(unknown.text) && /who/.test(unknown.text), unknown.text);

const added = await asLead.call("add_slides", { deckId, revision: 0, after: 1, slides: [{ layout: "quote", texts: { quote: "Be still", who: "Psalm 46" } }] });
check("add_slides puts a slide after the first", !added.isError && added.data?.slides?.length === 3 && added.data.slides[1].layout === "quote" && added.data.revision === 1, added.text.slice(0, 400));
const stale = await asLead.call("add_slides", { deckId, revision: 0, slides: [{}] });
check("an old revision is refused, as in the editor", stale.isError && /saved this deck/.test(stale.text), stale.text);
const changed = await asLead.call("update_slide", { deckId, revision: 1, slide: 3, texts: { title: "Next week" }, hidden: true });
check("update_slide changes a slide's words and hides it", !changed.isError && changed.data?.slides?.[2]?.texts?.some((one) => one.place === "title" && one.text === "Next week") && changed.data.slides[2].hidden === true, changed.text.slice(0, 400));
const history = await api(lead, "GET", `/decks/${deckId}/history`);
check("the deck's history marks the saves as made through the app", history.length === 2 && history.every((one) => one.viaApp === "Planner Agent" && one.savedBy?.id === lead.id), JSON.stringify(history));

// --- A deck of its own design (issue #860): a canvas, topics, text, shapes, buttons and movement, by names
const flown = await asLead.call("create_deck", {
  name: "Agent canvas",
  teamId: team.id,
  canvas: "center",
  light: "dusk",
  slides: [
    {
      name: "Welcome",
      topic: "Start",
      elements: [
        { name: "title", kind: "text", x: 160, y: 200, w: 1600, text: "Our **week**", size: 150, align: "center" },
        { name: "go", kind: "button", x: 760, y: 700, w: 400, h: 110, text: "See Sunday", size: 44, fill: "brand:accent", color: "#23262d", goTo: "Sunday" },
      ],
      animations: [{ on: "title", effect: "zoom", start: "after", bounce: true }, { on: "go", effect: "float" }, { on: "go", kind: "loop", effect: "pulse" }],
    },
    { name: "Teams", topic: "Monday", elements: [{ name: "title", kind: "text", x: 160, y: 200, w: 1600, text: "Teams", size: 120 }], transition: { effect: "canvas", flight: "swoop" } },
    { name: "Sunday", background: "#101820", topic: "Sunday", elements: [{ name: "title", kind: "text", x: 160, y: 200, w: 300, h: 60, text: "Everything ready for Sunday morning", size: 60 }] },
  ],
});
check("create_deck makes a deck laid out on a canvas, its slides in topics", !flown.isError && flown.data?.canvas === "center" && flown.data.slides.map((one) => one.topic).join() === "Start,Monday,Sunday" && flown.data.slides[0].steps === 2, flown.text.slice(0, 500));
check("…and says which words don't fit", flown.data?.check?.length === 1 && /^Slide 3: "title".*high, its box is 60/.test(flown.data.check[0]), JSON.stringify(flown.data?.check));
const flownId = flown.data?.id;
const drawnDeck = (await api(lead, "GET", `/decks/${flownId}`)).document;
const [first, second, third] = drawnDeck.slides;
check("a button opens its slide, by the name it was given", first.elements.filter((one) => one.goTo === third.id).length === 2);
check("things move by their names, a button as one", first.animations.map((one) => `${one.kind} ${one.effect}`).join() === "entrance zoom,entrance float,loop pulse" && first.animations[1].target === first.elements[1].group, JSON.stringify(first.animations));
const light = (hex) => parseInt(hex.slice(1, 3), 16);
check("the light goes from bright to dark; a slide's own background stays", light(first.background.color) > 230 && light(second.background.color) < 64 && third.background.color === "#101820" && first.elements[0].color === "#23262d" && second.elements[0].color === "#ffffff", JSON.stringify([first.background, second.background, first.elements[0].color, second.elements[0].color]));
check("each slide is flown to, as it was asked", !first.transition && second.transition.flight === "swoop" && third.transition.effect === "canvas");

const full = await asLead.call("get_slides", { deckId: flownId, slides: [1] });
const read = full.data?.slides?.[0];
check("get_slides gives a slide back in full, colours too", read?.elements?.[0]?.text === "Our **week**" && read.elements[0].color === "#23262d" && read.elements[1].group === "go" && read.animations?.[1]?.on === "go", full.text.slice(0, 600));
const fixed = await asLead.call("update_slide", { deckId: flownId, revision: 0, slide: 3, elements: [{ name: "title", w: 1600, h: 160 }, { name: "line", kind: "shape", shape: "rect", x: 160, y: 400, w: 200, h: 8, fill: "brand:accent" }], place: { x: 4, y: 0, turn: 20 }, topic: "The day" });
check("update_slide changes an element by its name and adds another; nothing is wrong any more", !fixed.isError && fixed.data?.check === undefined && fixed.data?.slides?.[2]?.topic === "The day", fixed.text.slice(0, 400));
const moved = (await api(lead, "GET", `/decks/${flownId}`)).document.slides[2];
check("…keeping what wasn't said", moved.elements.length === 2 && moved.elements[0].id === third.elements[0].id && moved.elements[0].size === 60 && moved.place.turn === 20, JSON.stringify(moved));
const copied = await asLead.call("add_slides", { deckId: flownId, revision: 1, slides: [{ copyOf: "Sunday", name: "Sunday 2", transition: "morph", elements: [{ name: "title", y: 700 }] }] });
check("add_slides copies a slide and moves its words, for a morph", !copied.isError && copied.data?.slides?.[3]?.transition === "morph" && copied.data.slides[3].topic === "The day", copied.text.slice(0, 400));
const arranged = await asLead.call("arrange_deck", { deckId: flownId, revision: 2, name: "Our week", order: [2, 1, 3, 4], canvas: "journey", light: "dark", topics: [{ topic: "monday", name: "Tuesday" }], overviews: ["last"] });
check("arrange_deck changes the order, the layout, a topic's name and adds an overview", !arranged.isError && arranged.data?.name === "Our week" && arranged.data.canvas === "journey" && arranged.data.slides.map((one) => one.name).slice(0, 2).join() === "Teams,Welcome" && arranged.data.slides[0].topic === "Tuesday" && arranged.data.slides[4]?.overview === true, arranged.text.slice(0, 500));
check("…without a topic it doesn't have", /no topic is called/i.test((await asLead.call("arrange_deck", { deckId: flownId, revision: 3, topics: [{ topic: "Friday", name: "x" }] })).text));
const fewer = await asLead.call("remove_slides", { deckId: flownId, revision: 3, slides: [3] });
check("remove_slides takes one out, and says which button opens nothing now", !fewer.isError && fewer.data?.slides?.length === 4 && fewer.data.check?.some((one) => /Slide 2: .*opens a slide/.test(one)), fewer.text.slice(-500));
const checked = await asMember.call("check_deck", { deckId: flownId });
check("check_deck says it again, to anyone who can open the deck", checked.data?.check?.some((one) => /opens a slide/.test(one)), checked.text);
const mistaken = await asLead.call("update_slide", { deckId: flownId, revision: 4, slide: 1, animations: [{ on: "nobody", effect: "fade" }] });
check("a mistake says where it is and what's there", mistaken.isError && /Slide 1, animation 1.*nobody.*title/.test(mistaken.text), mistaken.text);
check("a member's agent can't arrange the team's deck", (await asMember.call("arrange_deck", { deckId: flownId, revision: 4, light: "bright" })).isError);

const set = await api(lead, "POST", "/setlists", { name: "Agent set", teamId: team.id });
const inSet = await asLead.call("add_to_set", { setId: set.id, deckId });
check("add_to_set puts the deck in a set", !inSet.isError && inSet.data?.items?.[0]?.kind === "DECK", inSet.text.slice(0, 300));
check("the stranger's agent can't change the team's deck", (await asStranger.call("update_slide", { deckId, revision: 2, slide: 1, texts: { title: "Mine" } })).isError);
check("a deck made by the agent is the person's to keep: it's still there", (await call(lead, "GET", `/decks/${deckId}`)).status === 200);

await Promise.all([asLead.client.close(), asMember.client.close(), asStranger.client.close()]);
finish();
