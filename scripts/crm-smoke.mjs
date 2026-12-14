// CRM permission smoke test: role wall, own-leads scoping, manager-manages-crm
// (no escalation), and internal-data hardening. Self-cleaning "ZZ" data.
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
  method: "POST",
  body: { identity: "smoke@test.local", password: "Smoke12345!" },
})).json.token;

const todayIST = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

const mk = (body) => api("/api/collections/users/records", { method: "POST", token: su, body });
const login = (u, p) => api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: u, password: p } });

// actors
const admin = (await mk({ username: "zzadmin", password: "ZzAdmin12345!", passwordConfirm: "ZzAdmin12345!", full_name: "ZZ Admin", roles: ["admin"], active: true })).json;
const manager = (await mk({ username: "zzmgr", password: "ZzMgr123456!", passwordConfirm: "ZzMgr123456!", full_name: "ZZ Manager", roles: ["manager"], active: true })).json;
const designer = (await mk({ username: "zzdes", password: "ZzDes123456!", passwordConfirm: "ZzDes123456!", full_name: "ZZ Designer", roles: ["designer"], active: true })).json;
const crmA = (await mk({ username: "zzcrma", password: "ZzCrmA12345!", passwordConfirm: "ZzCrmA12345!", full_name: "ZZ CRM A", roles: ["crm"], active: true, whatsapp_number: "+911234500001" })).json;
const crmB = (await mk({ username: "zzcrmb", password: "ZzCrmB12345!", passwordConfirm: "ZzCrmB12345!", full_name: "ZZ CRM B", roles: ["crm"], active: true })).json;

const mgrTok = (await login("zzmgr", "ZzMgr123456!")).json.token;
const desTok = (await login("zzdes", "ZzDes123456!")).json.token;
const crmATok = (await login("zzcrma", "ZzCrmA12345!")).json.token;
const crmBTok = (await login("zzcrmb", "ZzCrmB12345!")).json.token;

// ---- 1. manager can create a crm user; cannot create internal/admin --------
const mgrMakesCrm = await api("/api/collections/users/records", { method: "POST", token: mgrTok, body: { username: "zzcrmc", password: "ZzCrmC12345!", passwordConfirm: "ZzCrmC12345!", full_name: "ZZ CRM C", roles: ["crm"], active: true } });
ok("manager creates a crm salesperson", mgrMakesCrm.status === 200, "status=" + mgrMakesCrm.status);
const crmC = mgrMakesCrm.json;
const mgrMakesAdmin = await api("/api/collections/users/records", { method: "POST", token: mgrTok, body: { username: "zzevil", password: "ZzEvil12345!", passwordConfirm: "ZzEvil12345!", full_name: "ZZ Evil", roles: ["admin"], active: true } });
ok("manager CANNOT create an admin", mgrMakesAdmin.status === 400 || mgrMakesAdmin.status === 403, "status=" + mgrMakesAdmin.status);
const mgrMakesDesigner = await api("/api/collections/users/records", { method: "POST", token: mgrTok, body: { username: "zzds2", password: "ZzDs212345!", passwordConfirm: "ZzDs212345!", full_name: "ZZ D2", roles: ["designer"], active: true } });
ok("manager CANNOT create internal staff", mgrMakesDesigner.status === 400 || mgrMakesDesigner.status === 403, "status=" + mgrMakesDesigner.status);

// ---- 2. manager cannot escalate a crm user to admin ------------------------
const escalate = await api("/api/collections/users/records/" + crmA.id, { method: "PATCH", token: mgrTok, body: { roles: ["crm", "admin"] } });
ok("manager CANNOT escalate a crm user's roles", escalate.status === 400 || escalate.status === 403 || escalate.status === 404, "status=" + escalate.status);
// prove the escalation truly didn't take effect
const crmAfter = (await api("/api/collections/users/records/" + crmA.id, { token: su })).json;
ok("crm user's roles unchanged after escalation attempt", JSON.stringify(crmAfter.roles) === '["crm"]', JSON.stringify(crmAfter.roles));
const editProfile = await api("/api/collections/users/records/" + crmA.id, { method: "PATCH", token: mgrTok, body: { position: "Field Sales" } });
ok("manager CAN edit a crm user's profile", editProfile.status === 200, "status=" + editProfile.status);
const editDesigner = await api("/api/collections/users/records/" + designer.id, { method: "PATCH", token: mgrTok, body: { position: "hax" } });
ok("manager CANNOT edit internal staff", editDesigner.status === 403 || editDesigner.status === 404, "status=" + editDesigner.status);

// ---- 3. crm user is walled off from the staff directory & internals --------
const crmSeesUsers = await api("/api/collections/users/records", { token: crmATok });
ok("crm user sees only themselves in users", crmSeesUsers.json?.totalItems === 1 && crmSeesUsers.json.items[0].id === crmA.id, "sees " + crmSeesUsers.json?.totalItems);
for (const col of ["clients", "content_items", "projects", "post_types", "time_off"]) {
  const r = await api(`/api/collections/${col}/records`, { token: crmATok });
  ok(`crm user sees no ${col}`, r.json?.totalItems === 0, "sees " + r.json?.totalItems);
}

// ---- 4. leads: crm creates self-owned; sees only own; not others' ----------
const crmALead = await api("/api/collections/leads/records", { method: "POST", token: crmATok, body: { name: "ZZ Lead A1", owner: crmA.id, contact: "+919000000001", interest: ["social_media", "wubble"], stage: "new", follow_up_date: `${todayIST} 00:00:00.000Z` } });
ok("crm user creates a self-owned lead", crmALead.status === 200, "status=" + crmALead.status);
const crmForgeLead = await api("/api/collections/leads/records", { method: "POST", token: crmATok, body: { name: "ZZ Forge", owner: crmB.id, stage: "new" } });
ok("crm user CANNOT create a lead owned by someone else", crmForgeLead.status === 400 || crmForgeLead.status === 403, "status=" + crmForgeLead.status);
// admin creates a lead owned by crmB
const crmBLead = (await api("/api/collections/leads/records", { method: "POST", token: su, body: { name: "ZZ Lead B1", owner: crmB.id, stage: "contacted" } })).json;
const aSees = await api("/api/collections/leads/records", { token: crmATok });
ok("crm A sees only their own lead", aSees.json?.totalItems === 1 && aSees.json.items[0].name === "ZZ Lead A1", "sees " + aSees.json?.totalItems);
const aReadsB = await api("/api/collections/leads/records/" + crmBLead.id, { token: crmATok });
ok("crm A cannot read crm B's lead", aReadsB.status === 403 || aReadsB.status === 404, "status=" + aReadsB.status);

// ---- 5. admin & manager see all leads; manager can't be blocked ------------
const mgrSees = await api("/api/collections/leads/records", { token: mgrTok });
ok("manager sees all leads", mgrSees.json?.totalItems >= 2, "sees " + mgrSees.json?.totalItems);
const crmDeletes = await api("/api/collections/leads/records/" + crmALead.json.id, { method: "DELETE", token: crmATok });
ok("crm user cannot delete leads", crmDeletes.status === 403 || crmDeletes.status === 404, "status=" + crmDeletes.status);

// ---- 6. designer (internal) still sees the staff directory (no regression) --
const desSeesUsers = await api("/api/collections/users/records", { token: desTok });
ok("internal user still lists all staff", desSeesUsers.json?.totalItems >= 5, "sees " + desSeesUsers.json?.totalItems);
const desSeesLeads = await api("/api/collections/leads/records", { token: desTok });
ok("internal non-manager sees no leads", desSeesLeads.json?.totalItems === 0 || desSeesLeads.status === 200 && desSeesLeads.json.totalItems === 0, "sees " + desSeesLeads.json?.totalItems);

// ---- 7. follow-up reminder cron delivers to owner --------------------------
const before = (await api(`/api/collections/notifications/records?filter=${encodeURIComponent(`user="${crmA.id}"`)}`, { token: su })).json.totalItems;
const run = (await api("/api/orbit/jobs/lead-followups", { method: "POST", token: su })).json;
const after = (await api(`/api/collections/notifications/records?filter=${encodeURIComponent(`user="${crmA.id}"`)}`, { token: su })).json;
ok("lead follow-up job notifies the owner", after.totalItems === before + 1 && after.items[0].message.includes("ZZ Lead A1"), (after.items[0]?.message ?? "none") + " | run=" + JSON.stringify(run));

// ---- cleanup ---------------------------------------------------------------
for (const id of [crmALead.json.id, crmBLead.id]) await api("/api/collections/leads/records/" + id, { method: "DELETE", token: su });
for (const u of [admin, manager, designer, crmA, crmB, crmC]) if (u?.id) await api("/api/collections/users/records/" + u.id, { method: "DELETE", token: su });
const leftover = (await api(`/api/collections/leads/records?filter=${encodeURIComponent('name~"ZZ"')}`, { token: su })).json;
ok("cleanup complete", leftover.totalItems === 0, "leftover " + leftover.totalItems);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
