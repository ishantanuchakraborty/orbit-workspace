// Uses an isolated local PocketBase; no provider credentials or production records.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "orbit-archive-smoke-"));
const origin = "http://127.0.0.1:" + (process.env.ORBIT_SMOKE_PORT || "4578");
const binary = process.env.POCKETBASE_BIN || "./pocketbase";
const identity = "archive-test@example.test";
const password = "ArchiveFixturePassword123!";
const args = ["--dir", dir, "--migrationsDir", join(process.cwd(), "pb_migrations"), "--hooksDir", join(process.cwd(), "pb_hooks")];
const setup = spawnSync(binary, ["superuser", "upsert", identity, password, ...args], { encoding: "utf8" });
assert.equal(setup.status, 0, setup.stdout || setup.stderr);
const pb = spawn(binary, ["serve", "--http=" + origin.slice(7), ...args], {
  env: { ...process.env, DRIVE_PROVIDER: "disabled", DRIVE_API_URL: "", DRIVE_API_KEY: "", WUBBLE_WEBHOOK_URL: "", WUBBLE_API_KEY: "", KITECRM_LEADS_WEBHOOK_URL: "", KITECRM_API_KEY: "" },
  stdio: ["ignore", "ignore", "inherit"],
});
const api = async (path, token, method = "GET", body) => {
  const response = await fetch(origin + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, data: await response.json().catch(() => null) };
};
const coll = (name, id = "") => "/api/collections/" + name + "/records" + (id ? "/" + id : "");
function expectStatus(reply, status) {
  assert.equal(reply.status, status, JSON.stringify(reply));
  return reply.data;
}
const filt = (name, filter, extra = {}) => coll(name) + "?" + new URLSearchParams({ filter, ...extra });
const signIn = async (name, identity) => expectStatus(await api("/api/collections/" + name + "/auth-with-password", "", "POST", { identity, password }), 200);
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await api("/api/health")).status === 200) break; } catch {}
    await new Promise(r => setTimeout(r, 75));
  }
  const { token: su } = await signIn("_superusers", identity);
  const create = async (name, body, token = su) => expectStatus(await api(coll(name), token, "POST", body), 200);
  const actors = {};
  for (const role of ["admin", "manager", "designer", "copywriter"]) {
    const username = "archive_test_" + role;
    await create("users", { username, full_name: "Fixture " + role, password, passwordConfirm: password, roles: [role], active: true });
    actors[role] = await signIn("users", username);
  }
  const { manager, designer, copywriter, admin } = actors;
  const client = await create("clients", { brand_name: "Solar archive fixture", engagement_type: "retainer", cycle_type: "calendar_monthly", status: "active", assigned_team: [designer.record.id] });
  const paused = await create("clients", { brand_name: "Paused archive fixture", engagement_type: "project", status: "paused" });
  const other = await create("clients", { brand_name: "Other active fixture", engagement_type: "project", status: "active" });
  const postType = expectStatus(await api(coll("post_types"), su), 200).items[0].id;
  await create("client_deliverables", { client: client.id, post_type: postType, quantity: 3 });
  const oldCycle = await create("cycles", { client: client.id, label: "Existing history", start_date: "2020-01-01 00:00:00.000Z", end_date: "2020-01-31 00:00:00.000Z", quota_total: 2, status: "closed" });
  const post = await create("content_items", { client: client.id, cycle: oldCycle.id, post_type: postType, stage: "published", caption: "Preserved caption", post_concept: "Individual original", publish_date: "2020-01-05 00:00:00.000Z", assignee: designer.record.id });
  const inherited = await create("content_items", { client: client.id, post_type: postType, stage: "copywriting", post_concept: "Inherited original", assignee: designer.record.id });
  const otherPost = await create("content_items", { client: other.id, post_type: postType, stage: "design", post_concept: "Never archived" });
  const file = await create("drive_assets", { content_item: post.id, drive_file_id: "fake-local-final-file", name: "Original.pdf" });
  const material = await create("post_materials", { content_item: post.id, kind: "link", name: "Original material", link_url: "https://example.test/source", uploaded_by: designer.record.id });
  const review = await create("client_post_reviews", { content_item: post.id, version: 1, token_hash: "e".repeat(64), snapshot: JSON.stringify({ caption: "Original snapshot", assets: [] }), created_at: "2020-01-02T00:00:00Z", expires_at: "2031-01-01T00:00:00Z", created_by: admin.record.id });
  const set = (kind, id, archived, user=manager) => api("/api/orbit/archive/"+kind+"/"+id,user.token,"POST",{archived});
  const active = async () => expectStatus(await api(filt("content_items",'archived_at = "" && client.archived_at = ""'),manager.token),200).items.map(x=>x.id);
  const archive = async token => expectStatus(await api(filt("content_items",'archived_at != "" || client.archived_at != ""', {expand:"client",fields:"id,archived_at,expand.client.archived_at"}),token),200).items;
  assert.deepEqual(new Set(await active()), new Set([post.id,inherited.id,otherPost.id]));
  expectStatus(await set("clients",client.id,true,designer),403);
  expectStatus(await set("posts",post.id,true,designer),403);
  expectStatus(await api(coll("content_items",post.id),designer.token,"PATCH",{archived_at:"2025-01-01T00:00:00Z"}),400);
  expectStatus(await api(coll("clients",client.id),admin.token,"DELETE"),403);
  const stamp = expectStatus(await set("posts",post.id,true),200).archived_at;
  assert.ok(stamp);
  assert.equal(expectStatus(await set("posts",post.id,true),200).archived_at,stamp);
  assert.equal((await active()).includes(post.id),false);
  assert.equal((await active()).includes(inherited.id),true);
  expectStatus(await api(coll("content_items",post.id),manager.token,"DELETE"),400);
  expectStatus(await api(coll("cycles",oldCycle.id),manager.token,"DELETE"),400);
  expectStatus(await set("clients",paused.id,true),200);
  expectStatus(await set("clients",paused.id,false),200);
  assert.equal(expectStatus(await api(coll("clients",paused.id),manager.token),200).status,"paused");
  expectStatus(await set("clients",client.id,true),200);
  assert.deepEqual(await active(),[otherPost.id]);
  const visibleClients = expectStatus(await api(filt("clients",'archived_at = ""'),manager.token),200).items;
  assert(!visibleClients.some(x=>x.id===client.id));
  const archivedAsDesigner=await archive(designer.token);
  assert.deepEqual(new Set(archivedAsDesigner.map(x=>x.id)),new Set([post.id,inherited.id]));
  assert(archivedAsDesigner.every(x=>x.expand?.client?.archived_at));
  assert.equal((await archive(copywriter.token)).length,0);
  expectStatus(await api(coll("clients",client.id),designer.token),200);
  expectStatus(await api(coll("content_items",post.id),designer.token),200);
  expectStatus(await set("posts",post.id,false),400);
  expectStatus(await api(coll("content_items",inherited.id),designer.token,"PATCH",{caption:"not permitted"}),400);
  expectStatus(await api(coll("content_items"),manager.token,"POST",{client:client.id,post_type:postType,stage:"concept"}),400);
  expectStatus(await api(coll("cycles"),manager.token,"POST",{client:client.id,start_date:"2031-01-01",end_date:"2031-01-31",status:"upcoming"}),400);
  expectStatus(await api("/api/orbit/clients/"+client.id+"/repair-cycle",manager.token,"POST"),400);
  expectStatus(await api("/api/orbit/jobs/spawn",su,"POST"),200);
  const cycles=expectStatus(await api(filt("cycles",'client = "'+client.id+'"'),manager.token),200).items;
  assert.equal(cycles.length,1);
  assert.equal(cycles[0].id,oldCycle.id);
  assert.equal(cycles[0].quota_total,2);
  assert.equal(cycles[0].status,"closed");
  const unchanged = expectStatus(await api(coll("content_items",post.id),designer.token),200);
  assert.equal(unchanged.caption,"Preserved caption");
  assert.equal(unchanged.stage,"published");
  assert.equal(unchanged.cycle,oldCycle.id);
  assert.equal(expectStatus(await api(coll("drive_assets",file.id),designer.token),200).name,"Original.pdf");
  assert.equal(expectStatus(await api(coll("post_materials",material.id),designer.token),200).name,"Original material");
  assert.equal(expectStatus(await api(coll("client_post_reviews",review.id),su),200).snapshot,review.snapshot);
  expectStatus(await set("clients",client.id,false),200);
  assert.deepEqual(new Set(await active()),new Set([otherPost.id,inherited.id]));
  expectStatus(await set("posts",post.id,false),200);
  assert.deepEqual(new Set(await active()),new Set([otherPost.id,inherited.id,post.id]));
  assert.equal((await archive(manager.token)).length,0);
  console.log("Archive smoke passed: scoped archive/restore, old reads, no cycle regeneration, unchanged operating status, quota, files and snapshots.");
} finally {
  if (pb.exitCode === null) { pb.kill(); await once(pb,"exit"); }
  await rm(dir,{recursive:true,force:true});
}
