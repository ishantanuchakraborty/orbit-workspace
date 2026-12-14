import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const root=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const sdk= "a".repeat(32)+".r2.cloudflarestorage.com";
const query="?X-Amz-Signature=fixture";
const good=[
 "https://"+sdk+"/bucket/clip.mp4"+query,
 "https://shoot-media."+sdk+"/clip.mp4"+query,
 "https://shoot-media."+"b".repeat(32)+".eu.r2.cloudflarestorage.com/clip.mp4"+query,
];
const bad=[
 "http://"+sdk+"/bucket/clip.mp4"+query,
 "https://evil.invalid/"+sdk+"/clip.mp4"+query,
 "https://"+sdk+".evil.invalid/clip.mp4"+query,
 "https://"+sdk+"@evil.invalid/clip.mp4"+query,
 "https://"+sdk+":443/clip.mp4"+query,
 "https://not-a-bucket.something."+sdk+"/clip.mp4"+query,
 "https://"+sdk+"/clip.mp4"+query+"#fragment",
 "https://"+sdk+"/clip.mp4"+query+"\\extra",
];

test("crew uploader preserves both R2 hostname layouts and rejects unsafe destinations",async()=>{
 const code=root("frontend/src/lib/production.ts");
 const guard=code.split("\n").find(l=>l.includes('throw new Error("Storage returned an invalid upload URL.")'));
 const pattern=code.split("\n").find(l=>l.startsWith("const safeR2="));
 const check = new Function("url",pattern+"\n"+guard+"\nreturn url;");
 for(const url of good)assert.equal(check(url),url);
 for(const url of [...bad,undefined,{}])assert.throws(()=>check(url),/invalid upload URL/);
});

test("protected crew downloads support either exact R2 host layout for both providers",()=>{
 for(const native of [true,false]){
  const env=native?{DRIVE_API_KEY:"test_existing_drive_key"}:
   {PRODUCTION_R2_ADAPTER_URL:"http://private-adapter:8080",PRODUCTION_R2_ADAPTER_KEY:"x".repeat(32)};
  let url;
  const module={exports:{}};
  vm.runInNewContext(root("pb_hooks/orbit_drive.js"),{module,$os:{getenv:k=>env[k]},
    $http:{send:()=>({statusCode:200,json:{url}})},NotFoundError:Error});
  const verify=()=>module.exports.productionDownload((native?"aqshoot_":"r2_")+"e".repeat(32));
  for(url of good)assert.equal(verify(),url);
  for(url of [...bad,undefined,{}])assert.throws(verify,/Production file unavailable/);
 }
});
