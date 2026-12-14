// Doc share notifications: the newly-added person is told, nobody else is,
// and re-saving an already-shared doc stays quiet. Self-cleaning.
// Needs the local superuser smoke@test.local / Smoke12345! and a running PB.
const BASE = "http://127.0.0.1:8090";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  cond ? pass++ : fail++;
  console.log((cond ? "PASS" : "FAIL") + "  " + name + (extra ? "  [" + extra + "]" : ""));
};

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

const su = (await api("/api/collections/_superusers/auth-with-password", {
  method: "POST", body: { identity: "smoke@test.local", password: "Smoke12345!" },
})).json.token;

const mkUser = async (username, full_name) =>
  (await api("/api/collections/users/records", {
    method: "POST", token: su,
    body: { username, password: "ZzShare12345!", passwordConfirm: "ZzShare12345!", full_name, roles: ["smm"], active: true },
  })).json;

const author = await mkUser("zzsauthor", "ZZ Author");
const rahul = await mkUser("zzsrahul", "ZZ Rahul");
const priya = await mkUser("zzspriya", "ZZ Priya");

const authorTok = (await api("/api/collections/users/auth-with-password", {
  method: "POST", body: { identity: "zzsauthor", password: "ZzShare12345!" },
})).json.token;

const inbox = async (userId) =>
  ((await api(`/api/collections/notifications/records?perPage=200&filter=${encodeURIComponent(`user="${userId}"`)}`, { token: su })).json.items ?? []);

// ---- 1. a private doc tells nobody -------------------------------------------
const doc = (await api("/api/collections/docs/records", {
  method: "POST", token: authorTok,
  body: { title: "Reel production SOP", content: "<p>x</p>", category: "sop", owner: author.id, visibility: "private" },
})).json;
ok("author creates a private doc", !!doc.id, "status " + (doc.id ? 200 : "err"));
ok("nobody is notified about a private doc", (await inbox(rahul.id)).length === 0);

// ---- 2. sharing tells exactly the person added ------------------------------
await api("/api/collections/docs/records/" + doc.id, {
  method: "PATCH", token: authorTok, body: { shared_with: [rahul.id] },
});
const rahulFirst = await inbox(rahul.id);
ok("the person added is notified", rahulFirst.length === 1, JSON.stringify(rahulFirst.map((n) => n.message)));
ok("the message names the sharer and the doc",
  rahulFirst[0]?.message === 'ZZ Author shared the doc "Reel production SOP" with you.',
  rahulFirst[0]?.message);
ok("the notification links to the doc", rahulFirst[0]?.link === "/docs/" + doc.id, rahulFirst[0]?.link);
ok("nobody else is notified", (await inbox(priya.id)).length === 0);

// ---- 3. re-saving an already-shared doc stays quiet -------------------------
await api("/api/collections/docs/records/" + doc.id, {
  method: "PATCH", token: authorTok, body: { summary: "edited, same people" },
});
ok("editing a shared doc doesn't re-notify", (await inbox(rahul.id)).length === 1);

// ---- 4. adding a second person tells only the new one ----------------------
await api("/api/collections/docs/records/" + doc.id, {
  method: "PATCH", token: authorTok, body: { shared_with: [rahul.id, priya.id] },
});
ok("the newly added person is notified", (await inbox(priya.id)).length === 1);
ok("the person already on it is not notified again", (await inbox(rahul.id)).length === 1);

// ---- 5. removing someone doesn't notify anyone -----------------------------
await api("/api/collections/docs/records/" + doc.id, {
  method: "PATCH", token: authorTok, body: { shared_with: [rahul.id] },
});
ok("removing someone notifies nobody", (await inbox(priya.id)).length === 1 && (await inbox(rahul.id)).length === 1);

// ---- 6. the author never messages themself ---------------------------------
await api("/api/collections/docs/records/" + doc.id, {
  method: "PATCH", token: authorTok, body: { shared_with: [rahul.id, author.id] },
});
ok("the author isn't notified about their own doc", (await inbox(author.id)).length === 0);

// ---- cleanup ----------------------------------------------------------------
await api("/api/collections/docs/records/" + doc.id, { method: "DELETE", token: su });
for (const u of [author, rahul, priya])
  await api("/api/collections/users/records/" + u.id, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
