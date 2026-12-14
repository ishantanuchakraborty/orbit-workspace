// Runs against a fresh local PocketBase and an in-memory mock. Never uses live provider keys.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const password = "OrbitFixturePassword!";
const email = "orbit-fixture@example.test";
const dir = await mkdtemp(join(tmpdir(), "orbit-integrations-"));
const port = Number(process.env.ORBIT_SMOKE_PORT || 8297);
const base = "http://127.0.0.1:" + port;
const posts = [];
let checks = 0;
const provider = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/api/v1/pipelines" && req.method === "GET") {
    assert.equal(req.headers.authorization, "Bearer wubble-fixture");
    checks += 1;
    return res.end(JSON.stringify({ pipelines: [] }));
  }
  if (req.url === "/api/leads/0a1b2c3d-1111-2222-3333-123456789012" && req.method === "POST") {
    assert.equal(req.headers.authorization, "Bearer kite-fixture");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const payload = JSON.parse(Buffer.concat(chunks).toString());
    posts.push(payload);
    res.statusCode = payload.name === "Uncertain Fixture" ? 502 : 201;
    return res.end(JSON.stringify({ personId: "kite-fixture-person" }));
  }
  res.statusCode = 404;
  res.end("{}");
});
provider.listen(0, "127.0.0.1");
await once(provider, "listening");
const address = "http://127.0.0.1:" + provider.address().port;
const binary = process.env.POCKETBASE_BIN || "./pocketbase";
const setup = spawnSync(binary, ["superuser", "upsert", email, password, "--dir", dir, "--migrationsDir", join(process.cwd(), "pb_migrations"), "--hooksDir", join(process.cwd(), "pb_hooks")], { encoding: "utf8" });
assert.equal(setup.status, 0, setup.stderr || setup.stdout);
const pb = spawn(binary, ["serve", "--http=127.0.0.1:" + port, "--dir", dir, "--migrationsDir", join(process.cwd(), "pb_migrations"), "--hooksDir", join(process.cwd(), "pb_hooks")], {
  env: { ...process.env, WUBBLE_API_KEY: "wubble-fixture",
    WUBBLE_WEBHOOK_URL: address + "/api/v1/send", KITECRM_API_KEY: "kite-fixture",
    KITECRM_LEADS_WEBHOOK_URL: address + "/api/leads/0a1b2c3d-1111-2222-3333-123456789012" },
  stdio: ["ignore", "ignore", "inherit"],
});
const api = async (path, token, method = "GET", data) => {
  const r = await fetch(base + path, {method,headers:{"Content-Type":"application/json",...(token?{Authorization:token}:{})},...(data?{body:JSON.stringify(data)}:{})});
  return { code:r.status, data:await r.json().catch(()=>null) };
};
const collection = (name, id = "") => "/api/collections/" + name + "/records" + (id ? "/" + id : "");
const login = (name, user) => api("/api/collections/" + name + "/auth-with-password", "", "POST", {identity:user,password});
try {
  for (let i=0;i<80;i++) {
    try { if ((await api("/api/health")).code===200) break; } catch {}
    await new Promise(r=>setTimeout(r,100));
  }
  const superuser = await login("_superusers",email);
  assert.equal(superuser.code,200,JSON.stringify(superuser.data));
  const su = superuser.data.token;
  async function create(name,data,token=su) {
    const r=await api(collection(name),token,"POST",data);
    assert(r.code===200 || r.code===201,JSON.stringify(r));
    return r.data;
  }
  const actors={};
  for (const role of ["admin","copywriter","designer","manager"]) {
    const rec=await create("users",{username:"fixture_"+role,full_name:"Fixture "+role,email:role+"@example.test",roles:[role],active:true,password,passwordConfirm:password});
    actors[role]={id:rec.id,token:(await login("users",rec.username)).data.token};
  }
  const admin=actors.admin.token, manager=actors.manager.token, copy=actors.copywriter.token, design=actors.designer.token;
  const client=await create("clients",{brand_name:"Fixture Agency",engagement_type:"project",status:"active",assigned_team:[actors.copywriter.id,actors.designer.id]});
  const type=(await api(collection("post_types"),su)).data.items[0].id;
  const common={client:client.id,post_type:type,assignee:actors.copywriter.id};
  const item=await create("content_items",{...common,stage:"concept"},admin);
  const advance=(token,stage)=>api(collection("content_items",item.id),token,"PATCH",{stage});
  assert.equal((await advance(admin,"ready")).code,200); // reviewer override
  assert.equal((await advance(admin,"concept")).code,200);
  assert.equal((await advance(copy,"ready")).code,400); // ordinary assignee cannot override
  assert.equal((await advance(copy,"copywriting")).code,200);
  assert.equal((await advance(copy,"copy_review")).code,200);
  assert.equal((await advance(copy,"design")).code,403);
  assert.equal((await advance(manager,"copywriting")).code,200);
  assert.equal((await advance(copy,"copy_review")).code,200);
  assert.equal((await advance(manager,"design")).code,200);
  assert.equal((await api(collection("content_items",item.id),admin,"PATCH",{assignee:actors.designer.id})).code,200);
  assert.equal((await advance(design,"final_review")).code,200);
  assert.equal((await advance(design,"ready")).code,403);
  assert.equal((await advance(manager,"ready")).code,200);
  assert.equal((await advance(manager,"scheduled")).code,200);
  assert.equal((await advance(manager,"published")).code,200);

  const integrations="/api/orbit/integrations";
  assert.equal((await api(integrations,design)).code,403);
  assert.deepEqual((await api(integrations,admin)).data,{wubble:true,kitecrm:true});
  const before=posts.length;
  assert.deepEqual((await api(integrations+"/wubble/check",admin,"POST")).data,{ok:true});
  assert.equal(checks,1);
  assert.equal(posts.length,before);

  const data={name:"Integration Fixture",owner:actors.admin.id,contact:"lead@example.test",stage:"qualified",category:"crm",notes:"Not exported"};
  const lead=await create("leads",data);
  const path=integrations+"/kitecrm/leads/"+lead.id;
  assert.equal((await api(path,design,"POST")).code,403);
  assert.deepEqual((await api(path,manager,"POST")).data,{configured:true,state:"sent"});
  assert.deepEqual((await api(path,manager,"POST")).data,{configured:true,state:"sent"});
  assert.deepEqual(posts,[{name:data.name,email:data.contact,source_detail:"Orbit"}]);
  const uncertain=await create("leads",{...data,name:"Uncertain Fixture",contact:"other@example.test"});
  const pending=integrations+"/kitecrm/leads/"+uncertain.id;
  assert.equal((await api(pending,admin,"POST")).data.state,"uncertain");
  assert.equal((await api(pending,admin,"POST")).code,400);
  assert.equal(posts.length,2);
  assert.equal((await api(collection("leads",lead.id),su)).data.stage,"qualified");
  console.log("Passed: real PocketBase gates, reviewer permissions, read-only Wubble check, scoped KiteCRM delivery, and duplicate/uncertain behavior.");
} finally {
  if (pb.exitCode===null) { pb.kill(); await once(pb,"exit"); }
  provider.close();
  await rm(dir,{recursive:true,force:true});
}
