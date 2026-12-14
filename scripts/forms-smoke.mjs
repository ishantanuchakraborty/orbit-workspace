// Forms smoke test: public fill of published forms, honeypot, per-form lead
// creation, admin/manager notifications, and access walls. Self-cleaning.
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

// actors: a manager + a crm salesperson
const mkUser = (b) => api("/api/collections/users/records", { method: "POST", token: su, body: b });
const mgr = (await mkUser({ username: "zzfmgr", password: "ZzFmgr12345!", passwordConfirm: "ZzFmgr12345!", full_name: "ZZ FormMgr", roles: ["manager"], active: true })).json;
const crm = (await mkUser({ username: "zzfcrm", password: "ZzFcrm12345!", passwordConfirm: "ZzFcrm12345!", full_name: "ZZ FormCrm", roles: ["crm"], active: true })).json;
const mgrTok = (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: "zzfmgr", password: "ZzFmgr12345!" } })).json.token;
const crmTok = (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: "zzfcrm", password: "ZzFcrm12345!" } })).json.token;

// ---- 1. manager builds a published sales form -------------------------------
const salesForm = await api("/api/collections/forms/records", { method: "POST", token: mgrTok, body: {
  title: "ZZ Website enquiry", description: "Tell us what you need",
  published: true, destination: "crm",
  fields: [
    { id: "q1", label: "What service do you need?", type: "dropdown", required: true, options: ["Social Media", "Website", "Wubble"] },
    { id: "q2", label: "Tell us more", type: "paragraph", required: false },
  ],
}});
ok("manager creates a published sales form", salesForm.status === 200, "status=" + salesForm.status);
const formId = salesForm.json.id;

const queryForm = (await api("/api/collections/forms/records", { method: "POST", token: mgrTok, body: {
  title: "ZZ Support query", published: true, destination: "none", fields: [],
}})).json;
const draftForm = (await api("/api/collections/forms/records", { method: "POST", token: mgrTok, body: {
  title: "ZZ Draft form", published: false, destination: "crm", fields: [],
}})).json;

// ---- 2. public access: view published, no listing, no drafts ----------------
const pubView = await api(`/api/collections/forms/records/${formId}`);
ok("public can view a published form (no auth)", pubView.status === 200 && pubView.json.title === "ZZ Website enquiry", "status=" + pubView.status);
const pubList = await api("/api/collections/forms/records");
ok("public CANNOT list forms", pubList.status === 400 || pubList.status === 403 || pubList.json?.totalItems === 0, "status=" + pubList.status);
const pubDraft = await api(`/api/collections/forms/records/${draftForm.id}`);
ok("public CANNOT view an unpublished form", pubDraft.status === 403 || pubDraft.status === 404, "status=" + pubDraft.status);

// ---- 3. public submission → lead + notifications ----------------------------
const before = (await api(`/api/collections/notifications/records?filter=${encodeURIComponent(`user="${mgr.id}"`)}`, { token: su })).json.totalItems;
const sub = await api("/api/collections/form_submissions/records", { method: "POST", body: {
  form: formId, name: "ZZ Green Cafe", contact: "+919812340000",
  answers: [{ label: "What service do you need?", value: "Wubble" }, { label: "Tell us more", value: "Need a menu bot" }],
  website: "",
}});
ok("public submits without auth", sub.status === 200, "status=" + sub.status);
await new Promise((r) => setTimeout(r, 800));
const leadList = (await api(`/api/collections/leads/records?filter=${encodeURIComponent(`source_form="${formId}"`)}`, { token: su })).json;
ok("submission created a form-sourced lead", leadList.totalItems === 1 && leadList.items[0].name === "ZZ Green Cafe" && !leadList.items[0].owner, JSON.stringify({ n: leadList.totalItems, owner: leadList.items[0]?.owner ?? "unassigned" }));
ok("lead notes carry the answers", (leadList.items[0]?.notes ?? "").includes("Wubble") && leadList.items[0].notes.includes("menu bot"));
const subAfter = (await api(`/api/collections/form_submissions/records/${sub.json.id}`, { token: su })).json;
ok("submission linked to the lead", subAfter.lead === leadList.items[0].id);
const notifs = (await api(`/api/collections/notifications/records?filter=${encodeURIComponent(`user="${mgr.id}"`)}&sort=-created`, { token: su })).json;
ok("manager notified of the submission", notifs.totalItems === before + 1 && notifs.items[0].message.includes("ZZ Website enquiry"), notifs.items[0]?.message ?? "none");

// ---- 4. honeypot + unpublished walls ----------------------------------------
const bot = await api("/api/collections/form_submissions/records", { method: "POST", body: {
  form: formId, name: "Bot", contact: "spam@spam.com", website: "http://spam.example",
}});
ok("honeypot submission rejected", bot.status === 400, "status=" + bot.status);
const draftSub = await api("/api/collections/form_submissions/records", { method: "POST", body: {
  form: draftForm.id, name: "Sneaky", contact: "x@y.z", website: "",
}});
ok("cannot submit to an unpublished form", draftSub.status === 400, "status=" + draftSub.status);

// ---- 5. query form makes NO lead --------------------------------------------
const qSub = await api("/api/collections/form_submissions/records", { method: "POST", body: {
  form: queryForm.id, name: "ZZ Curious", contact: "hi@x.y", website: "",
}});
await new Promise((r) => setTimeout(r, 600));
const qLeads = (await api(`/api/collections/leads/records?filter=${encodeURIComponent(`source_form="${queryForm.id}"`)}`, { token: su })).json;
ok("query form (toggle off) creates no lead", qLeads.totalItems === 0, "leads=" + qLeads.totalItems);

// ---- 5b. manual convert-to-lead ---------------------------------------------
const crmConvert = await api(`/api/orbit/forms/convert/${qSub.json.id}`, { method: "POST", token: crmTok });
ok("crm user CANNOT convert a submission", crmConvert.status === 403, "status=" + crmConvert.status);
const mgrConvert = await api(`/api/orbit/forms/convert/${qSub.json.id}`, { method: "POST", token: mgrTok });
ok("manager converts a submission to a lead", mgrConvert.status === 200 && !!mgrConvert.json.lead, "status=" + mgrConvert.status);
const qLeads2 = (await api(`/api/collections/leads/records?filter=${encodeURIComponent(`source_form="${queryForm.id}"`)}`, { token: su })).json;
ok("converted submission now has a form-sourced lead", qLeads2.totalItems === 1 && qLeads2.items[0].name === "ZZ Curious" && !qLeads2.items[0].owner, "n=" + qLeads2.totalItems);
const reConvert = await api(`/api/orbit/forms/convert/${qSub.json.id}`, { method: "POST", token: mgrTok });
ok("re-converting is idempotent (no duplicate lead)", reConvert.json.lead === qLeads2.items[0].id, JSON.stringify(reConvert.json));

// ---- 5c. ACS destination → acs-category lead --------------------------------
const acsForm = (await api("/api/collections/forms/records", { method: "POST", token: mgrTok, body: {
  title: "ZZ ACS signup", published: true, destination: "acs", fields: [],
}})).json;
await api("/api/collections/form_submissions/records", { method: "POST", body: {
  form: acsForm.id, name: "ZZ ACS Buyer", contact: "acs@x.y", website: "",
}});
await new Promise((r) => setTimeout(r, 600));
const acsLeads = (await api(`/api/collections/leads/records?filter=${encodeURIComponent(`source_form="${acsForm.id}"`)}`, { token: su })).json;
ok("ACS form creates an acs-category lead", acsLeads.totalItems === 1 && acsLeads.items[0].category === "acs", "cat=" + acsLeads.items[0]?.category);

// ---- 6. walls: crm user & manager assignment --------------------------------
const crmForms = await api("/api/collections/forms/records", { token: crmTok });
ok("crm user cannot list forms", crmForms.status !== 200 || crmForms.json.totalItems === 0, "status=" + crmForms.status);
const crmSubs = await api("/api/collections/form_submissions/records", { token: crmTok });
ok("crm user cannot list submissions", crmSubs.status !== 200 || crmSubs.json.totalItems === 0, "status=" + crmSubs.status);
// manager assigns the form lead to the salesperson → it appears in their list
await api(`/api/collections/leads/records/${leadList.items[0].id}`, { method: "PATCH", token: mgrTok, body: { owner: crm.id } });
const crmLeads = (await api("/api/collections/leads/records", { token: crmTok })).json;
ok("assigned form lead appears for the salesperson", crmLeads.totalItems === 1 && crmLeads.items[0].name === "ZZ Green Cafe", "sees " + crmLeads.totalItems);

// ---- cleanup -----------------------------------------------------------------
for (const f of [formId, queryForm.id, draftForm.id, acsForm.id]) await api(`/api/collections/forms/records/${f}`, { method: "DELETE", token: su }); // cascades submissions
// source_form doesn't cascade, so sweep every ZZ lead (manual + converted)
const zzLeads = (await api(`/api/collections/leads/records?perPage=100&filter=${encodeURIComponent('name~"ZZ"')}`, { token: su })).json;
for (const l of zzLeads.items) await api(`/api/collections/leads/records/${l.id}`, { method: "DELETE", token: su });
for (const u of [mgr, crm]) await api(`/api/collections/users/records/${u.id}`, { method: "DELETE", token: su });
const leftF = (await api(`/api/collections/forms/records?filter=${encodeURIComponent('title~"ZZ"')}`, { token: su })).json;
const leftL = (await api(`/api/collections/leads/records?filter=${encodeURIComponent('name~"ZZ"')}`, { token: su })).json;
ok("cleanup complete", leftF.totalItems === 0 && leftL.totalItems === 0, `forms ${leftF.totalItems}, leads ${leftL.totalItems}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
