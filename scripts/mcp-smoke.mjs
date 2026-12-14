// Drives the Orbit MCP server the way a client would: spawn it, do the JSON-RPC
// handshake over stdio, list the tools, call them. Self-cleaning.
//
//   ./pocketbase serve
//   node scripts/mcp-smoke.mjs
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const BASE = "http://127.0.0.1:8090";
const here = dirname(fileURLToPath(import.meta.url));
const SERVER = join(here, "..", "mcp", "index.mjs");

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

/* ---------------------------------------------------------------- fixtures */

const su = (await api("/api/collections/_superusers/auth-with-password", {
  method: "POST", body: { identity: "smoke@test.local", password: "Smoke12345!" },
})).json.token;

// docs included: their owner relation doesn't cascade, so a crashed run leaves
// one behind and the next run's "is the doc findable" check reads the corpse
for (const [col, filter] of [
  ["docs", 'title ~ "ZZM "'],
  ["clients", 'brand_name ~ "ZZM "'],
  ["users", 'username ~ "zzmcp"'],
]) {
  const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: su });
  for (const r of json?.items ?? []) await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: su });
}

const must = (label, rec, ...fields) => {
  if (!rec?.id) throw new Error(`fixture ${label} not created: ${JSON.stringify(rec)}`);
  for (const f of fields) {
    const v = rec[f];
    if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) {
      throw new Error(`fixture ${label} saved without ${f} — the test would be meaningless`);
    }
  }
  return rec;
};

const PASSWORD = "ZzMcp12345678!";
const user = must(
  "user",
  (await api("/api/collections/users/records", {
    method: "POST", token: su,
    body: { username: "zzmcpsmm", password: PASSWORD, passwordConfirm: PASSWORD, full_name: "ZZ MCP Writer", roles: ["smm"], active: true },
  })).json,
  "id",
);

const pt = (await api("/api/collections/post_types/records?perPage=1", { token: su })).json.items[0];
// the smm only sees this client by being on its team — that's the rule the MCP
// server inherits, so the fixture has to actually carry it
const client = must(
  "client",
  (await api("/api/collections/clients/records", {
    method: "POST", token: su,
    body: { brand_name: "ZZM Solar Co", engagement_type: "retainer", cycle_type: "calendar_monthly", status: "active", account_owner: user.id, assigned_team: [user.id] },
  })).json,
  "assigned_team",
  "account_owner",
);
const cycle = (await api("/api/collections/cycles/records", {
  method: "POST", token: su,
  body: { client: client.id, start_date: "2026-08-01 00:00:00Z", end_date: "2026-08-31 00:00:00Z", label: "August 2026", status: "active", quota_total: 3 },
})).json;

const post = (await api("/api/collections/content_items/records", {
  method: "POST", token: su,
  body: { client: client.id, cycle: cycle.id, post_type: pt.id, stage: "copywriting", assignee: user.id, post_concept: "Monsoon savings reel", publish_date: "2026-08-14 00:00:00Z" },
})).json;
await api("/api/collections/content_items/records", {
  method: "POST", token: su,
  body: { client: client.id, cycle: cycle.id, post_type: pt.id, stage: "published", post_concept: "Already live", publish_date: "2026-08-04 00:00:00Z" },
});

const doc = (await api("/api/collections/docs/records", {
  method: "POST", token: su,
  body: {
    title: "ZZM Solar Co — brand voice", summary: "How we sound for this client",
    category: "brand", owner: user.id, visibility: "internal", client: client.id,
    content: "<h2>Tone</h2><p>Plain, warm, never salesy. Rupees, not dollars.</p>",
  },
})).json;

/* ------------------------------------------------------------ MCP plumbing */

function startServer(env = {}) {
  const child = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      ORBIT_URL: BASE,
      ORBIT_USERNAME: "zzmcpsmm",
      ORBIT_PASSWORD: PASSWORD,
      ...env,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  // The SDK attaches its stdin listener when it connects, a tick after start;
  // anything written before that is dropped. The banner on stderr is the
  // signal that it's listening.
  let markReady;
  const ready = new Promise((resolve) => (markReady = resolve));
  child.stderr.on("data", () => markReady());

  let buffer = "";
  const waiting = new Map();
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const resolve = waiting.get(msg.id);
      if (resolve) {
        waiting.delete(msg.id);
        resolve(msg);
      }
    }
  });

  let nextId = 1;
  const rpc = async (method, params) => {
    await ready;
    return new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      setTimeout(() => reject(new Error(`timed out: ${method}`)), 15000);
    });
  };

  const notify = async (method, params) => {
    await ready;
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  };

  return { child, rpc, notify };
}

async function handshake(server) {
  const res = await server.rpc("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "orbit-smoke", version: "1.0.0" },
  });
  server.notify("notifications/initialized", {});
  return res;
}

/** Tool results come back as text blocks; most of ours are JSON. */
const payload = (res) => {
  const raw = res.result?.content?.[0]?.text ?? "";
  try { return JSON.parse(raw); } catch { return raw; }
};

/* -------------------------------------------------------------------- runs */

const server = startServer();
try {
  const init = await handshake(server);
  ok("the server completes an MCP handshake", init.result?.serverInfo?.name === "orbit", JSON.stringify(init.result?.serverInfo));

  const listed = await server.rpc("tools/list", {});
  const names = (listed.result?.tools ?? []).map((t) => t.name);
  ok("it advertises its tools", names.length >= 12, `${names.length} tools`);
  ok("every tool has a description", (listed.result?.tools ?? []).every((t) => t.description?.length > 20));
  ok("the copywriting tool is there", names.includes("orbit_write_post_copy"), names.join(", "));

  const call = (name, args = {}) => server.rpc("tools/call", { name, arguments: args });

  // ---- identity ------------------------------------------------------------
  const who = payload(await call("orbit_whoami"));
  ok("it signs in as the configured user", who.name === "ZZ MCP Writer", JSON.stringify(who));
  ok("it reports read/write mode", who.mode === "read and write", who.mode);

  // ---- reading -------------------------------------------------------------
  const clients = payload(await call("orbit_list_clients"));
  ok("clients come back", Array.isArray(clients) && clients.some((c) => c.name === "ZZM Solar Co"));

  const status = payload(await call("orbit_cycle_status", { client: "ZZM Solar" }));
  ok("a partial client name resolves", status.client === "ZZM Solar Co", JSON.stringify(status).slice(0, 80));
  ok("cycle status counts published against planned",
    status.planned === 2 && status.published === 1, `${status.planned}/${status.published}`);

  const posts = payload(await call("orbit_list_posts", { client: "ZZM Solar Co", stage: "copywriting" }));
  ok("posts filter by stage", posts.length === 1 && posts[0].concept === "Monsoon savings reel", JSON.stringify(posts).slice(0, 80));
  ok("stages are shown in human words", posts[0].stage === "Copywriting", posts[0].stage);

  // ---- the brand doc, which is the point of writing copy here ---------------
  const found = payload(await call("orbit_search_docs", { query: "brand voice" }));
  ok("the brand doc is findable", found.some((d) => d.id === doc.id), JSON.stringify(found).slice(0, 90));
  const readDoc = payload(await call("orbit_get_doc", { doc_id: doc.id }));
  ok("doc content arrives as readable text",
    readDoc.content.includes("never salesy") && !readDoc.content.includes("<p>"), readDoc.content.slice(0, 60));

  // ---- writing -------------------------------------------------------------
  const written = payload(await call("orbit_write_post_copy", {
    post_id: post.id,
    heading: "Cut your bill before the monsoon ends",
    caption: "Rooftop solar pays for itself faster than you think. #NorthwindSolar",
    copy: "Hook: the bill nobody talks about\n\nScript: open on the meter",
  }));
  ok("copy is written back to the post", written.updated?.includes("heading") && written.updated?.includes("caption"),
    JSON.stringify(written.updated));

  const saved = (await api(`/api/collections/content_items/records/${post.id}`, { token: su })).json;
  ok("the heading really landed in Orbit", saved.heading === "Cut your bill before the monsoon ends", saved.heading);
  ok("plain text became paragraphs", /<p>Hook: the bill/.test(saved.body_richtext), String(saved.body_richtext).slice(0, 50));
  ok("untouched fields are left alone", saved.post_concept === "Monsoon savings reel", saved.post_concept);

  const moved = payload(await call("orbit_move_post_stage", { post_id: post.id, stage: "copy_review" }));
  ok("the post hands off to review", moved.moved_to === "Copy Review", JSON.stringify(moved).slice(0, 60));

  const commented = payload(await call("orbit_add_comment", { post_id: post.id, body: "Drafted via MCP." }));
  ok("a comment is recorded", commented.added === true);

  // ---- reporting -----------------------------------------------------------
  const report = payload(await call("orbit_report", { client: "ZZM Solar Co" }));
  ok("the report reaches the right client", report[0]?.client === "ZZM Solar Co", JSON.stringify(report).slice(0, 80));
  ok("it counts what's left", report[0]?.remaining === 1, String(report[0]?.remaining));

  const mine = payload(await call("orbit_my_work"));
  ok("my work lists what's assigned to me", mine.length === 1 && mine[0].id === post.id, JSON.stringify(mine).slice(0, 70));

  // ---- the plan is admin/manager work --------------------------------------
  const team = payload(await call("orbit_list_team"));
  ok("the team is readable for assignment", team.some((p) => p.name === "ZZ MCP Writer"), JSON.stringify(team).slice(0, 70));

  const plan = await call("orbit_update_post_plan", { post_id: post.id, due_date: "2026-08-13" });
  ok("an smm connection can't change the plan", plan.result?.isError === true,
    plan.result?.content?.[0]?.text?.slice(0, 80));

  const untouched = (await api(`/api/collections/content_items/records/${post.id}`, { token: su })).json;
  ok("and the due date is still empty", !untouched.due_date, String(untouched.due_date));

  // ---- failure is reported, not thrown -------------------------------------
  const missing = await call("orbit_cycle_status", { client: "Nobody Ltd" });
  ok("an unknown client is explained, not crashed",
    missing.result?.isError === true && /No client called/.test(missing.result.content[0].text),
    missing.result?.content?.[0]?.text?.slice(0, 70));
} finally {
  server.child.kill();
}

/* ---- read-only mode --------------------------------------------------------- */

const ro = startServer({ ORBIT_READONLY: "1" });
try {
  await handshake(ro);
  const who = payload(await ro.rpc("tools/call", { name: "orbit_whoami", arguments: {} }));
  ok("read-only mode is reported", who.mode === "read-only", who.mode);

  const blocked = await ro.rpc("tools/call", {
    name: "orbit_write_post_copy",
    arguments: { post_id: post.id, heading: "should not save" },
  });
  ok("writes are refused in read-only mode", blocked.result?.isError === true, JSON.stringify(blocked.result).slice(0, 80));

  const after = (await api(`/api/collections/content_items/records/${post.id}`, { token: su })).json;
  ok("and nothing was changed", after.heading === "Cut your bill before the monsoon ends", after.heading);
} finally {
  ro.child.kill();
}

/* ---- cleanup ---------------------------------------------------------------- */

await api(`/api/collections/docs/records/${doc.id}`, { method: "DELETE", token: su });
await api(`/api/collections/clients/records/${client.id}`, { method: "DELETE", token: su });
await api(`/api/collections/users/records/${user.id}`, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
