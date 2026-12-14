// Drives the pipeline-oversight alert the way the app does: a real user makes a
// real change through the API, and we check who heard about it.
//
// A throwaway HTTP server stands in for Wubble so the WhatsApp side is tested
// for real rather than mocked away — the thing most likely to break is the
// payload shape, and that only shows up if something receives it.
//
//   ./pocketbase serve
//   node scripts/activity-alerts-smoke.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";

const BASE = "http://127.0.0.1:8090";
const WUBBLE_PORT = 8794;

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  cond ? pass++ : fail++;
  console.log((cond ? "PASS" : "FAIL") + "  " + name + (extra ? "  [" + extra + "]" : ""));
};

/* ------------------------------------------------------------ fake wubble */

const sent = [];
// Latency is the whole point of the batch section below: the bug it guards
// against only appears when a send takes long enough to eat the transaction's
// budget, which an instant fake would never show.
let latency = 0;
const wubble = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    try { sent.push(JSON.parse(body)); } catch { sent.push({ raw: body }); }
    setTimeout(() => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ok":true}');
    }, latency);
  });
});
await new Promise((r) => wubble.listen(WUBBLE_PORT, r));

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

/* ---------------------------------------------------------------- cleanup */

const sweep = async () => {
  for (const [col, filter] of [
    // notifications first and by message, not by cascade: the whole point of
    // this feature is alerting the REAL admins, so the fixtures land on their
    // bells and deleting the fixture users doesn't take those with them
    ["notifications", 'message ~ "ZZA "'],
    ["content_items", 'post_concept ~ "ZZA "'],
    ["clients", 'brand_name ~ "ZZA "'],
    ["users", 'username ~ "zza"'],
  ]) {
    const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: su });
    for (const r of json?.items ?? []) await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: su });
  }
};
await sweep();

/* --------------------------------------------------------------- fixtures */

const PW = "ZzAlert12345!";
const mkUser = async (username, full_name, roles, whatsapp) => {
  const res = await api("/api/collections/users/records", {
    method: "POST", token: su,
    body: { username, password: PW, passwordConfirm: PW, full_name, roles, active: true, whatsapp_number: whatsapp },
  });
  if (!res.json?.id) throw new Error(`fixture ${username}: ${JSON.stringify(res.json)}`);
  return res.json;
};

const boss = await mkUser("zzaboss", "ZZA Boss", ["admin"], "+919000000001");
const mgr = await mkUser("zzamgr", "ZZA Manager", ["manager"], "+919000000002");
const writer = await mkUser("zzawriter", "ZZA Writer", ["smm"], "+919000000003");

const client = (await api("/api/collections/clients/records", {
  method: "POST", token: su,
  body: { brand_name: "ZZA Alerts Co", engagement_type: "retainer", cycle_type: "calendar_monthly", status: "active", account_owner: writer.id, assigned_team: [writer.id, boss.id, mgr.id] },
})).json;

const pt = (await api("/api/collections/post_types/records?perPage=1", { token: su })).json.items[0];

const login = async (u) =>
  (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: u, password: PW } })).json.token;
const writerTok = await login("zzawriter");
const mgrTok = await login("zzamgr");

/* ------------------------------------------------------- restart with env */
// the hooks read WUBBLE_* at send time, so PocketBase has to be running with
// them set — this suite drives its own instance rather than the shared one

const pb = spawn("./pocketbase.exe", ["serve", "--http=127.0.0.1:8795"], {
  env: {
    ...process.env,
    WUBBLE_WEBHOOK_URL: `http://127.0.0.1:${WUBBLE_PORT}/send`,
    WUBBLE_API_KEY: "test-key",
    WUBBLE_MODE: "template",
    ORBIT_ACTIVITY_ALERTS: "all",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let up;
const listening = new Promise((r) => (up = r));
pb.stdout.on("data", (d) => { if (String(d).includes("Server started")) up(); });
await Promise.race([listening, new Promise((_, rej) => setTimeout(() => rej(new Error("pb never started")), 15000))]);
await new Promise((r) => setTimeout(r, 500));

const ALT = "http://127.0.0.1:8795";
const alt = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(ALT + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
};

const notifications = async (userId) =>
  (await alt(`/api/collections/notifications/records?perPage=100&filter=${encodeURIComponent(`user="${userId}"`)}`, { token: su })).json?.items ?? [];

const settle = () => new Promise((r) => setTimeout(r, 600));

// A real database has real admins, and they get these alerts too — rightly. So
// count only the fixtures, or this suite fails on whoever happens to be staffed.
const mine = () => sent.filter((m) => String(m.phone).startsWith("+91900000000"));
const phones = () => mine().map((m) => m.phone).sort().join(",");

try {
  /* ---- create ------------------------------------------------------------ */
  sent.length = 0;
  const created = await alt("/api/collections/content_items/records", {
    method: "POST", token: writerTok,
    body: { client: client.id, post_type: pt.id, stage: "concept", post_concept: "ZZA launch teaser", publish_date: "2026-11-10 00:00:00Z" },
  });
  ok("a writer can create a post", created.status === 200, `got ${created.status}`);
  await settle();

  const post = created.json;
  ok("both the admin and the manager are told", phones() === "+919000000001,+919000000002", phones());
  ok("the writer isn't told about their own action",
    !sent.some((m) => m.phone === "+919000000003"), JSON.stringify(sent.map((m) => m.phone)));
  const first = mine()[0];
  ok("it goes as an approved template", first?.message_type === "template" && first?.template_name === "orbit_content_activity",
    JSON.stringify(first).slice(0, 90));
  ok("three params, in order", Array.isArray(first?.template_params) && first.template_params.length === 3,
    JSON.stringify(first?.template_params));
  ok("it says what happened", first?.template_params?.[0] === "Created", first?.template_params?.[0]);
  ok("which post", first?.template_params?.[1]?.includes("ZZA Alerts Co"), first?.template_params?.[1]);
  ok("and who did it", first?.template_params?.[2] === "ZZA Writer", first?.template_params?.[2]);

  const bossNotes = await notifications(boss.id);
  ok("the in-app bell gets it too", bossNotes.length === 1 && bossNotes[0].message.includes("created by ZZA Writer"),
    bossNotes[0]?.message);
  ok("and it links to the post page", bossNotes[0]?.link === `/content/${post.id}`, bossNotes[0]?.link);

  /* ---- stage move -------------------------------------------------------- */
  sent.length = 0;
  await alt(`/api/collections/content_items/records/${post.id}`, {
    method: "PATCH", token: writerTok, body: { stage: "copywriting" },
  });
  await settle();
  ok("a stage move is announced",
    mine().length === 2 && mine()[0]?.template_params?.[0] === "Moved to Copywriting",
    `${mine().length} × ${mine()[0]?.template_params?.[0]}`);

  /* ---- a plain edit ------------------------------------------------------ */
  sent.length = 0;
  await alt(`/api/collections/content_items/records/${post.id}`, {
    method: "PATCH", token: writerTok, body: { caption: "First draft of the caption." },
  });
  await settle();
  ok("an edit names the field that changed", mine()[0]?.template_params?.[0] === "Edited: caption",
    mine()[0]?.template_params?.[0]);

  /* ---- a save that changed nothing --------------------------------------- */
  sent.length = 0;
  await alt(`/api/collections/content_items/records/${post.id}`, {
    method: "PATCH", token: writerTok, body: { caption: "First draft of the caption." },
  });
  await settle();
  ok("re-saving the same value says nothing", sent.length === 0, `${sent.length} sent`);

  /* ---- the actor is skipped, whoever they are ---------------------------- */
  sent.length = 0;
  await alt(`/api/collections/content_items/records/${post.id}`, {
    method: "PATCH", token: mgrTok, body: { priority: "high" },
  });
  await settle();
  ok("a manager's own change doesn't come back to them", phones() === "+919000000001", phones());

  /* ---- bulk writes must not die of their own alerts ---------------------- */
  // The client wizard generates a cycle's slots through the batch API: every
  // record in ONE transaction with a 3s budget. A blocking WhatsApp per record
  // per recipient burns that budget, PocketBase rolls the lot back, and the
  // wizard reports "Batch transaction failed" having created nothing.
  sent.length = 0;
  latency = 300;

  const cycle = (await alt("/api/collections/cycles/records", {
    method: "POST", token: su,
    body: { client: client.id, start_date: "2026-10-18 00:00:00Z", end_date: "2026-11-18 00:00:00Z", label: "ZZA Oct 18 – Nov 18", status: "active", quota_total: 20 },
  })).json;

  const batch = await alt("/api/batch", {
    method: "POST", token: writerTok,
    body: {
      requests: Array.from({ length: 20 }, (_, i) => ({
        method: "POST",
        url: "/api/collections/content_items/records",
        body: {
          client: client.id, cycle: cycle.id, post_type: pt.id, stage: "concept",
          post_concept: `ZZA slot ${i + 1}`, is_extra: false,
          publish_date: `2026-10-${String(18 + (i % 13)).padStart(2, "0")} 00:00:00Z`,
        },
      })),
    },
  });
  ok("generating a 20-slot cycle survives the batch timeout", batch.status === 200,
    `${batch.status} ${JSON.stringify(batch.json).slice(0, 60)}`);
  ok("and bulk generation doesn't alert per slot", sent.length === 0, `${sent.length} sent`);

  latency = 0;
  await alt(`/api/collections/cycles/records/${cycle.id}`, { method: "DELETE", token: su });

  /* ---- the volume dial --------------------------------------------------- */
  pb.kill();
  await new Promise((r) => setTimeout(r, 1200));
  const quiet = spawn("./pocketbase.exe", ["serve", "--http=127.0.0.1:8795"], {
    env: {
      ...process.env,
      WUBBLE_WEBHOOK_URL: `http://127.0.0.1:${WUBBLE_PORT}/send`,
      WUBBLE_MODE: "template",
      ORBIT_ACTIVITY_ALERTS: "stages",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let up2;
  const listening2 = new Promise((r) => (up2 = r));
  quiet.stdout.on("data", (d) => { if (String(d).includes("Server started")) up2(); });
  await Promise.race([listening2, new Promise((_, rej) => setTimeout(() => rej(new Error("pb never restarted")), 15000))]);
  await new Promise((r) => setTimeout(r, 500));

  try {
    sent.length = 0;
    const before = (await notifications(boss.id)).length;
    await alt(`/api/collections/content_items/records/${post.id}`, {
      method: "PATCH", token: writerTok, body: { caption: "A different caption." },
    });
    await settle();
    ok("ORBIT_ACTIVITY_ALERTS=stages silences plain edits on WhatsApp", sent.length === 0, `${sent.length} sent`);
    ok("but the bell still records them", (await notifications(boss.id)).length === before + 1);

    sent.length = 0;
    await alt(`/api/collections/content_items/records/${post.id}`, {
      method: "PATCH", token: writerTok, body: { stage: "copy_review" },
    });
    await settle();
    ok("and stage moves still go out", phones() === "+919000000001,+919000000002", phones());
  } finally {
    quiet.kill();
  }
} finally {
  try { pb.kill(); } catch {}
  await new Promise((r) => setTimeout(r, 800));
  await sweep();
  wubble.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
