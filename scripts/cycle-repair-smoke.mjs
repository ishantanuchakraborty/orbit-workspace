// Run from the repo root with its matching PocketBase binary. Creates an isolated database.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const binary = process.env.POCKETBASE_BIN || "./pocketbase";
const port = Number(process.env.ORBIT_SMOKE_PORT || 8299);
const dir = await mkdtemp(join(tmpdir(), "orbit-cycle-"));
const flags = ["--dir", dir, "--migrationsDir", join(process.cwd(), "pb_migrations"), "--hooksDir", join(process.cwd(), "pb_hooks")];
const password = "SmokeForOrbit123!";
const email = "local-cycle@example.test";
const setup = spawnSync(binary, ["superuser", "upsert", email, password, ...flags], { encoding: "utf8" });
assert.equal(setup.status, 0, setup.stderr || setup.stdout);
const pb = spawn(binary, ["serve", "--http=127.0.0.1:" + port, ...flags], {
  env: { ...process.env, WUBBLE_WEBHOOK_URL: "", WUBBLE_API_KEY: "", DRIVE_API_URL: "", DRIVE_API_KEY: "" }, stdio: ["ignore", "ignore", "inherit"],
});
const root = "http://127.0.0.1:" + port;
const today = new Date(Date.now() + 19_800_000).toISOString().slice(0,10);
const m = new Date(today+"T00:00Z");
const stamp = d => d.toISOString().slice(0,10)+" 00:00:00.000Z";
const first = (offset) => stamp(new Date(Date.UTC(m.getUTCFullYear(),m.getUTCMonth()+offset,1)));
const last = (offset) => stamp(new Date(Date.UTC(m.getUTCFullYear(),m.getUTCMonth()+offset+1,0)));
const api = async (path, token, method="GET", body) => {
  const r=await fetch(root+path,{method,headers:{"Content-Type":"application/json",...(token?{Authorization:token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {code:r.status,data:await r.json().catch(()=>null)};
};
const coll = (name,id="") => "/api/collections/"+name+"/records"+(id?"/"+id:"");
const login = async (collection,user) => (await api("/api/collections/"+collection+"/auth-with-password","","POST",{identity:user,password})).data.token;
try {
  for(let i=0;i<80;i++){
    try{if((await api("/api/health")).code===200)break;}catch{}
    await new Promise(r=>setTimeout(r,100));
  }
  const su=await login("_superusers",email);
  async function create(name,body){
    const r=await api(coll(name),su,"POST",body);
    assert(r.code===200 || r.code===201,JSON.stringify(r));
    return r.data;
  }
  for(const role of ["admin","designer"]){
    await create("users",{username:"cycle_"+role,email:role+"@example.test",full_name:"Fixture "+role,roles:[role],active:true,password,passwordConfirm:password});
  }
  const admin=await login("users","cycle_admin"), designer=await login("users","cycle_designer");
  const client=await create("clients",{brand_name:"Fixture Clinic",engagement_type:"retainer",cycle_type:"calendar_monthly",status:"active"});
  const allTypes=(await api(coll("post_types"),su)).data.items;
  const types=Object.fromEntries(allTypes.map(x=>[x.name,x.id]));
  const template={Static:7,Carousel:1,Reel:5,"Motion Graphic":2};
  for(const [name,quantity] of Object.entries(template)){
    await create("client_deliverables",{client:client.id,post_type:types[name],quantity});
  }
  const cycle=(offset,status,label)=>create("cycles",{client:client.id,start_date:first(offset),end_date:last(offset),label,status,quota_total:15});
  const old=await cycle(-2,"active","Old");
  const lastCycle=await cycle(-1,"upcoming","Last");
  const dec=await cycle(0,"upcoming","Current");
  const future=await cycle(1,"upcoming","Following");
  const keep=await create("content_items",{cycle:old.id,client:client.id,post_type:types.Static,stage:"published",heading:"Keep existing item",publish_date:first(-2)});
  const partial=await create("content_items",{cycle:dec.id,client:client.id,post_type:types.Reel,stage:"concept",heading:"Keep existing reel",publish_date:today+" 00:00:00.000Z"});
  const path="/api/orbit/clients/"+client.id+"/repair-cycle";
  assert.equal((await api(path,designer,"POST")).code,403);
  const r=await api(path,admin,"POST");
  assert.equal(r.code,200,JSON.stringify(r));
  assert.equal(r.data.id,dec.id);
  assert.equal(r.data.added,14);
  assert.equal(r.data.planned,15);
  for(const [c,status] of [[old,"closed"],[lastCycle,"closed"],[dec,"active"],[future,"upcoming"]]){
    assert.equal((await api(coll("cycles",c.id),su)).data.status,status);
  }
  const posts=(await api(coll("content_items")+"?filter="+encodeURIComponent('cycle="'+dec.id+'"'),su)).data.items;
  assert.equal(posts.length,15);
  assert(posts.every(p=>p.stage==="concept" && p.publish_date.slice(0,10)>=today && p.publish_date<=last(0)));
  for(const [name,qty] of Object.entries(template)) assert.equal(posts.filter(p=>p.post_type===types[name]).length,qty);
  assert.equal((await api(coll("content_items",keep.id),su)).data.heading,"Keep existing item");
  assert.equal((await api(coll("content_items",partial.id),su)).data.heading,"Keep existing reel");
  assert.equal((await api(path,admin,"POST")).data.added,0);
  const job=await api("/api/orbit/jobs/spawn",su,"POST");
  assert.equal(job.code,200,JSON.stringify(job));
  assert.deepEqual(job.data.spawned,[]);
  assert.equal(job.data.failed,0);
  const orphan="abcdefghijklmno";
  const batch=await api("/api/batch",admin,"POST",{requests:[
    {method:"POST",url:coll("cycles"),body:{id:orphan,client:client.id,start_date:first(2),end_date:last(2),label:"Atomic",status:"upcoming",quota_total:1}},
    {method:"POST",url:coll("content_items"),body:{client:client.id,cycle:orphan,stage:"concept"}}
  ]});
  assert.equal(batch.code,400);
  assert.equal((await api(coll("cycles",orphan),su)).code,404);
  const nextClient=await create("clients",{brand_name:"Cron Fixture",engagement_type:"retainer",cycle_type:"calendar_monthly",status:"active"});
  await create("client_deliverables",{client:nextClient.id,post_type:types.Static,quantity:2});
  const built=await create("cycles",{client:nextClient.id,start_date:first(0),end_date:last(0),label:"Empty Current",status:"upcoming",quota_total:2});
  await create("content_items",{cycle:built.id,client:nextClient.id,post_type:types.Static,stage:"concept",heading:"Preplanned",publish_date:today+" 00:00:00.000Z"});
  const cron=await api("/api/orbit/jobs/spawn",su,"POST");
  assert.equal(cron.code,200,JSON.stringify(cron));
  assert.equal(cron.data.failed,0);
  assert.equal(cron.data.spawned.length,1);
  assert.equal((await api(coll("cycles",built.id),su)).data.status,"active");
  const emptyNow=(await api(coll("content_items")+"?filter="+encodeURIComponent('cycle="'+built.id+'"'),su)).data.items;
  assert.equal(emptyNow.length,2);
  assert(emptyNow.some((post)=>post.heading==="Preplanned"));
  const atomic="abcdefghijklmnp";
  const okBatch=await api("/api/batch",admin,"POST",{requests:[
    {method:"POST",url:coll("cycles"),body:{id:atomic,client:client.id,start_date:first(2),end_date:last(2),label:"Atomic success",status:"upcoming",quota_total:1}},
    {method:"POST",url:coll("content_items"),body:{client:client.id,cycle:atomic,stage:"concept",post_type:types.Static}}
  ]});
  assert.equal(okBatch.code,200,JSON.stringify(okBatch));
  assert.equal((await api(coll("cycles",atomic),su)).code,200);
  console.log("Passed: partial current cycle repaired, 15 correctly typed slots, no past dates or duplicates, stale cycles closed, future and content preserved, admin-only repair, and atomic rollback.");
} finally {
  if(pb.exitCode===null){pb.kill();await once(pb,"exit");}
  await rm(dir,{recursive:true,force:true});
}
