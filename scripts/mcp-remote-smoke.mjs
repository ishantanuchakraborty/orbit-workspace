// Drives the remote MCP server over HTTP the way a hosted assistant does, and
// leans hard on the part that matters: one connection token can only ever reach
// its own user's data. Self-cleaning.
//
//   ./pocketbase serve
//   node scripts/mcp-remote-smoke.mjs
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const BASE = "http://127.0.0.1:8090";
const PORT = 8793;
const MCP = `http://127.0.0.1:${PORT}/mcp`;
const here = dirname(fileURLToPath(import.meta.url));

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

/* ---------------------------------------------------------------- fixtures */

for (const [col, filter] of [
  ["docs", 'title ~ "ZZR "'],
  ["clients", 'brand_name ~ "ZZR "'],
  ["users", 'username ~ "zzr"'],
]) {
  const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: su });
  for (const r of json?.items ?? []) await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: su });
}

const PW = "ZzRemote12345!";
const mkUser = async (username, full_name, roles) => {
  const res = await api("/api/collections/users/records", {
    method: "POST", token: su,
    body: { username, password: PW, passwordConfirm: PW, full_name, roles, active: true },
  });
  if (!res.json?.id) throw new Error(`fixture ${username}: ${JSON.stringify(res.json)}`);
  return res.json;
};

// two designers on different clients — the isolation this whole test is about
const alice = await mkUser("zzralice", "ZZR Alice", ["designer"]);
const bob = await mkUser("zzrbob", "ZZR Bob", ["designer"]);
const boss = await mkUser("zzrboss", "ZZR Boss", ["admin"]);

const pt = (await api("/api/collections/post_types/records?perPage=1", { token: su })).json.items[0];

const mkClient = async (name, owner) => {
  const res = await api("/api/collections/clients/records", {
    method: "POST", token: su,
    body: { brand_name: name, engagement_type: "retainer", cycle_type: "calendar_monthly", status: "active", account_owner: owner.id, assigned_team: [owner.id] },
  });
  if (!res.json?.assigned_team?.length) throw new Error(`fixture ${name} lost its team`);
  return res.json;
};
const alphaClient = await mkClient("ZZR Alpha Co", alice);
const bravoClient = await mkClient("ZZR Bravo Co", bob);

const mkPost = async (client, assignee, concept) =>
  (await api("/api/collections/content_items/records", {
    method: "POST", token: su,
    body: { client: client.id, post_type: pt.id, stage: "copywriting", assignee: assignee.id, post_concept: concept, publish_date: "2026-09-10 00:00:00Z" },
  })).json;

const alphaPost = await mkPost(alphaClient, alice, "ZZR Alpha concept");
const bravoPost = await mkPost(bravoClient, bob, "ZZR BRAVO SECRET");

/* ------------------------------------------------------------------ tokens */

const login = async (u) =>
  (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: u, password: PW } })).json.token;

const aliceTok = await login("zzralice");
const bobTok = await login("zzrbob");
const bossTok = await login("zzrboss");

const mint = (userToken, body) => api("/api/orbit/mcp/tokens", { method: "POST", token: userToken, body });

const aliceMint = await mint(aliceTok, { name: "Alice's ChatGPT" });
ok("a user mints their own connection token", aliceMint.status === 200 && aliceMint.json?.token?.startsWith("orb_"),
  JSON.stringify(aliceMint.json).slice(0, 90));
const ALICE_KEY = aliceMint.json.token;

const bobMint = await mint(bobTok, { name: "Bob's ChatGPT" });
const BOB_KEY = bobMint.json.token;

const roMint = await mint(bossTok, { name: "Reporting only", read_only: true });
const RO_KEY = roMint.json.token;

const bossMint = await mint(bossTok, { name: "Boss's ChatGPT" });
const BOSS_KEY = bossMint.json.token;

ok("the token is long enough to be unguessable", ALICE_KEY.length >= 40, String(ALICE_KEY.length));
ok("each token is different", ALICE_KEY !== BOB_KEY);

const stored = (await api(`/api/collections/mcp_tokens/records?perPage=50`, { token: su })).json;
ok("only the hash is stored, never the token",
  stored.items.every((t) => t.token_hash && !JSON.stringify(t).includes(ALICE_KEY)),
  `${stored.totalItems} rows`);

const sneaky = await mint(aliceTok, { name: "escalation", user: boss.id });
ok("a non-admin can't mint a token for someone else",
  sneaky.json?.user === "ZZR Alice", `minted for ${sneaky.json?.user}`);

const aliceSees = (await api("/api/collections/mcp_tokens/records", { token: aliceTok })).json;
ok("you only see your own connections", (aliceSees.items ?? []).every((t) => t.user === alice.id),
  `${aliceSees.totalItems} visible`);

/* ------------------------------------------------------- the remote server */

const server = spawn(process.execPath, [join(here, "..", "mcp", "remote.mjs")], {
  env: {
    ...process.env,
    ORBIT_URL: BASE,
    ORBIT_SUPERUSER: "smoke@test.local",
    ORBIT_SUPERUSER_PASSWORD: "Smoke12345!",
    PORT: String(PORT),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let up;
const listening = new Promise((r) => (up = r));
server.stderr.on("data", (d) => { if (String(d).includes("listening")) up(); });

await Promise.race([listening, new Promise((_, rej) => setTimeout(() => rej(new Error("server never started")), 10000))]);

let nextId = 1;
async function rpc(key, method, params) {
  const res = await fetch(MCP, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  let body = null;
  try { body = await res.json(); } catch {}
  return { status: res.status, body };
}

const init = (key) =>
  rpc(key, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });

const callTool = async (key, name, args = {}) => {
  await init(key);
  const res = await rpc(key, "tools/call", { name, arguments: args });
  const raw = res.body?.result?.content?.[0]?.text ?? "";
  let parsed = raw;
  try { parsed = JSON.parse(raw); } catch {}
  return { status: res.status, isError: res.body?.result?.isError === true, data: parsed, raw };
};

try {
  const health = await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.json());
  ok("the service is up", health.ok === true);
  // the point of these two is telling a stale container from a fresh one
  ok("health says which build it is", health.tools >= 16 && !!health.started, `${health.tools} tools, started ${health.started}`);

  // ---- auth walls ----------------------------------------------------------
  const noAuth = await rpc(null, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  ok("no token is refused", noAuth.status === 401, "got " + noAuth.status);

  const badAuth = await rpc("orb_" + "z".repeat(40), "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  ok("an unknown token is refused", badAuth.status === 401, "got " + badAuth.status);

  const notAToken = await rpc("hunter2", "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  ok("a random string is refused", notAToken.status === 401, "got " + notAToken.status);

  // ---- it acts as the token's owner ---------------------------------------
  const whoAlice = await callTool(ALICE_KEY, "orbit_whoami");
  ok("the connection acts as its owner", whoAlice.data?.name === "ZZR Alice", JSON.stringify(whoAlice.data));

  const whoBob = await callTool(BOB_KEY, "orbit_whoami");
  ok("a different token is a different person", whoBob.data?.name === "ZZR Bob", JSON.stringify(whoBob.data));

  // ChatGPT's connector dialog has nowhere to put a header, so it carries the
  // token in the URL instead — that route has to work as well as the header one
  const viaQuery = await fetch(`${MCP}?token=${encodeURIComponent(ALICE_KEY)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 9001, method: "tools/call",
      params: { name: "orbit_whoami", arguments: {} },
    }),
  }).then((r) => r.json()).catch(() => null);
  let queryName = null;
  try { queryName = JSON.parse(viaQuery.result.content[0].text).name; } catch {}
  ok("a token in the query string works too", queryName === "ZZR Alice", String(queryName));

  // ---- the isolation this is all for --------------------------------------
  const aliceClients = await callTool(ALICE_KEY, "orbit_list_clients");
  const aliceNames = (aliceClients.data ?? []).map((c) => c.name);
  ok("Alice sees her own client", aliceNames.includes("ZZR Alpha Co"), aliceNames.join(", "));
  ok("Alice does NOT see Bob's client", !aliceNames.includes("ZZR Bravo Co"), aliceNames.join(", "));

  const alicePosts = await callTool(ALICE_KEY, "orbit_list_posts", {});
  ok("nor Bob's posts", !JSON.stringify(alicePosts.data).includes("ZZR BRAVO SECRET"),
    JSON.stringify(alicePosts.data).slice(0, 90));

  const reach = await callTool(ALICE_KEY, "orbit_get_post", { post_id: bravoPost.id });
  ok("naming another user's post id directly still fails", reach.isError === true, reach.raw.slice(0, 70));

  const bossClients = await callTool(RO_KEY, "orbit_list_clients");
  ok("an admin's connection sees everything", (bossClients.data ?? []).length >= 2, String((bossClients.data ?? []).length));

  // ---- writing -------------------------------------------------------------
  const wrote = await callTool(ALICE_KEY, "orbit_write_post_copy", {
    post_id: alphaPost.id,
    heading: "Written over HTTP",
    caption: "From a hosted assistant.",
  });
  ok("copy can be written remotely", !wrote.isError && wrote.data?.updated?.includes("heading"), JSON.stringify(wrote.data).slice(0, 70));

  const saved = (await api(`/api/collections/content_items/records/${alphaPost.id}`, { token: su })).json;
  ok("and it really landed in Orbit", saved.heading === "Written over HTTP", saved.heading);

  // ---- the plan: who it's on, when it's due --------------------------------
  const team = await callTool(ALICE_KEY, "orbit_list_team");
  ok("anyone can look up the team", (team.data ?? []).some((p) => p.name === "ZZR Alice"), JSON.stringify(team.data).slice(0, 70));

  const designerPlan = await callTool(ALICE_KEY, "orbit_update_post_plan", { post_id: alphaPost.id, assignee: "ZZR Bob" });
  ok("a designer can't reassign a post", designerPlan.isError === true, designerPlan.raw.slice(0, 80));

  const stillAlice = (await api(`/api/collections/content_items/records/${alphaPost.id}`, { token: su })).json;
  ok("and the assignee didn't move", stillAlice.assignee === alice.id);

  const planned = await callTool(BOSS_KEY, "orbit_update_post_plan", {
    post_id: alphaPost.id,
    assignee: "ZZR Bob",
    due_date: "2026-09-09",
    publish_date: "2026-09-10",
    priority: "high",
  });
  ok("an admin can set the plan", !planned.isError && planned.data?.assigned_to === "ZZR Bob", planned.raw.slice(0, 80));

  const replanned = (await api(`/api/collections/content_items/records/${alphaPost.id}`, { token: su })).json;
  ok("and it really landed in Orbit",
    replanned.assignee === bob.id && replanned.due_date.startsWith("2026-09-09") && replanned.priority === "high",
    `${replanned.due_date} · ${replanned.priority}`);

  const backwards = await callTool(BOSS_KEY, "orbit_update_post_plan", { post_id: alphaPost.id, due_date: "2026-09-11" });
  ok("a due date after the publish date is flagged", !backwards.isError && !!backwards.data?.warning, backwards.data?.warning ?? "no warning");

  const badDate = await callTool(BOSS_KEY, "orbit_update_post_plan", { post_id: alphaPost.id, due_date: "2026-02-31" });
  ok("an impossible date is refused", badDate.isError === true, badDate.raw.slice(0, 70));

  const ghost = await callTool(BOSS_KEY, "orbit_update_post_plan", { post_id: alphaPost.id, assignee: "Nobody At All" });
  ok("an unknown name is refused with the roster", ghost.isError === true && ghost.raw.includes("ZZR"), ghost.raw.slice(0, 80));

  // put it back so the read-only checks below still read what they expect
  await api(`/api/collections/content_items/records/${alphaPost.id}`, {
    method: "PATCH", token: su, body: { assignee: alice.id, due_date: "" },
  });

  // ---- read-only -----------------------------------------------------------
  const roWrite = await callTool(RO_KEY, "orbit_write_post_copy", { post_id: alphaPost.id, heading: "should not save" });
  ok("a read-only connection refuses writes", roWrite.isError === true, roWrite.raw.slice(0, 70));

  const roPlan = await callTool(RO_KEY, "orbit_update_post_plan", { post_id: alphaPost.id, priority: "low" });
  ok("read-only beats the admin role", roPlan.isError === true && roPlan.raw.includes("read-only"), roPlan.raw.slice(0, 70));
  const unchanged = (await api(`/api/collections/content_items/records/${alphaPost.id}`, { token: su })).json;
  ok("and nothing changed", unchanged.heading === "Written over HTTP", unchanged.heading);

  const roRead = await callTool(RO_KEY, "orbit_report", {});
  ok("but reporting still works read-only", !roRead.isError && Array.isArray(roRead.data));

  if (process.env.RUN_MCP_CAROUSEL_SMOKE === "1") {
    const types = (await api('/api/collections/post_types/records', { token: su })).json.items;
    const carousel = (await api("/api/collections/content_items/records", {
      method: "POST", token: su,
      body: { client: alphaClient.id, post_type: types.find((t) => t.name === "Carousel").id, assignee: alice.id, stage: "design", post_concept: "ZZR Carousel" },
    })).json;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
    const attach = (key, filename, bytes = png, post_id = carousel.id) =>
      callTool(key, "orbit_upload_carousel_slide", { post_id, filename, file_base64: bytes.toString("base64") });
    const roster = await rpc(ALICE_KEY, "tools/list", {});
    ok("carousel tools are advertised over MCP", ["orbit_list_carousel_slides", "orbit_reorder_carousel_slides", "orbit_upload_carousel_slide"].every(
      (name) => roster.body?.result?.tools?.some((t) => t.name === name),
    ));
    const roSlide = await attach(RO_KEY, "read-only.png");
    ok("MCP upload refuses read-only clients", roSlide.isError && roSlide.raw.includes("read-only"));
    const outsiderSlide = await attach(BOB_KEY, "outsider.png");
    ok("MCP upload can't target another designer's carousel", outsiderSlide.isError);
    const bad = await attach(ALICE_KEY, "disguised.png", Buffer.from("<not an image>"));
    ok("MCP rejects bytes that do not match the file type", bad.isError && bad.raw.includes("matching extension"));
    const wrongPost = await attach(ALICE_KEY, "wrong-post.png", png, alphaPost.id);
    ok("MCP only uses a carousel post", wrongPost.isError && wrongPost.raw.includes("Carousel"));
    const first = await attach(ALICE_KEY, "remote-fixture-cover.png");
    const wideImg = Buffer.concat([png, Buffer.alloc(800_000)]);
    const second = await attach(ALICE_KEY, "remote-fixture-detail.png", wideImg);
    ok("remote MCP PUTs bytes and links both slides", !!first.data?.asset_id && !!second.data?.asset_id, [first.raw, second.raw].join(" ").slice(0, 170));
    if (first.data?.asset_id && second.data?.asset_id) {
      const list = await callTool(ALICE_KEY, "orbit_list_carousel_slides", { post_id: carousel.id });
      ok("MCP verifies byte count and upload order", list.data?.[0]?.asset_id === first.data.asset_id && list.data?.[1]?.bytes === wideImg.length);
      const input = { post_id: carousel.id, slide_ids: [second.data.asset_id, first.data.asset_id] };
      const blocked = await callTool(RO_KEY, "orbit_reorder_carousel_slides", input);
      ok("read-only MCP cannot change slide order", blocked.isError && blocked.raw.includes("read-only"));
      const arranged = await callTool(ALICE_KEY, "orbit_reorder_carousel_slides", input);
      ok("MCP saves the same slide order as the UI", arranged.data?.[0]?.asset_id === second.data.asset_id && arranged.data?.[1]?.asset_id === first.data.asset_id);
      const stage = (await api("/api/collections/content_items/records/" + carousel.id, { token: su })).json.stage;
      ok("MCP does not move the carousel's pipeline stage", stage === "design");
      await api("/api/orbit/drive/asset/" + first.data.asset_id, { method: "DELETE", token: aliceTok });
      await api("/api/orbit/drive/asset/" + second.data.asset_id, { method: "DELETE", token: aliceTok });
    }
  }

  // ---- revocation ----------------------------------------------------------
  const row = (await api(`/api/collections/mcp_tokens/records?filter=${encodeURIComponent(`name="Bob's ChatGPT"`)}`, { token: su })).json.items[0];
  ok("usage is recorded for the team", row.use_count >= 1 && !!row.last_used, `${row.use_count} uses`);

  await api(`/api/collections/mcp_tokens/records/${row.id}`, { method: "DELETE", token: bobTok });
  const revoked = await rpc(BOB_KEY, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  ok("a revoked token stops working immediately", revoked.status === 401, "got " + revoked.status);

  // ---- a deactivated person loses their connections ------------------------
  await api(`/api/collections/users/records/${alice.id}`, { method: "PATCH", token: su, body: { active: false } });
  const afterOff = await rpc(ALICE_KEY, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "x", version: "1" } });
  ok("deactivating someone kills their connection too", afterOff.status === 401, "got " + afterOff.status);
} finally {
  server.kill();
}

/* ---- cleanup ---------------------------------------------------------------- */
for (const c of [alphaClient, bravoClient]) await api(`/api/collections/clients/records/${c.id}`, { method: "DELETE", token: su });
for (const u of [alice, bob, boss]) await api(`/api/collections/users/records/${u.id}`, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
