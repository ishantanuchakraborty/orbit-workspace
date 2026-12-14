// Ad account sync: every account across every Business Manager, not just the
// handful a person holds directly. Runs against scripts/fake-meta.mjs.
//
//   node scripts/fake-meta.mjs
//   META_API_URL=http://127.0.0.1:8792/v21.0 META_ACCESS_TOKEN=test-meta-token ./pocketbase serve
//   node scripts/adaccounts-smoke.mjs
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

// clear anything a previous run left, so counts mean something
for (const r of (await api("/api/collections/ad_accounts/records?perPage=200", { token: su })).json.items ?? []) {
  await api("/api/collections/ad_accounts/records/" + r.id, { method: "DELETE", token: su });
}
for (const r of (await api(`/api/collections/users/records?filter=${encodeURIComponent('username ~ "zzad"')}`, { token: su })).json.items ?? []) {
  await api("/api/collections/users/records/" + r.id, { method: "DELETE", token: su });
}

const admin = (await api("/api/collections/users/records", {
  method: "POST", token: su,
  body: { username: "zzadadmin", password: "ZzAd12345678!", passwordConfirm: "ZzAd12345678!", full_name: "ZZ Ad Admin", roles: ["admin"], active: true },
})).json;
const designer = (await api("/api/collections/users/records", {
  method: "POST", token: su,
  body: { username: "zzaddesigner", password: "ZzAd12345678!", passwordConfirm: "ZzAd12345678!", full_name: "ZZ Ad Designer", roles: ["designer"], active: true },
})).json;
const aTok = (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: "zzadadmin", password: "ZzAd12345678!" } })).json.token;
const dTok = (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: "zzaddesigner", password: "ZzAd12345678!" } })).json.token;

// ---- 1. the sync ------------------------------------------------------------
const denied = await api("/api/orbit/ad-accounts/sync", { method: "POST", token: dTok });
ok("a designer can't trigger a sync", denied.status === 403, "got " + denied.status);

const run = await api("/api/orbit/ad-accounts/sync", { method: "POST", token: aTok });
ok("the sync runs", run.status === 200 && run.json?.ok === true, JSON.stringify(run.json));
ok("it walked both business managers", run.json?.businesses === 2, String(run.json?.businesses));

// direct: 1001 · owned: 1001,1002,2001 · client: 3001,3002,3003,3004,2001
// → seven distinct accounts. 1001 and 2001 each appear on two edges, so a
//   count of nine would mean the dedup is broken.
ok("every account across every portfolio is pulled in", run.json?.synced === 7, String(run.json?.synced));
ok("an account on two edges isn't stored twice", run.json?.created === 7, String(run.json?.created));

const rows = (await api("/api/collections/ad_accounts/records?perPage=200", { token: aTok })).json;
ok("seven rows stored", rows.totalItems === 7, String(rows.totalItems));
ok("only one row for the account that appeared twice",
  (rows.items ?? []).filter((r) => r.name === "Northwind Solar").length === 1);

const names = (rows.items ?? []).map((r) => r.name).sort();
ok("client-shared accounts are included, not just our own",
  names.includes("Northwind Solar") && names.includes("Dr Anita Rao") && names.includes("Rolling Ltd"),
  names.join(", "));

// ---- 2. the fields that matter ---------------------------------------------
const gbl = (rows.items ?? []).find((r) => r.name === "Northwind Solar");
ok("the portfolio it came from is recorded", !!gbl?.business_name, `${gbl?.business_name}`);
ok("money is stored in minor units as an integer", gbl?.amount_spent === 125000, String(gbl?.amount_spent));
ok("currency comes through", gbl?.currency === "INR", gbl?.currency);
ok("new accounts start untracked, for an admin to opt in", gbl?.is_tracked === false, String(gbl?.is_tracked));
ok("the sync time is stamped", !!gbl?.last_synced_at);

// ---- 3. a second run updates rather than duplicates -------------------------
await api("/api/collections/ad_accounts/records/" + gbl.id, { method: "PATCH", token: su, body: { is_tracked: true } });
const again = await api("/api/orbit/ad-accounts/sync", { method: "POST", token: aTok });
ok("a second sync creates nothing new", again.json?.created === 0, String(again.json?.created));
ok("still seven rows", (await api("/api/collections/ad_accounts/records?perPage=1", { token: aTok })).json.totalItems === 7);
const gblAfter = (await api("/api/collections/ad_accounts/records/" + gbl.id, { token: aTok })).json;
ok("an admin's opt-in survives a resync", gblAfter?.is_tracked === true, String(gblAfter?.is_tracked));

// ---- cleanup ----------------------------------------------------------------
for (const r of (await api("/api/collections/ad_accounts/records?perPage=200", { token: su })).json.items ?? []) {
  await api("/api/collections/ad_accounts/records/" + r.id, { method: "DELETE", token: su });
}
for (const u of [admin, designer]) await api("/api/collections/users/records/" + u.id, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
