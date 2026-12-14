// Phase 5 smoke test: pb_hooks (assignment alerts, leave-aware crons, cycle
// auto-spawn, inactive-login block) + the assignee-visibility rules.
// Creates clearly-named "ZZ Test …" records and deletes them all at the end.
// Needs the local superuser smoke@test.local / Smoke12345! and a running PB.
const BASE = "http://127.0.0.1:8090";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  cond ? pass++ : fail++;
  console.log((cond ? "PASS" : "FAIL") + "  " + name + (extra ? "  [" + extra + "]" : ""));
};

const istDate = (offsetDays = 0) =>
  new Date(Date.now() + 5.5 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10);
const pbDate = (dateStr) => `${dateStr} 00:00:00.000Z`;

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
  method: "POST",
  body: { identity: "smoke@test.local", password: "Smoke12345!" },
})).json.token;

const notifsFor = async (userId) =>
  (await api(`/api/collections/notifications/records?perPage=100&filter=${encodeURIComponent(`user="${userId}"`)}&sort=-created`, { token: su })).json.items;

// ---- setup: throwaway user (on NO team), client, project, task -------------
const zzUser = (await api("/api/collections/users/records", { method: "POST", token: su, body: {
  username: "zztest", password: "ZzTest12345!", passwordConfirm: "ZzTest12345!",
  full_name: "ZZ Test User", roles: ["designer"], active: true, whatsapp_number: "+911111111111",
}})).json;

const zzClient = (await api("/api/collections/clients/records", { method: "POST", token: su, body: {
  brand_name: "ZZ Test Client", engagement_type: "both", cycle_type: "rolling_30",
  status: "active", assigned_team: [], // deliberately empty — tests pure-assignee visibility
}})).json;

const zzProject = (await api("/api/collections/projects/records", { method: "POST", token: su, body: {
  client: zzClient.id, name: "ZZ Test Project", status: "active",
}})).json;

const zzTask = (await api("/api/collections/project_tasks/records", { method: "POST", token: su, body: {
  project: zzProject.id, title: "ZZ test task", status: "todo", assignee: zzUser.id,
  due_date: pbDate(istDate(0)),
}})).json;

// ---- 1. task-assignment hook fired on create -------------------------------
let n = await notifsFor(zzUser.id);
ok("project-task assignment creates notification", n.some((x) => x.message.includes("ZZ test task")), n[0]?.message ?? "none");

// ---- 2. pure assignee (no team) sees the project ----------------------------
const imp = (await api(`/api/collections/users/impersonate/${zzUser.id}`, { method: "POST", token: su, body: { duration: 300 } })).json.token;
const visProjects = (await api("/api/collections/projects/records?expand=client", { token: imp })).json;
const zzVisible = visProjects.items?.find((p) => p.id === zzProject.id);
ok("task assignee (no team) sees parent project", !!zzVisible);
ok("…and the client name resolves for them", zzVisible?.expand?.client?.brand_name === "ZZ Test Client");

// ---- 3. content-item assignment hook + due-today job ------------------------
const postTypes = (await api("/api/collections/post_types/records", { token: su })).json.items;
const reelId = postTypes.find((p) => p.name === "Reel").id;
const zzItem = (await api("/api/collections/content_items/records", { method: "POST", token: su, body: {
  client: zzClient.id, post_type: reelId, stage: "design", assignee: zzUser.id,
  due_date: pbDate(istDate(0)),
}})).json;
n = await notifsFor(zzUser.id);
ok("content-item assignment creates notification", n.some((x) => x.message.startsWith("New task: Reel for ZZ Test Client")), n[0]?.message ?? "none");

const dueRun = (await api("/api/orbit/jobs/due-today", { method: "POST", token: su })).json;
n = await notifsFor(zzUser.id);
ok("due-today job notifies assignee", n.some((x) => x.message.startsWith("Due today:")), JSON.stringify(dueRun));

// ---- 4. tomorrow digest ------------------------------------------------------
await api(`/api/collections/content_items/records/${zzItem.id}`, { method: "PATCH", token: su, body: { due_date: pbDate(istDate(1)) } });
await api(`/api/collections/project_tasks/records/${zzTask.id}`, { method: "PATCH", token: su, body: { due_date: pbDate(istDate(1)) } });
const digestRun = (await api("/api/orbit/jobs/digest", { method: "POST", token: su })).json;
n = await notifsFor(zzUser.id);
const digest = n.find((x) => x.message.startsWith("Tomorrow:"));
ok("evening digest groups tomorrow's work into ONE message", !!digest && digest.message.includes("Reel (ZZ Test Client)") && digest.message.includes("ZZ test task"), digest?.message ?? JSON.stringify(digestRun));

// ---- 5. leave-aware: on-leave user is skipped, managers are told -------------
await api("/api/collections/time_off/records", { method: "POST", token: su, body: {
  user: zzUser.id, start_date: pbDate(istDate(0)), end_date: pbDate(istDate(2)), reason: "ZZ test leave",
}});
const before = (await notifsFor(zzUser.id)).length;
const leaveRun = (await api("/api/orbit/jobs/digest", { method: "POST", token: su })).json;
const after = (await notifsFor(zzUser.id)).length;
ok("user on leave gets NO ping", after === before, `before=${before} after=${after}`);
ok("job reports them as on leave", JSON.stringify(leaveRun).includes("ZZ Test User"), JSON.stringify(leaveRun));
const admins = (await api(`/api/collections/users/records?filter=${encodeURIComponent('roles ~ "admin"')}`, { token: su })).json.items;
const adminNotifs = await notifsFor(admins[0].id);
ok("managers/admins notified who is out", adminNotifs.some((x) => x.message.includes("On leave tomorrow: ZZ Test User")), adminNotifs[0]?.message ?? "none");

// ---- 6. cycle auto-spawn ------------------------------------------------------
await api("/api/collections/client_deliverables/records", { method: "POST", token: su, body: { client: zzClient.id, post_type: reelId, quantity: 2 } });
const staticId = postTypes.find((p) => p.name === "Static").id;
await api("/api/collections/client_deliverables/records", { method: "POST", token: su, body: { client: zzClient.id, post_type: staticId, quantity: 1 } });
await api("/api/collections/cycles/records", { method: "POST", token: su, body: {
  client: zzClient.id, start_date: pbDate(istDate(-40)), end_date: pbDate(istDate(-10)),
  label: "ZZ old cycle", status: "active", quota_total: 3,
}});
const spawnRun = (await api("/api/orbit/jobs/spawn", { method: "POST", token: su })).json;
ok("spawn job creates the next cycle", JSON.stringify(spawnRun).includes("ZZ Test Client"), JSON.stringify(spawnRun));
const cycles = (await api(`/api/collections/cycles/records?filter=${encodeURIComponent(`client="${zzClient.id}"`)}&sort=-start_date`, { token: su })).json.items;
ok("old cycle closed, new cycle active", cycles.length === 2 && cycles[0].status === "active" && cycles[1].status === "closed", cycles.map((c) => `${c.label}:${c.status}`).join(" | "));
const newItems = (await api(`/api/collections/content_items/records?filter=${encodeURIComponent(`cycle="${cycles[0].id}"`)}&sort=publish_date`, { token: su })).json.items;
ok("3 slots auto-distributed & interleaved", newItems.length === 3 && new Set(newItems.map((i) => i.post_type)).size === 2, newItems.map((i) => i.publish_date.slice(0, 10)).join(", "));
const spawnAgain = (await api("/api/orbit/jobs/spawn", { method: "POST", token: su })).json;
ok("duplicate guard: second run spawns nothing", !JSON.stringify(spawnAgain).includes("ZZ Test Client"), JSON.stringify(spawnAgain));

// ---- 7. deactivated account can't log in --------------------------------------
await api(`/api/collections/users/records/${zzUser.id}`, { method: "PATCH", token: su, body: { active: false } });
const blocked = await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: "zztest", password: "ZzTest12345!" } });
ok("deactivated user blocked at the API", blocked.status === 400, `status=${blocked.status} ${JSON.stringify(blocked.json?.message)}`);

// ---- cleanup -------------------------------------------------------------------
await api(`/api/collections/clients/records/${zzClient.id}`, { method: "DELETE", token: su }); // cascades cycles/items/deliverables/projects/tasks
await api(`/api/collections/users/records/${zzUser.id}`, { method: "DELETE", token: su }); // cascades their notifications + time_off
for (const admin of admins) {
  const list = await notifsFor(admin.id);
  for (const x of list.filter((x) => x.message.includes("ZZ Test") || x.message.includes("ZZ test"))) {
    await api(`/api/collections/notifications/records/${x.id}`, { method: "DELETE", token: su });
  }
}
const leftover = (await api(`/api/collections/clients/records?filter=${encodeURIComponent('brand_name~"ZZ"')}`, { token: su })).json;
ok("cleanup complete", leftover.totalItems === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
