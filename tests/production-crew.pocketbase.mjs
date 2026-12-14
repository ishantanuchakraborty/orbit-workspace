import assert from "node:assert/strict";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, mkdirSync, rmSync, copyFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const bin=process.env.PB_BIN;
if(!bin)throw Error("Set PB_BIN to the pinned PocketBase executable (see Dockerfile).");
const wd=mkdtempSync(join(tmpdir(),"crew-pb-test-")), migrations=join(wd,"migrations"), hooks=join(wd,"hooks"), data=join(wd,"data");
mkdirSync(migrations);mkdirSync(hooks);
const copy=(repoPath,dest)=>copyFileSync(new URL("../"+repoPath,import.meta.url),dest);
const migration="1752300036_production_crew.js";
copy("pb_migrations/1752300035_production_shoots.js",join(migrations,"1752300035_production_shoots.js"));
const dummy=`migrate((app)=>{
 const make=(name,fields)=>{const c=new Collection({name,type:"base"});fields.forEach(f=>c.fields.add(f));app.save(c);return c;};
 const text=(name)=>new TextField({name});
 const user=app.findCollectionByNameOrId("users");
 user.fields.add(new SelectField({name:"roles",maxSelect:3,values:["admin","manager","smm"]}));
 user.fields.add(new BoolField({name:"active"}));
 user.fields.add(text("full_name"));
 app.save(user);
 const create=(c,id,data)=>{const r=new Record(c);r.id=id;for(const k in data)r.set(k,data[k]);if(c.name==="users")r.setPassword("Crew-fixture-password-15");app.save(r);};
 create(user,"aaaaaaaaaaaaaaa",{email:"smm@example.test",roles:["smm"],active:true,full_name:"Scoped SMM"});
 create(user,"bbbbbbbbbbbbbbb",{email:"outside@example.test",roles:["smm"],active:true,full_name:"Other SMM"});
 const client=make("clients",[text("brand_name"),text("archived_at"),new RelationField({name:"account_owner",collectionId:user.id,maxSelect:1}),new RelationField({name:"assigned_team",collectionId:user.id,maxSelect:15})]);
 create(client,"ccccccccccccccc",{brand_name:"Fixture client",assigned_team:["aaaaaaaaaaaaaaa"]});
 make("docs",[]);make("meetings",[]);
},()=>{});`;
writeFileSync(join(migrations,"1752300000_fixture.js"),dummy);
writeFileSync(join(migrations,"1752300035b_fixture.js"),`migrate((app)=>{
 const row=new Record(app.findCollectionByNameOrId("production_shoots"));row.id="hhhhhhhhhhhhhhh";
 row.set("title","Legacy shoot");row.set("client","ccccccccccccccc");row.set("updated_at",new Date().toISOString());app.save(row);
},()=>{});`);
copy("pb_hooks/orbit_production.js",join(hooks,"orbit_production.js"));
copy("pb_hooks/orbit_production.pb.js",join(hooks,"orbit_production.pb.js"));
writeFileSync(join(hooks,"orbit_drive.js"),"module.exports={productionStorageReady:()=>false};");
const flags=["--dir",data,"--migrationsDir",migrations,"--hooksDir",hooks];
const run=()=>{
 const res=spawnSync(bin,["migrate","up",...flags],{encoding:"utf8"});
 assert.equal(res.status,0,res.stderr);
};
const sql=(statement)=>{
 const db=new DatabaseSync(join(data,"data.db"));try{return db.prepare(statement).all();}finally{db.close();}
};
const listener=createServer();
listener.listen(0,"127.0.0.1");
await once(listener,"listening");
const port=listener.address().port; await new Promise(resolve=>listener.close(resolve));
const origin="http://127.0.0.1:"+port;
let server;
try{
 run();
 assert.equal(sql("PRAGMA table_info(production_shoots)").some(x=>x.name==="crew_json"),false);
 assert.equal(sql("SELECT title FROM production_shoots")[0].title,"Legacy shoot");
 copy("pb_migrations/"+migration,join(migrations,migration));run();
 assert.equal(sql("PRAGMA table_info(production_shoots)").some(x=>x.name==="crew_json"),true);
 server=spawn(bin,["serve","--http","127.0.0.1:"+port,...flags],{stdio:"ignore"});
 for(let i=0;i<60;i++){
  if(await fetch(origin+"/api/health").then(x=>x.ok).catch(()=>false))break;
  await new Promise(resolve=>setTimeout(resolve,70));
 }
 async function req(path,token,body){
   const res=await fetch(origin+path,{method:body?"POST":"GET",headers:{"Content-Type":"application/json",...(token?{Authorization:token}:{})},body:body?JSON.stringify(body):undefined});
   return {status:res.status,result:await res.json()};
 }
 async function auth(email){
  const login=await req("/api/collections/users/auth-with-password","",{identity:email,password:"Crew-fixture-password-15"});
  assert.equal(login.status,200,JSON.stringify(login.result));return login.result.token;
 }
 const user=await auth("smm@example.test"), outsider=await auth("outside@example.test");
 const P="/api/orbit/production", C="ccccccccccccccc", G="/api/orbit/shoot-drop/";
 const p=await req(P,user);
 assert.equal(p.status,200,JSON.stringify(p.result));const legacy=p.result.shoots[0];
 assert.deepEqual(legacy.crew,[]);assert.equal(legacy.share_coordinator,false);
 const id=legacy.id, endpoint=P+"/"+id;
 const base={title:"Crew fixture",client:C,brief:"Shared brief"};
 const crew=[{name:"Private Operator",role:"Camera",phone:"+1 212 555 0191"},{role:"Runner"},{}];
 assert.equal((await req(endpoint,outsider,{...base,crew})).status,403);
 assert.equal((await req(endpoint,user,{...base,crew:Array(21).fill({name:"Crew"})})).status,400);
 assert.equal((await req(endpoint,user,{...base,crew:[{phone:"invalid"}]})).status,400);
 assert.equal((await req(endpoint,user,{...base,share_coordinator:true})).status,400);
 assert.equal((await req(endpoint,user,{...base,share_coordinator:"true"})).status,400);
 const onStaff=await req(endpoint,user,{...base,crew,coordinator_name:"Public Coordinator",coordinator_phone:"+1 (212) 555-0103",share_coordinator:false});
 assert.equal(onStaff.status,200,JSON.stringify(onStaff.result));assert.equal(onStaff.result.shoot.crew.length,2);
 assert.equal(onStaff.result.shoot.crew[0].phone,"+12125550191");
 const saved=await req(endpoint,user,base);
 assert.equal(saved.result.shoot.crew[1].role,"Runner");assert.equal(saved.result.shoot.coordinator_phone,"+12125550103");
 const issue=async()=>{const x=await req(endpoint+"/invite",user,{days:7});assert.equal(x.status,200,JSON.stringify(x.result));return x.result.token;};
 const old=await issue(), publicWithout=await req(G+old);
 assert.equal(publicWithout.status,200);assert.equal(publicWithout.result.coordinator_name,undefined);
 assert.doesNotMatch(JSON.stringify(publicWithout.result),/Private Operator|12125550191|12125550103|crew/);
 assert.equal((await req(endpoint,user,{...base,share_coordinator:true})).result.shoot.share_coordinator,true);
 assert.equal((await req(G+old)).result.coordinator_phone,undefined);
 const next=await issue();assert.equal((await req(G+old)).status,404);
 const shown=await req(G+next);
 assert.equal(shown.result.coordinator_phone,"+12125550103");
 assert.equal(shown.result.coordinator_name,"Public Coordinator");
 assert.doesNotMatch(JSON.stringify(shown.result),/Private Operator|12125550191|crew/);
 assert.equal((await req(endpoint,user,{...base,share_coordinator:false})).status,200);
 assert.equal((await req(G+next)).result.coordinator_phone,"+12125550103"); // issuance is a snapshot until revoke
 const newest=await issue();assert.equal((await req(G+next)).status,404);
 assert.equal((await req(G+newest)).result.coordinator_phone,undefined);
 assert.equal((await req("/api/collections/production_shoots/records",user)).status,403);
 console.log("PocketBase Production crew privacy and 0035→0036 upgrade passed.");
}finally{
 if(server){const exited=once(server,"exit");server.kill();await exited;}
 rmSync(wd,{recursive:true,force:true});
}
