// Isolated staged migration and real PocketBase route test. The cron hook is
// removed from the copied fixture hooks; all mock transport runs in process.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch=await mkdtemp(join(tmpdir(),"orbit-review-pref-"));
const hooks=join(scratch,"hooks"), migrations=join(scratch,"migrations");
const migration="1752300037_review_whatsapp_preference.js";
const bin=process.env.POCKETBASE_BIN || "./pocketbase";
const port=Number(process.env.ORBIT_SMOKE_PORT || 4678);
const origin="http://127.0.0.1:"+port;
const password="OrbitFixturePassword123!";
const email="review-whatsapp-fixture@example.test";
const args=["--dir",join(scratch,"data"),"--migrationsDir",migrations,"--hooksDir",hooks];
const coll=(name,id="")=>"/api/collections/"+name+"/records"+(id?"/"+id:"");
const api=async(path, token, method="GET", body)=>{
 const res=await fetch(origin+path,{method,headers:{"Content-Type":"application/json",...(token?{Authorization:token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 return {code:res.status,data:await res.json().catch(()=>null)};
};
function expect(reply,code){assert.equal(reply.code,code,JSON.stringify(reply));return reply.data;}
const login=async (collection,identity)=>expect(await api("/api/collections/"+collection+"/auth-with-password","", "POST",{identity,password}),200);

let pb;
async function stop(){ if(pb && pb.exitCode===null){pb.kill();await once(pb,"exit");} }
async function start(legacy=""){
 pb=spawn(bin,["serve","--http=127.0.0.1:"+port,...args],{
   env:{...process.env,DRIVE_API_KEY:"",DRIVE_PROVIDER:"disabled",REVIEW_WUBBLE_ENABLED:"true",REVIEW_WUBBLE_USER_IDS:legacy,
     WUBBLE_WEBHOOK_URL:"https://wubble.example.test/api/v1/send",WUBBLE_API_KEY:"fixture-wubble-key",
     WUBBLE_TMPL_REVIEW_APPROVED:"orbit_review_approved_v2", WUBBLE_TMPL_REVIEW_CHANGES:"orbit_review_changes_needed_v2",
     ORBIT_PUBLIC_URL:"https://orbit.example.test", KITECRM_API_KEY:""},
   stdio:["ignore","ignore","inherit"],
 });
 for(let i=0;i<80;i++){
   try{if((await api("/api/health")).code===200)return;}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
 }
 throw Error("Local PocketBase startup failed");
}

try{
 await cp("pb_migrations",migrations,{recursive:true,filter:s=>!s.endsWith(migration)});
 await cp("pb_hooks",hooks,{recursive:true,filter:s=>!s.endsWith("orbit_review_wubble.pb.js")});
 await writeFile(join(hooks,"review_preference_fixture.pb.js"),`
 routerAdd("POST","/api/orbit/__fixture/whatsapp",(e)=>{
   const alerts=require(\`\${__hooks}/orbit_review_wubble.js\`);
   const data=e.requestInfo().body||{};
   if(data.enqueue)return e.json(200,{queued:alerts.enqueueReviewWhatsApp(e.app,data.enqueue)});
   const sent=[];
   alerts.flushReviewWhatsApp(e.app,Date.now(),(request)=>{
     sent.push(JSON.parse(request.body));return {statusCode:200,json:{success:true}};
   });
   return e.json(200,{sent:sent});
 },$apis.requireSuperuserAuth());
 `);
 const setup=spawnSync(bin,["superuser","upsert",email,password,...args],{encoding:"utf8"});
 assert.equal(setup.status,0,setup.stdout||setup.stderr);
 await start();
 const su=(await login("_superusers",email)).token;
 const make=async (collection,data)=>expect(await api(coll(collection),su,"POST",data),200);
 const actors={};
 for(const [name,role,num] of [
  ["admin","admin",null], ["manager","manager",null], ["legacy","smm","+12125550101"],
  ["editor","editor","+12125550102"], ["other","designer","+12125550103"], ["sales","crm","+12125550104"],
 ]){
   const username="review_pref_"+name;
   await make("users",{username,full_name:"Fixture "+name,roles:[role],password,passwordConfirm:password,active:true,...(num?{whatsapp_number:num}:{})});
   actors[name]=await login("users",username);
 }
 const {admin,manager,legacy,editor,other,sales}=actors;
 const client=await make("clients",{brand_name:"Fixture brand",status:"active",engagement_type:"project",
   account_owner:legacy.record.id,assigned_team:[legacy.record.id,editor.record.id]});
 const postType=expect(await api(coll("post_types"),su),200).items[0].id;
 const post=await make("content_items",{client:client.id,post_type:postType,stage:"final_review",assignee:editor.record.id});
 const review=async version=>make("client_post_reviews",{content_item:post.id,version,token_hash:String(version).padStart(64,"0"),
   snapshot:JSON.stringify({client:client.id,assets:[]}),decision:JSON.stringify({decision:"approved",comments:[{text:"private fixture feedback"}]}),
   created_at:new Date().toISOString(),expires_at:new Date(Date.now()+86400000).toISOString(),created_by:legacy.record.id});
 const existing=await review(1);
 await stop();
 await cp(join("pb_migrations",migration),join(migrations,migration));
 const upgrade=spawnSync(bin,["migrate","up",...args],{encoding:"utf8"});
 assert.equal(upgrade.status,0,upgrade.stdout||upgrade.stderr);
 assert.match(upgrade.stdout,/Applied 1752300037_review_whatsapp_preference/);
 await start(legacy.record.id);

 const pref=(actor,target,body)=>api("/api/orbit/team/"+target.record.id+"/review-whatsapp",actor?.token,body===undefined?"GET":"POST",body);
 const enqueue=(entry,target)=>api("/api/orbit/__fixture/whatsapp",su,"POST",{enqueue:{review_id:entry.id,user_id:target.record.id,decision:"approved",
   version:entry.version,link:"/content/"+post.id+"/review#version-"+entry.version}});
 const dispatch=()=>api("/api/orbit/__fixture/whatsapp",su,"POST",{});
 const queue=async entry=>expect(await api(coll("review_wubble_queue")+"?filter="+encodeURIComponent('review = "'+entry.id+'"'),su),200).items;
 const old=expect(await pref(legacy,legacy),200);
 assert.equal(old.preference,"unset");assert.equal(old.legacy_opt_in,true);
 assert(!JSON.stringify(old).includes("fixture-wubble-key"));
 expect(await pref(editor,other),403);
 expect(await pref(editor,legacy,{preference:"off"}),403);
 expect(await pref(sales,sales),403);
 expect(await pref(null,editor),401);
 expect(await pref(admin,sales),404);
 expect(await pref(admin,admin,{preference:"on",consent:true}),400);
 expect(await pref(manager,editor,{preference:"on"}),400);
 expect(await pref(editor,editor,{preference:"on",consent:"true"}),400);
 assert.equal(expect(await pref(manager,editor,{preference:"on",consent:true}),200).consent_matches_number,true);
 assert.equal(expect(await pref(other,other,{preference:"on",consent:true}),200).preference,"on");

 const publicRow=expect(await api(coll("users",editor.record.id),other.token),200);
 assert(!("review_whatsapp_alerts" in publicRow) && !("review_whatsapp_phone_hash" in publicRow));
 const bypass=await api(coll("users",editor.record.id),admin.token,"PATCH",{review_whatsapp_alerts:"off",review_whatsapp_phone_hash:""});
 assert([200,400].includes(bypass.code));
 assert.equal(expect(await pref(editor,editor),200).preference,"on");

 assert.equal(expect(await enqueue(existing,legacy),200).queued,true);
 assert.equal(expect(await enqueue(existing,editor),200).queued,true);
 assert.equal(expect(await enqueue(existing,other),200).queued,false);
 assert.equal(expect(await pref(legacy,legacy,{preference:"off"}),200).legacy_opt_in,false);
 const pending=await queue(existing);
 assert.equal(pending.find(row=>row.recipient===legacy.record.id).result_code,"preference_off");
 assert.equal(pending.find(row=>row.recipient===editor.record.id).state,"queued");
 const sent=expect(await dispatch(),200).sent;
 assert.deepEqual(sent,[{message_type:"template",phone:"+12125550102",template_name:"orbit_review_approved_v2",
   template_params:["Fixture brand","1","https://orbit.example.test/content/"+post.id+"/review#version-1"]}]);
 assert.equal(expect(await dispatch(),200).sent.length,0);

 const queuedBeforeChange=await review(2);
 assert.equal(expect(await enqueue(queuedBeforeChange,editor),200).queued,true);
 expect(await api(coll("users",editor.record.id),admin.token,"PATCH",{whatsapp_number:"+12125550109"}),200);
 assert.equal(expect(await pref(editor,editor),200).consent_matches_number,false);
 assert.equal(expect(await dispatch(),200).sent.length,0);
 const next=await review(3);
 assert.equal(expect(await enqueue(next,legacy),200).queued,false); // explicit off overrides the legacy env
 assert.equal(expect(await enqueue(next,editor),200).queued,false);
 expect(await pref(editor,editor,{preference:"on",consent:true}),200);
 assert.equal(expect(await enqueue(next,editor),200).queued,true);
 const inFlight=(await queue(next))[0];
 expect(await api(coll("review_wubble_queue",inFlight.id),su,"PATCH",{state:"sending",attempted_at:new Date().toISOString()}),200);
 expect(await pref(editor,editor,{preference:"off"}),200);
 assert.equal((await queue(next))[0].state,"sending");

 await stop();
 await start(""); // required global configuration works without the old allowlist
 const withoutLegacy=expect(await pref(editor,editor),200);
 assert.equal(withoutLegacy.transport_configured,true);
 expect(await pref(editor,editor,{preference:"on",consent:true}),200);
 const latest=await review(4);
 assert.equal(expect(await enqueue(latest,editor),200).queued,true);
 assert.equal(expect(await dispatch(),200).sent[0].phone,"+12125550109");
 expect(await api("/api/orbit/archive/posts/"+post.id,admin.token,"POST",{archived:true}),200);
 const archived=await review(5);
 assert.equal(expect(await enqueue(archived,editor),200).queued,false);
 console.log("Review alerts passed staged PocketBase upgrade, self/manager ACL, explicit consent, legacy/off precedence, queued cancellation, exact-number re-consent and mock v2 delivery.");
}finally{
 await stop();
 await rm(scratch,{recursive:true,force:true});
}
