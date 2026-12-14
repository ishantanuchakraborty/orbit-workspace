import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source=readFileSync(new URL("../pb_hooks/orbit_drive.js",import.meta.url),"utf8");
test("Production R2 is isolated from Aquilyn Drive and disabled without complete storage config",()=>{
 const env={}, calls=[], module={exports:{}};
 class Api extends Error {constructor(status,message){super(message);this.status=status;}}
 let status=200, data={url:"https://"+"0".repeat(32)+".r2.cloudflarestorage.com/bucket/file"};
 new Function("module","$os","$http","BadRequestError","NotFoundError","ApiError",source)(module,
  {getenv:(key)=>env[key]},
  {send:(opts)=>{calls.push(opts);return {statusCode:status,json:data};}},Error,Error,Api);
 const drive=module.exports;
 assert.equal(drive.productionStorageReady(),false);
 env.DRIVE_API_KEY="aquilyn-test-key";
 assert.equal(drive.driveConfigured(),true);
 assert.equal(drive.productionStorageReady(),false);
 assert.throws(()=>drive.productionPresign("scope","placement","name","video/mp4",8),/configured private R2/);
 assert.deepEqual(calls,[]);
 env.PRODUCTION_R2_ADAPTER_URL="http://private-shoot-r2:8080";
 assert.equal(drive.productionStorageReady(),false);
 env.PRODUCTION_R2_ADAPTER_KEY="a".repeat(40);
 assert.equal(drive.productionStorageReady(),true);
 drive.productionPresign("scope","placement","name","video/mp4",8);
 assert.equal(calls.at(-1).url,"http://private-shoot-r2:8080/api/shoots/start");
 assert.equal(calls.at(-1).headers.Authorization,"Bearer "+env.PRODUCTION_R2_ADAPTER_KEY);
 drive.listFolders();
 assert.equal(calls.at(-1).url,"https://drive.aquilyn.in/api/folders");
 assert.equal(calls.at(-1).headers.Authorization,"Bearer aquilyn-test-key");
 status=410;data={error:"Expired fixture"};
 assert.throws(()=>drive.productionMultipart("status","scope","ticket"),{status:410});
 status=200;
 env.PRODUCTION_R2_ADAPTER_URL="https://invalid@fixture.test";
 assert.equal(drive.productionStorageReady(),false);
 delete env.PRODUCTION_R2_ADAPTER_URL;delete env.PRODUCTION_R2_ADAPTER_KEY;
 env.DRIVE_PROVIDER="cloudflare_r2";env.DRIVE_API_URL="http://default-r2:8080";
 assert.equal(drive.productionStorageReady(),true);
 drive.productionMultipart("status","scope","ticket");
 assert.equal(calls.at(-1).url,"http://default-r2:8080/api/shoots/status");
});
