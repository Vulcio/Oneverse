// Signing up with an email that already has an account (issue #640). BetterAuth answered it like a
// new account and sent nothing, so the person waited for a verification email that never came: now
// sign-up says the email has an account (any letter case), and Admin > Users says how each person
// signs in (Google with their address joins their account).
import { readFileSync } from "node:fs";
import { API, LOG, ORIGIN, WEB, call, check, finish, logOffset, sql, stamp, user } from "../lib/harness.mjs";

async function signUp(email, callbackURL) {
  const res = await fetch(`${API}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ email, password: "another-password", name: "Someone new", ...(callbackURL && { callbackURL }) }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const accounts = (email) => sql(`select count(*) from "User" where lower(email) = lower('${email}')`);

const admin = await user("Admin");
sql(`update "User" set "isGlobalAdmin" = true where id = '${admin.id}'`);
const existing = await user("Existing");

// Again with their address, from a team's invite link: told it has an account, nothing made, nothing sent.
let offset = logOffset();
let r = await signUp(existing.email, `${WEB}/join/e2e-${stamp}`);
check("signing up again says the email has an account", r.status === 422 && r.body.code === "ACCOUNT_EXISTS", JSON.stringify(r));
check("and makes no second account", accounts(existing.email) === "1", accounts(existing.email));
await new Promise((resolve) => setTimeout(resolve, 1000));
check("and sends no verification email", !readFileSync(LOG, "utf8").slice(offset).includes(`To: ${existing.email}`), "");
r = await signUp(existing.email.toUpperCase());
check("in any letter case", r.status === 422 && r.body.code === "ACCOUNT_EXISTS", JSON.stringify(r));

// An older account stored in another letter case gets no second one (BetterAuth looks it up in lower case).
const older = await user("Older");
const mixed = older.email.replace(/^e2e/, "E2E").replace(/@example\.com$/, "@Example.com");
sql(`update "User" set email = '${mixed}' where id = '${older.id}'`);
r = await signUp(older.email);
check("an address stored in another letter case is found", r.status === 422 && r.body.code === "ACCOUNT_EXISTS", JSON.stringify(r));
check("and has one account still", accounts(older.email) === "1", accounts(older.email));

// Admin > Users says how each person signs in.
const methods = async (who) => (await call(admin, "GET", "/admin/users")).body.find((one) => one.id === who.id)?.signInMethods;
r = await methods(existing);
check("Admin > Users shows a password", JSON.stringify(r) === '["password"]', JSON.stringify(r));
sql(`insert into "Account" (id, "userId", "accountId", "providerId", "updatedAt") values ('e2e-google-${stamp}', '${existing.id}', 'google-${stamp}', 'google', now())`);
r = await methods(existing);
check("and Google once it's joined", JSON.stringify(r) === '["password","google"]', JSON.stringify(r));

finish();
