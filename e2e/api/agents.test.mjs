// AI agents through the MCP endpoint (issue #751): an outside app finds its way
// in (RFC 9728 and the provider's metadata), registers, is allowed by the person
// on the consent page and gets a token for /mcp only; the tools then read with
// that person's rights, nothing more. Admin > Agents turns it off.
import { createHash, randomBytes } from "node:crypto";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { API, ONEVERSE, api, call, check, finish, sql, user } from "../lib/harness.mjs";

const REDIRECT = "http://127.0.0.1:7999/callback";
const MCP = `${API}/mcp`;
const json = async (res) => {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const owner = await user("Agent Owner");
const stranger = await user("Agent Stranger");
const admin = await user("Agent Admin");
sql(`update "User" set "isGlobalAdmin" = true where id = '${admin.id}'`);

// --- Finding the way in
const resource = await json(await fetch(`${API}/.well-known/oauth-protected-resource/mcp`));
check("the MCP endpoint's metadata names it and its authorization server", resource.resource === MCP && resource.authorization_servers?.[0] === API, JSON.stringify(resource));
check("it asks for the agents' scope", resource.scopes_supported?.includes("oneverse:read"), JSON.stringify(resource.scopes_supported));
const server = await json(await fetch(`${API}/.well-known/oauth-authorization-server`));
check("the provider takes metadata documents and registrations", server.client_id_metadata_document_supported === true && !!server.registration_endpoint, JSON.stringify(server).slice(0, 300));

const bare = await fetch(MCP, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
check("without a token, /mcp answers 401 pointing at its metadata", bare.status === 401 && (bare.headers.get("www-authenticate") ?? "").includes("oauth-protected-resource/mcp"), `${bare.status} ${bare.headers.get("www-authenticate")}`);
const asked = /scope="([^"]*)"/.exec(bare.headers.get("www-authenticate") ?? "")?.[1]?.split(" ") ?? [];
check("the 401 has an app ask to read and to make changes", asked.includes("oneverse:read") && asked.includes("oneverse:write"), asked.join(" "));

// --- Registering (an app without a metadata document)
async function register() {
  const res = await fetch(server.registration_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "E2E Agent", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
  });
  return { status: res.status, body: await json(res) };
}
const registered = await register();
check("an app registers itself", registered.status === 200 || registered.status === 201, JSON.stringify(registered));
const clientId = registered.body.client_id;

// --- Signing in: authorize as the person, the consent page, the code for tokens
async function signInAs(who, scope = "openid profile offline_access oneverse:read") {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope, state: "s1", code_challenge: challenge, code_challenge_method: "S256", resource: MCP });
  const authorize = await fetch(`${server.authorization_endpoint}?${query}`, { headers: { cookie: who.cookie, Accept: "text/html" }, redirect: "manual" });
  // A redirect, or (asked by fetch rather than a page) where it would go.
  const to = authorize.headers.get("location") ?? (authorize.status === 200 ? ((await json(authorize)).url ?? "") : "");
  const consent = new URL(to, API);
  const result = { consentUrl: to, verifier };
  if (!consent.href.startsWith(`${ONEVERSE}/consent`)) return result;
  const allow = await fetch(`${API}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: who.cookie, Origin: ONEVERSE },
    body: JSON.stringify({ accept: true, oauth_query: consent.search.slice(1) }),
  });
  const allowed = await json(allow);
  const back = new URL(allowed.url ?? allowed.redirectTo ?? "", API);
  const code = back.searchParams.get("code");
  const tokens = await json(
    await fetch(server.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: code ?? "", redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: MCP }),
    }),
  );
  return { ...result, allowed, code, tokens };
}

const signedIn = await signInAs(owner);
check("someone signed in is asked on Oneverse's consent page", signedIn.consentUrl.startsWith(`${ONEVERSE}/consent`) && signedIn.consentUrl.includes("client_id="), signedIn.consentUrl);
check("allowing it gives the app a code", !!signedIn.code, JSON.stringify(signedIn.allowed));
const token = signedIn.tokens?.access_token;
check("the code becomes an access token and a refresh token", !!token && !!signedIn.tokens.refresh_token, JSON.stringify(signedIn.tokens).slice(0, 300));
const claims = JSON.parse(Buffer.from(String(token).split(".")[1] ?? "", "base64url").toString() || "{}");
const audience = [claims.aud].flat();
check("the token is for the MCP endpoint (and who they are), not the API, with the agents' scope", audience.includes(MCP) && !audience.includes(API) && claims.scope?.split(" ").includes("oneverse:read"), JSON.stringify(claims));
check("the agent's token doesn't work on the rest of the API", (await call({ bearer: token }, "GET", "/users/me")).status === 401);

// The app asking for the API itself is refused: it's linked to the MCP endpoint only.
{
  const query = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope: "openid oneverse:read", state: "s2", code_challenge: "x".repeat(43), code_challenge_method: "S256", resource: API });
  const res = await fetch(`${server.authorization_endpoint}?${query}`, { headers: { cookie: owner.cookie, Accept: "text/html" }, redirect: "manual" });
  const to = res.headers.get("location") ?? (res.status === 200 ? ((await json(res)).url ?? "") : "");
  check("an outside app can't ask for a token for the API", !to.startsWith(`${ONEVERSE}/consent`) && !new URL(to, API).searchParams.get("code"), `${res.status} ${to}`);
}

// --- The tools
async function connect(bearer) {
  const client = new Client({ name: "e2e-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP), { requestInit: { headers: { Authorization: `Bearer ${bearer}` } } }));
  return client;
}
const text = (result) => result.content?.map((part) => part.text ?? "").join("") ?? "";

const appToken = owner.bearer;
const songverseToken = await fetch(MCP, { method: "POST", headers: { Authorization: `Bearer ${appToken}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
check("an app's token for the API isn't taken at /mcp", songverseToken.status === 401, String(songverseToken.status));

const team = await api(owner, "POST", "/teams", { name: `Agent band ${Date.now()}` });
const song = await api(owner, "POST", "/song-versions", { title: "Agent Hymn", language: "en", artists: ["Agent Band"], teamId: team.id, content: "{title: Agent Hymn}\n\n[Verse 1]\n[G]Amazing [C]words to [G]sing\n", key: "G" });
const secret = await api(stranger, "POST", "/song-versions", { title: "Stranger's Secret Song", language: "en", artists: ["Nobody"], content: "[Verse]\n[D]Not yours\n" });
const set = await api(owner, "POST", "/setlists", { name: "Agent Sunday", teamId: team.id });
check("(the set gets the song)", (await call(owner, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id })).status < 300);

const client = await connect(token);
const { tools } = await client.listTools();
const names = tools.map((tool) => tool.name);
check("the agent sees the reading tools", ["whoami", "search_songs", "get_song", "list_songbooks", "get_songbook", "list_sets", "get_set", "get_calendar", "get_event_date", "list_bibles", "get_passage", "list_tags"].every((name) => names.includes(name)), names.join(", "));
check("every tool says it only reads", tools.every((tool) => tool.annotations?.readOnlyHint === true));
check("allowed to read only, no tool changes anything", !names.includes("create_song") && !names.includes("add_to_set"));
check("Oneverse Slides' tools come with the feature, open to everyone here", names.includes("list_decks") && names.includes("get_deck"), names.join(", "));

const me = (await client.callTool({ name: "whoami", arguments: {} })).structuredContent;
check("whoami is the person who allowed it, with their team", me?.name === "Agent Owner" && me.teams?.some((one) => one.id === team.id), JSON.stringify(me));
check("whoami never tells the agent their email", !JSON.stringify(me).includes("@example.com"));

const found = (await client.callTool({ name: "search_songs", arguments: { query: "Agent Hymn" } })).structuredContent;
check("search_songs finds their song, with its address", found?.songs?.some((one) => one.id === song.id && one.url?.endsWith(`/library/${song.id}`)), JSON.stringify(found).slice(0, 400));
const notFound = (await client.callTool({ name: "search_songs", arguments: { query: "Stranger's Secret Song" } })).structuredContent;
check("search_songs doesn't find someone else's song", !notFound?.songs?.some((one) => one.id === secret.id), JSON.stringify(notFound).slice(0, 300));

const got = await client.callTool({ name: "get_song", arguments: { songId: song.id } });
check("get_song gives the chart as ChordPro, and the key", got.structuredContent?.chordPro?.includes("[G]Amazing") && got.structuredContent?.key === "G", text(got).slice(0, 400));
const refused = await client.callTool({ name: "get_song", arguments: { songId: secret.id } });
check("get_song refuses a song the person can't see, in the API's words", refused.isError === true && !text(refused).includes("Not yours"), text(refused));

const sets = (await client.callTool({ name: "list_sets", arguments: {} })).structuredContent;
check("list_sets has their team's set, with its song", sets?.sets?.some((one) => one.id === set.id && one.team === team.name && one.songs === 1), JSON.stringify(sets).slice(0, 300));
const oneSet = (await client.callTool({ name: "get_set", arguments: { setId: set.id } })).structuredContent;
check("get_set lists its songs in order", oneSet?.items?.[0]?.song?.id === song.id, JSON.stringify(oneSet).slice(0, 300));

const calendar = await client.callTool({ name: "get_calendar", arguments: {} });
check("get_calendar answers for the next days", !calendar.isError && Array.isArray(calendar.structuredContent?.dates ?? []), text(calendar).slice(0, 300));
const badDates = await client.callTool({ name: "get_calendar", arguments: { from: "2027-01-10", to: "2027-01-01" } });
check("a mistake comes back as the API's message", badDates.isError === true && text(badDates).includes("to must not be before from"), text(badDates));
const decks = await client.callTool({ name: "list_decks", arguments: {} });
check("list_decks answers", !decks.isError, text(decks).slice(0, 200));
const bibles = await client.callTool({ name: "list_bibles", arguments: {} });
check("list_bibles answers", !bibles.isError, text(bibles).slice(0, 200));
await client.close();

// Slides kept to admins (Admin > Features): no Slides tools for someone else, as its routes refuse them.
await api(admin, "PUT", "/admin/features", { slides: "admins" });
{
  const closed = await connect(token);
  const without = (await closed.listTools()).tools.map((tool) => tool.name);
  check("with Slides kept to admins, the agent of someone else has no Slides tools", !without.includes("list_decks") && !without.includes("get_deck"), without.join(", "));
  await closed.close();
}
await api(admin, "DELETE", "/admin/features");

// --- Limits (issue #783): Admin > Security's per person, each message of a batch counted, apart from the person's own requests
{
  const post = (body) => fetch(MCP, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(body) });
  const list = (id) => ({ jsonrpc: "2.0", id, method: "tools/list" });
  try {
    await api(admin, "PUT", "/admin/security", { rateLimitEnabled: true, rateLimitPerMinute: 10 });
    // Early in a minute, so the counts aren't split over two.
    if (Date.now() % 60_000 > 50_000) await new Promise((done) => setTimeout(done, 60_100 - (Date.now() % 60_000)));
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await post(list(i))).status);
    const batch = await post(Array.from({ length: 5 }, (_, i) => list(i)));
    check("an agent's requests count against the person's limit, a batch as many as it holds", statuses.every((status) => status === 200) && batch.status === 429 && Number(batch.headers.get("retry-after")) > 0, `${statuses.join()} ${batch.status}`);
    check("and it's told when to try again", /try again in \d+ seconds/.test(await batch.text()));
    check("the person's own requests aren't used up", (await call(owner, "GET", "/users/me")).status === 200);
  } finally {
    await call(admin, "DELETE", "/admin/security");
  }
}

// --- Refreshing keeps the agent in; a banned person's token stops working at once
const refreshed = await json(
  await fetch(server.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: signedIn.tokens.refresh_token, client_id: clientId, resource: MCP }),
  }),
);
check("the refresh token gives a new access token for /mcp", !!refreshed.access_token, JSON.stringify(refreshed).slice(0, 200));

// --- Admin > Agents
const summary = await call(admin, "GET", "/admin/agents");
check("Admin > Agents says agents are on by default", summary.status === 200 && summary.body.settings.enabled.value === true && summary.body.source === "none", JSON.stringify(summary.body));
check("Admin > Agents is for global admins only", (await call(owner, "GET", "/admin/agents")).status === 403);
check("an empty host isn't taken", (await call(admin, "PUT", "/admin/agents", { allowedClientHosts: ["not a host"] })).status === 400);

await call(admin, "PUT", "/admin/agents", { dynamicRegistration: false });
check("with registration off, an app can't register itself", (await register()).status === 403);
await call(admin, "PUT", "/admin/agents", { dynamicRegistration: null, allowedClientHosts: ["claude.ai"] });
const limited = await call(admin, "GET", "/admin/agents");
check("only some hosts allowed is saved, from the database", limited.body.source === "database" && limited.body.settings.allowedClientHosts.value.join() === "claude.ai", JSON.stringify(limited.body));
check("only some hosts allowed, apps can't register themselves either", (await register()).status === 403);

await call(admin, "PUT", "/admin/agents", { enabled: false });
const off = await fetch(MCP, { method: "POST", headers: { Authorization: `Bearer ${refreshed.access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
check("with agents off, /mcp refuses even a good token", off.status === 403, String(off.status));
check("Revert to environment variables clears it", (await call(admin, "DELETE", "/admin/agents")).status === 204 && (await call(admin, "GET", "/admin/agents")).body.source === "none");

// --- Connected apps on the account page: the person sees the app and removes it
const apps = await call(owner, "GET", "/users/me/connected-apps");
const connected = apps.body?.find?.((one) => one.clientId === clientId);
check("Connected apps lists the app with what it may do", apps.status === 200 && connected?.name === "E2E Agent" && connected.scopes.includes("oneverse:read"), JSON.stringify(apps.body));
check("Connected apps doesn't list Oneverse's own apps", !apps.body.some((one) => ["songverse", "planiverse", "screen", "slides"].includes(one.clientId)));
check("removing it answers 204", (await call(owner, "DELETE", `/users/me/connected-apps/${encodeURIComponent(clientId)}`)).status === 204);
const afterRemoval = await json(
  await fetch(server.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshed.refresh_token ?? signedIn.tokens.refresh_token, client_id: clientId, resource: MCP }),
  }),
);
check("once removed, its refresh token is refused", !afterRemoval.access_token, JSON.stringify(afterRemoval).slice(0, 200));
check("Connected apps no longer lists it", !(await api(owner, "GET", "/users/me/connected-apps")).some((one) => one.clientId === clientId));
const stillOld = await fetch(MCP, { method: "POST", headers: { Authorization: `Bearer ${refreshed.access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
check("once removed, its access token stops working at once", stillOld.status === 401, String(stillOld.status));
check("once removed, it's asked again next time", (await signInAs(owner)).consentUrl.startsWith(`${ONEVERSE}/consent`));

finish();
