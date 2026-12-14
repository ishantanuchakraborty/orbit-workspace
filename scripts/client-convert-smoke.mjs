// Converting a project-only client into a retainer must leave it able to
// generate cycles. It didn't: the client kept cycle_type "project_based",
// which has no cycle window, so the Generate cycle button did nothing.
// Self-cleaning.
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

for (const [col, filter] of [["clients", 'brand_name ~ "ZZC "'], ["users", 'username ~ "zzc"']]) {
  const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: su });
  for (const r of json?.items ?? []) await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: su });
}

const admin = (await api("/api/collections/users/records", {
  method: "POST", token: su,
  body: { username: "zzcadmin", password: "ZzC12345678!", passwordConfirm: "ZzC12345678!", full_name: "ZZC Admin", roles: ["admin"], active: true },
})).json;
const tok = (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: "zzcadmin", password: "ZzC12345678!" } })).json.token;
const pt = (await api("/api/collections/post_types/records?perPage=2", { token: su })).json.items;

// ---- 1. born as project-only work ------------------------------------------
const client = (await api("/api/collections/clients/records", {
  method: "POST", token: tok,
  body: {
    brand_name: "ZZC In House", engagement_type: "project", cycle_type: "project_based",
    status: "active", account_owner: admin.id, assigned_team: [admin.id],
  },
})).json;
ok("a project-only client is created", !!client.id, JSON.stringify(client).slice(0, 80));
ok("it's stored as project_based", client.cycle_type === "project_based", client.cycle_type);

// ---- 2. now we want to run social for them too ------------------------------
// This is what the edit modal sends. It used to pass the untouched
// "project_based" straight back through, because the dropdown showed
// "Calendar month" while the state still held project_based.
const converted = (await api("/api/collections/clients/records/" + client.id, {
  method: "PATCH", token: tok,
  body: { engagement_type: "both", cycle_type: "calendar_monthly" },
})).json;
ok("converting to Retainer + Project sets a real cycle type",
  converted.cycle_type === "calendar_monthly", converted.cycle_type);
ok("a retainer client never keeps project_based", converted.cycle_type !== "project_based");

// deliverables, as the modal writes them
for (const [i, t] of pt.entries()) {
  await api("/api/collections/client_deliverables/records", {
    method: "POST", token: tok, body: { client: client.id, post_type: t.id, quantity: i === 0 ? 10 : 2 },
  });
}
const dels = (await api(`/api/collections/client_deliverables/records?filter=${encodeURIComponent(`client="${client.id}"`)}`, { token: tok })).json;
ok("deliverables are set", dels.totalItems === 2, String(dels.totalItems));

// ---- 3. a cycle can now be generated ---------------------------------------
const cycle = (await api("/api/collections/cycles/records", {
  method: "POST", token: tok,
  body: {
    client: client.id, start_date: "2026-08-01 00:00:00Z", end_date: "2026-08-31 00:00:00Z",
    label: "August 2026", status: "active", quota_total: 12,
  },
})).json;
ok("a cycle generates for the converted client", !!cycle.id, JSON.stringify(cycle).slice(0, 70));

// ---- 4. and project work still lives alongside it ---------------------------
const project = (await api("/api/collections/projects/records", {
  method: "POST", token: tok,
  body: { client: client.id, name: "ZZC Website", status: "active" },
})).json;
ok("project work still works on the same client", !!project.id);

const fresh = (await api("/api/collections/clients/records/" + client.id, { token: tok })).json;
ok("the client is Retainer + Project with a real cycle type",
  fresh.engagement_type === "both" && fresh.cycle_type === "calendar_monthly",
  `${fresh.engagement_type} / ${fresh.cycle_type}`);

// ---- cleanup ----------------------------------------------------------------
await api("/api/collections/clients/records/" + client.id, { method: "DELETE", token: su });
await api("/api/collections/users/records/" + admin.id, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
