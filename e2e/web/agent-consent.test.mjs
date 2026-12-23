// AI agents' consent page and Connected apps (issue #751): an outside app that
// registered itself sends the person to Oneverse's consent page, which names
// it as unverified and says what it may do; Deny goes back to the app with an
// error, Allow with a code. The app is then in Settings > Account > Connected
// apps, with the address to connect another, and Remove takes it away.
// Admin > Agents in Songverse keeps the hosts allowed, and turns registration
// off while some are.
import { chromium } from "playwright";
import { API, ONEVERSE, api, check, finish, signIn, sql, stepper, user } from "../lib/harness.mjs";

const REDIRECT = "http://127.0.0.1:7998/callback";
const MCP = `${API}/mcp`;

const owner = await user("Consent Owner");
const admin = await user("Consent Admin");
sql(`update "User" set "isGlobalAdmin" = true where id = '${admin.id}'`);
const server = await (await fetch(`${API}/.well-known/oauth-authorization-server`)).json();
const registered = await (
  await fetch(server.registration_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "Consent Agent", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
  })
).json();
const authorizeUrl = (state) =>
  `${server.authorization_endpoint}?${new URLSearchParams({ response_type: "code", client_id: registered.client_id, redirect_uri: REDIRECT, scope: "openid profile offline_access oneverse:read", state, code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", code_challenge_method: "S256", resource: MCP })}`;

let page;
const step = stepper(() => page);
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  // Signed in at Oneverse: its session cookie (localhost: cookies ignore ports).
  await context.addCookies(owner.cookie.split("; ").map((pair) => ({ name: pair.slice(0, pair.indexOf("=")), value: pair.slice(pair.indexOf("=") + 1), domain: "localhost", path: "/" })));
  page = await context.newPage();
  // The app's callback isn't served: noted, then answered here.
  const callbacks = [];
  await page.route(`${REDIRECT}**`, (route) => {
    callbacks.push(new URL(route.request().url()));
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>back in the app</p>" });
  });

  await step("the consent page names the app, unverified, and what it may do", async () => {
    await page.goto(authorizeUrl("deny"));
    await page.waitForURL(`${ONEVERSE}/consent**`);
    const card = page.getByTestId("consent-card");
    await card.waitFor();
    check("asks about the app by the name it gave", (await card.textContent()).includes("Allow Consent Agent to use your Oneverse?"), await card.textContent());
    check("says it's unverified", await page.getByTestId("consent-unverified").isVisible());
    check("says it acts as them, by name", (await card.textContent()).includes("Consent Owner"));
    check("says what it reads", (await card.textContent()).includes("Read your songs, songbooks, sets, calendar and slides"));
  });

  await step("Deny goes back to the app without a code", async () => {
    await page.getByRole("button", { name: "Deny" }).click();
    await page.waitForURL(`${REDIRECT}**`);
    const back = callbacks.at(-1);
    check("the app hears access_denied", back?.searchParams.get("error") === "access_denied" && !back.searchParams.has("code"), back?.href);
  });

  await step("Allow goes back to the app with a code", async () => {
    await page.goto(authorizeUrl("allow"));
    await page.waitForURL(`${ONEVERSE}/consent**`);
    await page.getByTestId("consent-allow").click();
    await page.waitForURL(`${REDIRECT}**`);
    const back = callbacks.at(-1);
    check("with a code and its state", !!back?.searchParams.get("code") && back.searchParams.get("state") === "allow", back?.href);
  });

  await step("Connected apps lists it, with the address to connect another", async () => {
    await page.goto(`${ONEVERSE}/settings/account`);
    const card = page.getByTestId("connected-apps");
    await card.getByTestId("connected-app").first().waitFor();
    const row = card.getByTestId("connected-app").filter({ hasText: "Consent Agent" });
    check("the app is listed", (await row.count()) === 1);
    check("marked unverified", (await row.textContent()).includes("unverified"));
    check("the MCP address is shown", (await card.getByTestId("mcp-address").textContent()) === MCP, await card.getByTestId("mcp-address").textContent());
  });

  await step("Remove, confirmed, takes it away", async () => {
    const row = page.getByTestId("connected-app").filter({ hasText: "Consent Agent" });
    await row.getByRole("button", { name: "Remove", exact: true }).click();
    await row.getByRole("button", { name: "Remove access", exact: true }).click();
    await page.getByText("No apps connected yet.").waitFor();
    check("no longer listed", (await page.getByTestId("connected-app").count()) === 0);
  });

  await step("Admin > Agents: hosts saved, registration off while some are, then reverted", async () => {
    const adminPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page = adminPage;
    await signIn(adminPage, admin);
    await adminPage.goto(`${ONEVERSE}/admin/agents`);
    await adminPage.getByRole("heading", { name: "Agents" }).waitFor();
    check("the MCP address is shown", (await adminPage.getByTestId("mcp-address").textContent()) === MCP);
    check("on by default", await adminPage.getByTestId("agents-enabled").isChecked());
    await adminPage.getByTestId("agents-hosts").fill("Claude.ai\nchatgpt.com");
    check("registration greyed out while some hosts are listed", (await adminPage.getByTestId("agents-registration").isDisabled()) && !(await adminPage.getByTestId("agents-registration").isChecked()));
    await adminPage.getByTestId("agents-save").click();
    await adminPage.getByTestId("agents-source").filter({ hasText: "saved in the database" }).waitFor();
    const saved = await api(admin, "GET", "/admin/agents");
    check("hosts saved, lower case", JSON.stringify(saved.settings.allowedClientHosts.value) === JSON.stringify(["claude.ai", "chatgpt.com"]), JSON.stringify(saved));
    await adminPage.getByRole("button", { name: "Revert to environment variables" }).click();
    await adminPage.getByRole("button", { name: "Confirm revert" }).click();
    await adminPage.waitForFunction(() => document.querySelector('[data-testid="agents-hosts"]')?.value === "");
    check("back to any host", (await api(admin, "GET", "/admin/agents")).settings.allowedClientHosts.value.length === 0);
  });
} finally {
  await browser.close();
}
finish();
