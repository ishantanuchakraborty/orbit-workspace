// Meeting invites go only to people newly added — editing a meeting must not
// re-invite everyone who already knew about it. Self-cleaning.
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

for (const [col, filter] of [["meetings", 'title ~ "ZZM "'], ["users", 'username ~ "zzm"']]) {
  const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: su });
  for (const r of json?.items ?? []) await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: su });
}

const mkUser = async (username, roles = ["smm"]) => {
  const res = await api("/api/collections/users/records", {
    method: "POST", token: su,
    body: { username, password: "ZzMeet12345!", passwordConfirm: "ZzMeet12345!", full_name: "ZZM " + username, roles, active: true },
  });
  if (!res.json?.id) throw new Error("could not create " + username);
  return res.json;
};

// only admins and managers may create meetings
const owner = await mkUser("zzmowner", ["manager"]);
const first = await mkUser("zzmfirst");
const second = await mkUser("zzmsecond");
const ownerTok = (await api("/api/collections/users/auth-with-password", {
  method: "POST", body: { identity: "zzmowner", password: "ZzMeet12345!" },
})).json.token;

const inbox = async (userId) =>
  ((await api(`/api/collections/notifications/records?perPage=200&filter=${encodeURIComponent(`user="${userId}"`)}`, { token: su })).json.items ?? []);

// ---- 1. creating with someone on it invites them ---------------------------
const meeting = (await api("/api/collections/meetings/records", {
  method: "POST", token: ownerTok,
  body: {
    title: "ZZM Client review", meeting_type: "internal", owner: owner.id,
    start: "2026-09-01 10:00:00Z", end: "2026-09-01 11:00:00Z",
    shared_with: [first.id],
  },
})).json;
if (!meeting?.id) throw new Error("meeting not created: " + JSON.stringify(meeting));
await new Promise((r) => setTimeout(r, 400));
ok("the person it's shared with is invited", (await inbox(first.id)).length === 1);
ok("the owner doesn't invite themself", (await inbox(owner.id)).length === 0);

// ---- 2. editing something else doesn't re-invite ---------------------------
await api("/api/collections/meetings/records/" + meeting.id, {
  method: "PATCH", token: ownerTok, body: { title: "ZZM Client review (moved room)" },
});
await new Promise((r) => setTimeout(r, 400));
ok("editing a meeting doesn't re-invite the people already on it", (await inbox(first.id)).length === 1,
  String((await inbox(first.id)).length));

// ---- 3. adding a second person tells only them -----------------------------
await api("/api/collections/meetings/records/" + meeting.id, {
  method: "PATCH", token: ownerTok, body: { shared_with: [first.id, second.id] },
});
await new Promise((r) => setTimeout(r, 400));
ok("the newly added person is invited", (await inbox(second.id)).length === 1);
ok("the person already on it isn't invited twice", (await inbox(first.id)).length === 1,
  String((await inbox(first.id)).length));

// ---- 4. removing someone invites nobody ------------------------------------
await api("/api/collections/meetings/records/" + meeting.id, {
  method: "PATCH", token: ownerTok, body: { shared_with: [first.id] },
});
await new Promise((r) => setTimeout(r, 400));
ok("removing someone invites nobody", (await inbox(first.id)).length === 1 && (await inbox(second.id)).length === 1);

// ---- cleanup ----------------------------------------------------------------
await api("/api/collections/meetings/records/" + meeting.id, { method: "DELETE", token: su });
for (const u of [owner, first, second]) await api("/api/collections/users/records/" + u.id, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
