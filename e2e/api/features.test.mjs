// Features not ready for everyone (Admin > Features): Oneverse Slides for admins
// only until it's opened to everyone. CI opens it with FEATURES_FOR_EVERYONE;
// a choice saved in Admin wins over that, and is cleared at the end.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const admin = await user("Feature admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const person = await user("Feature person");
const set = await api(person, "POST", "/setlists", { name: `Features ${stamp}` });

let r = await call(person, "GET", "/admin/features");
check("only admins see the features' settings", r.status === 403, String(r.status));
r = await call(admin, "PUT", "/admin/features", { slides: "admins" });
check("an admin keeps Oneverse Slides for admins", r.status === 204, JSON.stringify(r.body));
r = await call(admin, "GET", "/admin/features");
check("…saved here, it says so", r.body?.features?.some((feature) => feature.key === "slides" && feature.audience === "admins" && feature.source === "database"), JSON.stringify(r.body));
r = await call(admin, "PUT", "/admin/features", { slides: "some" });
check("…an audience that doesn't exist is refused", r.status === 400, JSON.stringify(r.body));

const me = await api(person, "GET", "/users/me");
check("someone else doesn't have it", Array.isArray(me.features) && !me.features.includes("slides"), JSON.stringify(me.features));
check("…nor see it among their apps", !(await api(person, "GET", "/users/me/apps")).some((link) => link.app === "slides"));
r = await call(person, "GET", "/decks");
check("…and the API refuses its decks", r.status === 403 && r.body?.code === "FEATURE_OFF", JSON.stringify(r.body));
check("an admin has it, and their decks", (await api(admin, "GET", "/users/me")).features?.includes("slides") && (await call(admin, "GET", "/decks")).status === 200);
const deck = await api(admin, "POST", "/decks", { name: `Admin's deck ${stamp}` });
r = await call(person, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
check("…a deck can't be put in a set by someone it isn't open to", r.status === 403, JSON.stringify(r.body));

r = await call(admin, "PUT", "/admin/features", { slides: "everyone" });
check("opened to everyone", r.status === 204, JSON.stringify(r.body));
check("…everyone has it at once", (await api(person, "GET", "/users/me")).features?.includes("slides") && (await call(person, "GET", "/decks")).status === 200);

// The Grid view (issue #238): admins only while the bars are reworked.
r = await call(admin, "PUT", "/admin/features", { gridView: "admins" });
check("an admin keeps the Grid view for admins", r.status === 204, JSON.stringify(r.body));
check("…someone else doesn't have it", !(await api(person, "GET", "/users/me")).features?.includes("gridView"));
check("…an admin does", (await api(admin, "GET", "/users/me")).features?.includes("gridView"));

r = await call(admin, "DELETE", "/admin/features");
check("reverted to the environment", r.status === 204 && (await api(admin, "GET", "/admin/features")).features.every((feature) => feature.source !== "database"), String(r.status));

finish();
