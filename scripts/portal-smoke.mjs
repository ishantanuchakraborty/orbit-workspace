// Client portal: the payload is correct, and — the part that matters — a token
// can only ever reach its own client's data. Self-cleaning.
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

async function sweep() {
  for (const [col, filter] of [
    ["clients", 'brand_name ~ "ZZP "'],
    ["users", 'username ~ "zzp"'],
  ]) {
    const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: su });
    for (const r of json?.items ?? []) await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: su });
  }
}
await sweep();

const mkUser = async (username, roles) => {
  const res = await api("/api/collections/users/records", {
    method: "POST", token: su,
    body: { username, password: "ZzPortal12345!", passwordConfirm: "ZzPortal12345!", full_name: "ZZP " + username, roles, active: true },
  });
  if (!res.json?.id) throw new Error(`could not create ${username}`);
  return res.json;
};
const login = async (u) =>
  (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: u, password: "ZzPortal12345!" } })).json.token;

const admin = await mkUser("zzpadmin", ["admin"]);
const designer = await mkUser("zzpdesigner", ["designer"]);
const aTok = await login("zzpadmin");
const dTok = await login("zzpdesigner");

const pt = (await api("/api/collections/post_types/records?perPage=1", { token: su })).json.items[0];

// two clients, so we can prove one token can't see the other
const mkClient = async (name) =>
  (await api("/api/collections/clients/records", {
    method: "POST", token: su,
    body: { brand_name: name, engagement_type: "retainer", cycle_type: "calendar_monthly", status: "active", account_owner: admin.id, assigned_team: [admin.id] },
  })).json;
const alpha = await mkClient("ZZP Alpha");
const beta = await mkClient("ZZP Beta");

const mkCycle = async (client, label) =>
  (await api("/api/collections/cycles/records", {
    method: "POST", token: su,
    body: { client: client.id, start_date: "2026-08-01 00:00:00Z", end_date: "2026-08-31 00:00:00Z", label, status: "active", quota_total: 3 },
  })).json;
const alphaCycle = await mkCycle(alpha, "August 2026");
const betaCycle = await mkCycle(beta, "August 2026");

const mkItem = async (client, cycle, stage, extra = {}) =>
  (await api("/api/collections/content_items/records", {
    method: "POST", token: su,
    body: { client: client.id, cycle: cycle.id, post_type: pt.id, stage, publish_date: "2026-08-10 00:00:00Z", ...extra },
  })).json;

await mkItem(alpha, alphaCycle, "published", { heading: "Alpha live post", caption: "Alpha published caption", platform: ["instagram"] });
await mkItem(alpha, alphaCycle, "design", { post_concept: "Alpha work in progress", caption: "DRAFT caption not for the client", remarks: "internal remark" });
await mkItem(alpha, alphaCycle, "scheduled", { heading: "Alpha scheduled", caption: "Alpha scheduled caption" });
await mkItem(beta, betaCycle, "published", { heading: "BETA SECRET POST" });

// project work runs alongside the retainer — a shoot, a banner set, a website
const mkProject = async (client, name, status) =>
  (await api("/api/collections/projects/records", {
    method: "POST", token: su,
    body: { client: client.id, name, status, target_end_date: "2026-09-15 00:00:00Z" },
  })).json;
const mkTask = async (project, title, status, extra = {}) =>
  (await api("/api/collections/project_tasks/records", {
    method: "POST", token: su,
    body: { project: project.id, title, status, due_date: "2026-08-20 00:00:00Z", ...extra },
  })).json;

const alphaProject = await mkProject(alpha, "Alpha product shoot", "active");
await mkTask(alphaProject, "Book the studio", "done", { milestone: "Pre-production" });
await mkTask(alphaProject, "Shoot day", "in_progress");
await mkTask(alphaProject, "Edit and deliver", "todo");
await mkTask(alphaProject, "Colour grade", "review", { description: "<p>internal grading notes</p>" });

// work we haven't sold yet — must not reach the client
const alphaDraft = await mkProject(alpha, "UNSOLD pitch idea", "planning");
await mkTask(alphaDraft, "UNSOLD draft task", "todo");

const betaProject = await mkProject(beta, "BETA SECRET PROJECT", "active");
await mkTask(betaProject, "BETA SECRET TASK", "todo");

// ---- 1. minting ------------------------------------------------------------
const denied = await api(`/api/orbit/portal/manage/${alpha.id}`, { method: "POST", token: dTok, body: { action: "enable" } });
ok("a designer can't mint a portal link", denied.status === 403, "got " + denied.status);

const made = await api(`/api/orbit/portal/manage/${alpha.id}`, { method: "POST", token: aTok, body: { action: "enable" } });
ok("an admin mints a link", made.status === 200 && !!made.json?.token, JSON.stringify(made.json).slice(0, 70));
const alphaToken = made.json.token;
ok("the token is long enough to be unguessable", (alphaToken ?? "").length === 32, String(alphaToken?.length));

const again = await api(`/api/orbit/portal/manage/${alpha.id}`, { method: "POST", token: aTok, body: { action: "enable" } });
ok("enabling twice keeps the same link", again.json?.token === alphaToken);

const betaMade = await api(`/api/orbit/portal/manage/${beta.id}`, { method: "POST", token: aTok, body: { action: "enable" } });
const betaToken = betaMade.json.token;
ok("each client gets a different token", betaToken !== alphaToken);

// ---- 2. the payload ---------------------------------------------------------
const view = await api(`/api/orbit/portal/${alphaToken}`);
ok("the portal opens with no login at all", view.status === 200, "got " + view.status);
ok("it names the right client", view.json?.client?.name === "ZZP Alpha", view.json?.client?.name);
ok("it reports the cycle", view.json?.period?.label === "August 2026", view.json?.period?.label);
ok("it counts planned and published", view.json?.summary?.planned === 3 && view.json?.summary?.published === 1,
  JSON.stringify(view.json?.summary));

const body = JSON.stringify(view.json);
ok("no other client's work leaks in", !body.includes("BETA SECRET POST"));
ok("internal remarks never appear", !body.includes("internal remark"));
ok("draft captions are withheld", !body.includes("DRAFT caption not for the client"));
ok("finalised captions are shown", body.includes("Alpha scheduled caption"));

const statuses = (view.json?.posts ?? []).map((p) => p.status).sort();
ok("internal stages are collapsed to client-facing ones",
  statuses.join(",") === "In progress,Published,Scheduled", statuses.join(","));
ok("the pipeline's own stage names never appear", !/copywriting|final_review|design\b/i.test(body));

// ---- 2b. project work shows alongside the content plan ---------------------
const proj = (view.json?.projects ?? [])[0];
ok("project work appears in the portal", (view.json?.projects ?? []).length === 1, JSON.stringify(view.json?.projects?.length));
ok("the project is named and its state translated", proj?.name === "Alpha product shoot" && proj?.status === "In progress",
  `${proj?.name} / ${proj?.status}`);
ok("its tasks come through", (proj?.tasks ?? []).length === 4, String(proj?.tasks?.length));
ok("progress counts the finished ones", proj?.done === 1 && proj?.total === 4, `${proj?.done}/${proj?.total}`);

const taskStates = (proj?.tasks ?? []).map((t) => t.status).sort().join(",");
ok("task states are client-facing, and 'review' reads as in progress",
  taskStates === "Done,In progress,In progress,Planned", taskStates);
ok("a milestone is carried through", (proj?.tasks ?? []).some((t) => t.milestone === "Pre-production"));
ok("task descriptions stay internal", !body.includes("internal grading notes"));
ok("no other client's project leaks in", !body.includes("BETA SECRET PROJECT") && !body.includes("BETA SECRET TASK"));
ok("work still in planning stays private", !body.includes("UNSOLD pitch idea") && !body.includes("UNSOLD draft task"));

// ---- 3. the walls -----------------------------------------------------------
ok("a made-up token is a 404", (await api("/api/orbit/portal/" + "x".repeat(32))).status === 404);
ok("a short token is a 404", (await api("/api/orbit/portal/abc")).status === 404);

const crossPeriod = await api(`/api/orbit/portal/${alphaToken}?period=${betaCycle.id}`);
ok("one client's token can't open another's period", crossPeriod.status === 404, "got " + crossPeriod.status);

const ownPeriod = await api(`/api/orbit/portal/${alphaToken}?period=${alphaCycle.id}`);
ok("it can open its own period explicitly", ownPeriod.status === 200);

const anonList = await api("/api/collections/client_portals/records");
ok("the portal table isn't publicly listable", (anonList.json?.items ?? []).length === 0, "status " + anonList.status);
const designerList = await api("/api/collections/client_portals/records", { token: dTok });
ok("a designer can't list portal tokens", (designerList.json?.items ?? []).length === 0);

const forged = await api("/api/collections/client_portals/records", {
  method: "POST", token: aTok, body: { client: alpha.id, token: "guessable", enabled: true },
});
ok("tokens can't be hand-picked", forged.status === 400 || forged.status === 403, "got " + forged.status);

// ---- 4. rotate + switch off -------------------------------------------------
const rotated = await api(`/api/orbit/portal/manage/${alpha.id}`, { method: "POST", token: aTok, body: { action: "rotate" } });
ok("rotating issues a new token", rotated.json?.token && rotated.json.token !== alphaToken);
ok("the old link stops working", (await api(`/api/orbit/portal/${alphaToken}`)).status === 404);
ok("the new link works", (await api(`/api/orbit/portal/${rotated.json.token}`)).status === 200);

await api(`/api/orbit/portal/manage/${alpha.id}`, { method: "POST", token: aTok, body: { action: "disable" } });
ok("switching off closes the door", (await api(`/api/orbit/portal/${rotated.json.token}`)).status === 404);

// ---- 5. the team can see engagement ----------------------------------------
const seen = (await api(`/api/collections/client_portals/records?filter=${encodeURIComponent(`client="${beta.id}"`)}`, { token: aTok })).json.items[0];
await api(`/api/orbit/portal/${betaToken}`);
await new Promise((r) => setTimeout(r, 300));
const after = (await api(`/api/collections/client_portals/records/${seen.id}`, { token: aTok })).json;
ok("opening the portal is recorded for the team", !!after?.last_viewed && after.view_count >= 1,
  `${after?.last_viewed} / ${after?.view_count}`);

// ---- cleanup ----------------------------------------------------------------
for (const c of [alpha, beta]) await api("/api/collections/clients/records/" + c.id, { method: "DELETE", token: su });
for (const u of [admin, designer]) await api("/api/collections/users/records/" + u.id, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
