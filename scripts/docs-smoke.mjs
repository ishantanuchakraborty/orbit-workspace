// Docs smoke test: the base-audience ladder (private → admin → managers → smm
// → internal), the two switches that stack on top of it (shared_with people,
// published link), edit/delete rights, and the no-enumeration guarantee on
// published docs. Self-cleaning.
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

// ---- actors: one of each role that the ladder distinguishes -----------------
const mkUser = (b) => api("/api/collections/users/records", { method: "POST", token: su, body: b });
const login = async (u, p) =>
  (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: u, password: p } })).json.token;

const cast = {
  admin:  { username: "zzdadmin", roles: ["admin"] },
  mgr:    { username: "zzdmgr",   roles: ["manager"] },
  smm:    { username: "zzdsmm",   roles: ["smm"] },
  design: { username: "zzddes",   roles: ["designer"] },
  crm:    { username: "zzdcrm",   roles: ["crm"] },
};
const users = {}, tok = {};
for (const [k, v] of Object.entries(cast)) {
  const pw = "ZzDocs12345!";
  users[k] = (await mkUser({ ...v, password: pw, passwordConfirm: pw, full_name: "ZZ " + k, active: true })).json;
  tok[k] = await login(v.username, pw);
}

const mkDoc = (token, body) => api("/api/collections/docs/records", { method: "POST", token, body });
const canView = async (token, id) => (await api("/api/collections/docs/records/" + id, { token })).status === 200;
const listIds = async (token) =>
  ((await api("/api/collections/docs/records?perPage=200", { token })).json.items ?? []).map((d) => d.id);

// ---- 1. create: owner must be yourself --------------------------------------
const spoof = await mkDoc(tok.smm, { title: "ZZ spoof", owner: users.admin.id, visibility: "private", category: "sop" });
ok("cannot create a doc owned by someone else", spoof.status === 400, "got " + spoof.status);

const externalCreate = await mkDoc(tok.crm, { title: "ZZ crm doc", owner: users.crm.id, visibility: "private", category: "sop" });
ok("external crm user cannot create docs", externalCreate.status === 400, "got " + externalCreate.status);

// ---- 2. the base-audience ladder -------------------------------------------
// every doc is authored by the manager so "owner" never confuses the result
const doc = {};
for (const v of ["private", "admin", "managers", "smm", "internal"]) {
  const r = await mkDoc(tok.mgr, {
    title: "ZZ " + v, content: "<p>body</p>", category: "sop", owner: users.mgr.id, visibility: v,
  });
  ok("manager creates a " + v + " doc", r.status === 200, "got " + r.status);
  doc[v] = r.json.id;
}

const expect = {
  //          admin  smm    design crm
  private:  [true,  false, false, false],
  admin:    [true,  false, false, false],
  managers: [true,  false, false, false],
  smm:      [true,  true,  false, false],
  internal: [true,  true,  true,  false],
};
for (const [v, [a, s, d, c]] of Object.entries(expect)) {
  ok(`${v}: admin ${a ? "sees" : "blocked"}`,  (await canView(tok.admin, doc[v])) === a);
  ok(`${v}: smm ${s ? "sees" : "blocked"}`,    (await canView(tok.smm, doc[v])) === s);
  ok(`${v}: designer ${d ? "sees" : "blocked"}`, (await canView(tok.design, doc[v])) === d);
  ok(`${v}: crm ${c ? "sees" : "blocked"}`,    (await canView(tok.crm, doc[v])) === c);
}

// ---- 3. the two switches stack on top of any base audience -----------------
// the case that broke the old single-select model: private + named people +
// a public link, all on the same doc
doc.both = (await mkDoc(tok.mgr, {
  title: "ZZ both", content: "<p>body</p>", category: "sop", owner: users.mgr.id,
  visibility: "private", shared_with: [users.design.id], published: true,
})).json.id;
ok("private + shared + published: named person sees it", await canView(tok.design, doc.both));
ok("private + shared + published: anonymous sees it", await canView(undefined, doc.both));
ok("private + shared + published: an internal non-sharee still sees it (published)", await canView(tok.smm, doc.both));

// sharing without publishing stays tight
doc.sharedOnly = (await mkDoc(tok.mgr, {
  title: "ZZ shared only", content: "<p>body</p>", category: "sop", owner: users.mgr.id,
  visibility: "private", shared_with: [users.design.id],
})).json.id;
ok("shared-not-published: named person sees it", await canView(tok.design, doc.sharedOnly));
ok("shared-not-published: anonymous is blocked", !(await canView(undefined, doc.sharedOnly)));
ok("shared-not-published: an unnamed smm is blocked", !(await canView(tok.smm, doc.sharedOnly)));

// publishing without sharing doesn't leak the base audience to logged-in staff
doc.publishedOnly = (await mkDoc(tok.mgr, {
  title: "ZZ published only", content: "<p>body</p>", category: "sop", owner: users.mgr.id,
  visibility: "admin", published: true,
})).json.id;
ok("published: anonymous sees it", await canView(undefined, doc.publishedOnly));
ok("published: external crm user sees it too", await canView(tok.crm, doc.publishedOnly));

// an external CRM salesperson named explicitly still gets in
doc.crmShared = (await mkDoc(tok.mgr, {
  title: "ZZ crm shared", content: "<p>body</p>", category: "sop", owner: users.mgr.id,
  visibility: "private", shared_with: [users.crm.id],
})).json.id;
ok("an explicitly named external user gets access", await canView(tok.crm, doc.crmShared));
ok("…but other externals don't", !(await canView(tok.design, doc.crmShared)));

// ---- 4. anonymous ----------------------------------------------------------
ok("anonymous cannot read an internal doc", !(await canView(undefined, doc.internal)));
const anonList = await api("/api/collections/docs/records");
ok("anonymous cannot enumerate docs", (anonList.json.items ?? []).length === 0, "status " + anonList.status);

// ---- 5. list is scoped the same way as view --------------------------------
const smmList = await listIds(tok.smm);
ok("smm list includes the smm doc", smmList.includes(doc.smm));
ok("smm list excludes the managers doc", !smmList.includes(doc.managers));
const crmList = await listIds(tok.crm);
ok("external crm user lists no internal docs", !crmList.includes(doc.internal));
ok("external crm user lists only what's explicitly theirs", crmList.every((x) => x === doc.crmShared || x === doc.publishedOnly));

// ---- 6. edit / delete rights ------------------------------------------------
const designerEdit = await api("/api/collections/docs/records/" + doc.internal, {
  method: "PATCH", token: tok.design, body: { title: "ZZ hijacked" },
});
ok("a reader cannot edit someone else's doc", designerEdit.status === 404 || designerEdit.status === 403, "got " + designerEdit.status);

const adminEdit = await api("/api/collections/docs/records/" + doc.internal, {
  method: "PATCH", token: tok.admin, body: { summary: "reviewed" },
});
ok("admin can edit any visible doc", adminEdit.status === 200, "got " + adminEdit.status);

const ownDoc = (await mkDoc(tok.design, { title: "ZZ designer note", owner: users.design.id, visibility: "private", category: "other" })).json;
const ownEdit = await api("/api/collections/docs/records/" + ownDoc.id, { method: "PATCH", token: tok.design, body: { title: "ZZ mine" } });
ok("author can edit their own doc", ownEdit.status === 200, "got " + ownEdit.status);

const mgrDelete = await api("/api/collections/docs/records/" + doc.internal, { method: "DELETE", token: tok.mgr });
ok("author can delete their own doc", mgrDelete.status === 204, "got " + mgrDelete.status);
delete doc.internal;

const smmDelete = await api("/api/collections/docs/records/" + ownDoc.id, { method: "DELETE", token: tok.smm });
ok("a non-owner non-admin cannot delete", smmDelete.status === 404 || smmDelete.status === 403, "got " + smmDelete.status);

// ---- cleanup ----------------------------------------------------------------
for (const id of [...Object.values(doc), ownDoc.id])
  await api("/api/collections/docs/records/" + id, { method: "DELETE", token: su });
for (const u of Object.values(users))
  await api("/api/collections/users/records/" + u.id, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
