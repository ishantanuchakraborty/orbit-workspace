import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createR2Store } from "./r2.mjs";
import { createAdapter } from "./adapter.mjs";

test("private signed multipart route resumes a multi-GB shoot, verifies sizes, and completes only once",async()=>{
 const partSize=32*1024**2, size=8*1024**3, account="0".repeat(32);
 const bytes=new Map();
 let complete=0, sizeInStore=null, signedRequests=[];
 const store=createR2Store({endpoint:"https://"+account+".r2.cloudflarestorage.com",bucket:"fixture",prefix:"orbit/test",
  accessKeyId:"synthetic-access",secretAccessKey:"synthetic-secret",
  fetchImpl:async(req)=>{
   const u=new URL(req.url), headers=req.headers;
   signedRequests.push([req.method,u.pathname,u.search]);
   assert.match(headers.get("authorization"),/^AWS4-HMAC-SHA256 /);
   if(u.searchParams.has("uploads")) return new Response("<InitiateMultipartUploadResult><UploadId>R2-fixture+/=</UploadId></InitiateMultipartUploadResult>");
   if(req.method==="HEAD")return sizeInStore===null?new Response(null,{status:404}):new Response(null,{headers:{"content-length":String(sizeInStore),etag:'"fixture"'}});
   if(req.method==="GET")return new Response("<ListPartsResult><IsTruncated>false</IsTruncated>"+[...bytes].map(([n,sz])=>"<Part><PartNumber>"+n+"</PartNumber><ETag>&quot;abcd1234&quot;</ETag><Size>"+sz+"</Size></Part>").join("")+"</ListPartsResult>");
   if(req.method==="POST"){
    const xml=await req.text();
    assert.equal([...xml.matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].length,256);
    assert.match(xml,/<ETag>"abcd1234"<\/ETag>/);
    sizeInStore=size;complete++;
    return new Response("<CompleteMultipartUploadResult></CompleteMultipartUploadResult>");
   }
   throw Error("Unexpected provider operation");
  }
 });
 const apiKey="a".repeat(64), server=createAdapter({dbPath:":memory:",store,apiKey});
 server.listen(0,"127.0.0.1");await once(server,"listening");
 const scope="a".repeat(15)+":shoot:"+"b".repeat(15);
 const placement="clients/"+"c".repeat(15)+"/shoots/"+"b".repeat(15);
 const call=async(path,body,key=apiKey)=>{
  const res=await fetch("http://127.0.0.1:"+server.address().port+path,{method:body?"POST":"GET",headers:{
   Authorization:"Bearer "+key,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
  return {code:res.status,body:await res.json()};
 };
 try{
  const route="/api/shoots/";
  const data={scope,placement,name:"Long fixture.mov",mime:"video/quicktime",size};
  assert.equal((await call(route+"start",data,"wrong")).code,401);
  assert.equal((await call(route+"start",{...data,size:size+1})).code,400);
  assert.equal((await call(route+"start",{...data,placement:placement.replace(/b/g,"d")})).code,400);
  const start=await call(route+"start",data);
  assert.equal(start.code,200);assert.equal(start.body.partSize,partSize);
  const t={scope,ticket:start.body.r2Key};
  assert.equal((await call(route+"status",{...t,scope:scope.replace(/a/g,"d")})).code,404);
  const signed=await call(route+"part",{...t,part:2});
  const u=new URL(signed.body.url);
  assert.equal(u.pathname,"/fixture/orbit/test/files/"+placement+"/"+t.ticket);
  assert.equal(u.searchParams.get("partNumber"),"2");
  assert.equal(u.searchParams.get("uploadId"),"R2-fixture+/=");
  assert.ok(u.searchParams.get("X-Amz-Signature"));
  assert.equal((await call(route+"part",{...t,part:257})).code,409);
  bytes.set(1,partSize);bytes.set(2,partSize-1);
  assert.deepEqual((await call(route+"status",t)).body.parts,[1]);
  assert.equal((await call(route+"complete",t)).code,409);
  for(let i=2;i<=256;i++)bytes.set(i,partSize);
  const done=await call(route+"complete",t);
  assert.equal(done.code,200,JSON.stringify(done.body));
  assert.equal(done.body.file.size,size);
  assert.equal((await call(route+"complete",t)).body.file.id,done.body.file.id);
  assert.equal((await call(route+"status",t)).body.ready,true);
  assert.equal((await call(route+"part",{...t,part:1})).code,409);
  assert.equal(complete,1);
  assert.ok(signedRequests.length>=7);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
