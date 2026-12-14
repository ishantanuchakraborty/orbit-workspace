import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

const hook=(name)=>readFileSync(new URL("../pb_hooks/"+name,import.meta.url),"utf8");
const env={PRODUCTION_R2_ADAPTER_URL:"http://private-adapter:8080",PRODUCTION_R2_ADAPTER_KEY:"a".repeat(40)};
class ApiError extends Error { constructor(code,message){super(message);this.code=code;} }
function driveFixture(variables,replies){
 const requests=[], module={exports:{}};
 vm.runInNewContext(hook("orbit_drive.js"),{module,$os:{getenv:n=>variables[n]},$http:{send(req){requests.push(req);return replies.shift()}},ApiError, BadRequestError:Error});
 return {...module.exports,requests};
}
test("Drive indexing is opt-in and a half-configured bridge fails closed",()=>{
 const legacy=driveFixture({...env},[]);
 assert.equal(legacy.productionStorageReady(),true);
 legacy.productionIndexInDrive({size:100});
 assert.equal(legacy.requests.length,0);
 for(const bad of [
  {PRODUCTION_DRIVE_INDEX_REQUIRED:"true"},
  {PRODUCTION_DRIVE_INDEX_URL:"http://drive.example.com",PRODUCTION_DRIVE_INDEX_KEY:"b".repeat(40)},
  {PRODUCTION_DRIVE_INDEX_URL:"https://drive.example.com?next=x",PRODUCTION_DRIVE_INDEX_KEY:"b".repeat(40)},
 ]){
  const broken=driveFixture({...env,...bad},[]);
  assert.equal(broken.productionStorageReady(),false);
  assert.throws(()=>broken.productionPresign("scope","placement","clip.mov","video/quicktime",100));
  assert.equal(broken.requests.length,0);
 }
});
test("the bridge accepts only a matching storage acknowledgement",()=>{
 const config={...env,PRODUCTION_DRIVE_INDEX_URL:"https://drive.example.com",PRODUCTION_DRIVE_INDEX_KEY:"b".repeat(40)};
 const bridge=driveFixture(config,[{statusCode:409,json:{}},{statusCode:200,json:{id:"fixture_12345",size:99}},{statusCode:200,json:{id:"fixture_12345",size:100}}]);
 const file={size:100};
 assert.equal(bridge.productionStorageReady(),true);
 assert.throws(()=>bridge.productionIndexInDrive(file),/Could not file/);
 assert.throws(()=>bridge.productionIndexInDrive(file),/Could not file/);
 assert.doesNotThrow(()=>bridge.productionIndexInDrive(file));
 assert.equal(bridge.requests[0].url,"https://drive.example.com/api/integrations/orbit-shoots/index-file");
 assert.equal(bridge.requests[0].headers.Authorization,"Bearer "+"b".repeat(40));
});
test("a completed R2 upload remains retryable until Drive files it",()=>{
 const module={exports:{}},ticket="c".repeat(32), state={file:"",name:"clip.mov",size:100}, trace=[];
 const row={id:"b".repeat(15),getString:n=>({client:"a".repeat(15),title:"Shoot"}[n]||"")};
 const upload={id:"f".repeat(15),getString:n=>state[n]||"",getInt:n=>state[n],set:(k,v)=>{state[k]=v}};
 const client={id:"a".repeat(15),getString:()=> "Client"};
 let fails=true;
 const apis={
  productionMultipart:()=>{trace.push("r2");return {file:{id:"r2_"+ticket,size:100}}},
  productionIndexInDrive:(record)=>{trace.push("drive");assert.equal(record.uploadTicket,ticket);if(fails)throw Error("Drive unavailable")}
 };
 vm.runInNewContext(hook("orbit_production.js")+';grant=globalGrant;ticketFor=globalTicket;get=globalGet;',{
  module, __hooks:"/fake", require:()=>apis,globalGrant:()=>({row,scope:"fixture"}),globalTicket:()=>upload,globalGet:()=>client
 });
 const app={runInTransaction:(f)=>f({save:()=>trace.push("save")})};
 assert.throws(()=>module.exports.confirm(app,"token",ticket),/Drive unavailable/);
 assert.equal(state.file,"");
 fails=false;
 assert.doesNotThrow(()=>module.exports.confirm(app,"token",ticket));
 assert.equal(state.file,"r2_"+ticket);
 assert.deepEqual(trace,["r2","drive","r2","drive","save"]);
});

test("shoots choose the existing Aquilyn Drive API key without new adapter envs",()=>{
 const config={DRIVE_API_URL:"https://drive.example.com",DRIVE_API_KEY:"aqd_existing_connection"};
 const id="d".repeat(32), scope="a".repeat(15)+":shoot:"+"c".repeat(15);
 const o=driveFixture(config,[{statusCode:200,json:{r2Key:id,partSize:33554432}},{statusCode:200,json:{ready:true,parts:[],partSize:33554432}},{statusCode:410,json:{error:"expired"}}]);
 assert.equal(o.productionStorageReady(),true);
 assert.equal(o.productionPresign(scope,"unused","clip.mov","video/quicktime",100,{client:"b".repeat(15),clientName:"Client",shoot:"c".repeat(15),shootTitle:"Shoot"}).r2Key,"aqs_"+id);
 assert.equal(o.requests[0].url,"https://drive.example.com/api/integrations/orbit-shoots/multipart/start");
 assert.equal(o.requests[0].headers.Authorization,"Bearer aqd_existing_connection");
 assert.equal(o.productionMultipart("status",scope,"aqs_"+id).ready,true);
 assert.equal(JSON.parse(o.requests[1].body).ticket,id);
 assert.throws(()=>o.productionMultipart("status",scope,"aqs_"+id),e=>e.code===410);
});
test("a native Drive completion does not call the old indexing bridge",()=>{
 const module={exports:{}},id="d".repeat(32), ticket="aqs_"+id, state={file:"",name:"clip.mov",size:100};
 const row={id:"b".repeat(15),getString:n=>({client:"a".repeat(15),title:"Shoot"}[n]||"")};
 const upload={id:"e".repeat(15),getString:n=>state[n]||"",getInt:n=>state[n],set:(k,v)=>{state[k]=v}};
 const apis={productionMultipart:()=>({file:{id:"aqshoot_"+id,size:100}}),productionIndexInDrive:()=>assert.fail("old bridge called")};
 vm.runInNewContext(hook("orbit_production.js")+';grant=globalGrant;ticketFor=globalTicket;',{
  module,__hooks:"/fake",require:()=>apis,globalGrant:()=>({row,scope:"fixture"}),globalTicket:()=>upload
 });
 assert.equal(module.exports.confirm({runInTransaction:(f)=>f({save:()=>{}})},"token",ticket).file.id,upload.id);
 assert.equal(state.file,"aqshoot_"+id);
});
