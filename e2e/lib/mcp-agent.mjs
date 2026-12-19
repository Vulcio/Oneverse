// An AI app connecting to the MCP endpoint (issue #751), as Claude or Codex
// would: it registers itself, the person allows it on the consent page, and
// it gets a token for /mcp.
import { createHash, randomBytes } from "node:crypto";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { API, ONEVERSE } from "./harness.mjs";

export const MCP = `${API}/mcp`;
const REDIRECT = "http://127.0.0.1:7997/callback";

const json = async (res) => {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/** A self-registered app named `name`; `signIn(who, scope)` gives the access token `who` allows it. */
export async function registerApp(name) {
  const server = await json(await fetch(`${API}/.well-known/oauth-authorization-server`));
  const registered = await json(
    await fetch(server.registration_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
    }),
  );
  const clientId = registered.client_id;
  async function signIn(who, scope) {
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const query = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope, state: "s", code_challenge: challenge, code_challenge_method: "S256", resource: MCP });
    const authorize = await fetch(`${server.authorization_endpoint}?${query}`, { headers: { cookie: who.cookie, Accept: "text/html" }, redirect: "manual" });
    const to = authorize.headers.get("location") ?? (authorize.status === 200 ? ((await json(authorize)).url ?? "") : "");
    const consent = new URL(to, API);
    if (!consent.href.startsWith(`${ONEVERSE}/consent`)) throw new Error(`Not sent to the consent page: ${to}`);
    const allowed = await json(await fetch(`${API}/api/auth/oauth2/consent`, { method: "POST", headers: { "Content-Type": "application/json", cookie: who.cookie, Origin: ONEVERSE }, body: JSON.stringify({ accept: true, oauth_query: consent.search.slice(1) }) }));
    const code = new URL(allowed.url ?? "", API).searchParams.get("code");
    const tokens = await json(
      await fetch(server.token_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: code ?? "", redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: MCP }),
      }),
    );
    if (!tokens.access_token) throw new Error(`No token: ${JSON.stringify(tokens)}`);
    return tokens.access_token;
  }
  return { clientId, signIn };
}

/** An MCP client with `bearer`; `call(name, args)` answers { data, text, isError }. */
export async function connect(bearer) {
  const client = new Client({ name: "e2e-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP), { requestInit: { headers: { Authorization: `Bearer ${bearer}` } } }));
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { data: result.structuredContent, text: result.content?.map((part) => part.text ?? "").join("") ?? "", isError: result.isError === true };
  };
  return { client, call };
}
