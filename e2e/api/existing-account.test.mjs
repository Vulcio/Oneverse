// Signing up with an email that already has an account (issue #640). The answer is the same as for a
// new account, so nobody can find out which emails have one, but its owner is emailed to sign in
// instead, back where they were (an invitation's page) - before, nothing came and they waited for a
// verification email. An address stored in another letter case gets no second account, and Admin >
// Users says how each person signs in (Google with their address joins their account).
import { API, ORIGIN, WEB, call, check, finish, logOffset, sql, stamp, user, waitForLog } from "../lib/harness.mjs";

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

// Again with their address, from a team's invite link: answered like a new account, nothing made.
const joinPage = `${WEB}/join/e2e-${stamp}`;
let offset = logOffset();
let r = await signUp(existing.email, joinPage);
check("signing up again answers like a new account", r.status === 200 && r.body.token === null, JSON.stringify(r));
check("and makes no second account", accounts(existing.email) === "1", accounts(existing.email));
const [mail] = await waitForLog(offset, new RegExp(`To: ${escape(existing.email)}\\nSubject: You already have a Oneverse account\\n\\n[^]*?If it wasn't you`));
check("the owner is emailed to sign in instead", mail.includes(joinPage), mail);
check("with how they signed in before", mail.includes("You signed in before with your password."), mail);

// Without where they were: the sign-in page.
offset = logOffset();
await signUp(existing.email);
const [plain] = await waitForLog(offset, new RegExp(`To: ${escape(existing.email)}\\nSubject: You already have a Oneverse account\\n\\n[^\\n]*\\n\\n\\S+`));
check("or to the sign-in page", /\/sign-in$/.test(plain.split("\n").at(-1)), plain);

// An older account stored in another letter case gets no second one (BetterAuth looks it up in lower case).
const older = await user("Older");
const mixed = older.email.replace(/^e2e/, "E2E").replace(/@example\.com$/, "@Example.com");
sql(`update "User" set email = '${mixed}' where id = '${older.id}'`);
r = await signUp(older.email);
check("an address in another letter case is refused", r.status === 422 && r.body.code === "ACCOUNT_EXISTS", JSON.stringify(r));
check("and has one account still", accounts(older.email) === "1", accounts(older.email));

// Admin > Users says how each person signs in.
const methods = async (who) => (await call(admin, "GET", "/admin/users")).body.find((one) => one.id === who.id)?.signInMethods;
r = await methods(existing);
check("Admin > Users shows a password", JSON.stringify(r) === '["password"]', JSON.stringify(r));
sql(`insert into "Account" (id, "userId", "accountId", "providerId", "updatedAt") values ('e2e-google-${stamp}', '${existing.id}', 'google-${stamp}', 'google', now())`);
r = await methods(existing);
check("and Google once it's joined", JSON.stringify(r) === '["password","google"]', JSON.stringify(r));

finish();
