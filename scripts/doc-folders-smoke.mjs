// Local fixture: seed documents on released migrations, then apply Docs folders
// to that same data directory. No live application or storage is contacted.
import assert from "node:assert/strict";
import { once } from "node:events";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const dir = await mkdtemp(join(tmpdir(), "orbit-doc-folders-"));
const migrations = join(dir, "migrations");
const folderMigration = "1752300034_doc_folders.js";
const binary = process.env.POCKETBASE_BIN || "./pocketbase";
const origin = "http://127.0.0.1:" + (process.env.ORBIT_SMOKE_PORT || "4618");
const email = "doc-folders-fixture@example.test";
const password = "DocFilingFixture123!";
const apiArgs = ["--dir", join(dir, "data"), "--migrationsDir", migrations, "--hooksDir", join(process.cwd(), "pb_hooks")];
const coll = (name, id = "") => "/api/collections/" + name + "/records" + (id ? "/" + id : "");
const status = (reply, code) => { assert.equal(reply.code, code, JSON.stringify(reply)); return reply.result; };
const req = async (path, token, method = "GET", body) => {
  const res = await fetch(origin + path, { method, headers:{ "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { code: res.status, result: await res.json().catch(() => null) };
};

let server;
async function stop() {
  if (server && server.exitCode === null) { server.kill(); await once(server, "exit"); }
}
async function serve() {
  server = spawn(binary, ["serve", "--http=" + origin.slice(7), ...apiArgs], {
    env:{ ...process.env, DRIVE_PROVIDER:"disabled", DRIVE_API_KEY:"", WUBBLE_WEBHOOK_URL:"", WUBBLE_API_KEY:"", KITECRM_LEADS_WEBHOOK_URL:"", KITECRM_API_KEY:"" },
    stdio:["ignore","ignore","inherit"],
  });
  for (let i = 0; i < 90; i++) {
    try { if ((await req("/api/health")).code === 200) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Local PocketBase did not start");
}
const auth = async (collection, identity) => status(await req("/api/collections/" + collection + "/auth-with-password", "", "POST", {identity,password}), 200);

try {
  await cp("pb_migrations", migrations, { recursive: true, filter: src => !src.endsWith(folderMigration) });
  assert(!(await readdir(migrations)).includes(folderMigration));
  const setup = spawnSync(binary, ["superuser", "upsert", email, password, ...apiArgs], { encoding: "utf8" });
  assert.equal(setup.status, 0, setup.stdout || setup.stderr);
  await serve();
  const su = (await auth("_superusers", email)).token;
  const make = async (name, data, tok = su) => status(await req(coll(name),tok,"POST",data), 200);
  const actors = {};
  for (const [user, roles] of Object.entries({manager:["manager"], writer:["copywriter"], outsider:["designer"], sales:["crm"]})) {
    const username = "folder_fixture_" + user;
    await make("users", {username,full_name:"Fixture "+user,password,passwordConfirm:password,roles,active:true});
    actors[user] = await auth("users",username);
  }
  const {manager,writer,outsider,sales} = actors;
  const a = await make("clients",{brand_name:"Fixture Alpha",engagement_type:"project",status:"active",assigned_team:[writer.record.id]});
  const b = await make("clients",{brand_name:"Fixture Beta",engagement_type:"project",status:"active",assigned_team:[outsider.record.id]});
  const legacy = await make("docs",{title:"Existing brand document",content:"<p>Original content</p>",category:"brand",owner:writer.record.id,client:a.id,
    visibility:"private",tags:["Brand/Guidelines"],published:true,shared_with:[outsider.record.id]},writer.token);
  const locked = await make("docs",{title:"Private doc fixture",category:"sop",owner:writer.record.id,client:a.id,visibility:"private"},writer.token);

  await stop();
  await cp(join("pb_migrations", folderMigration),join(migrations,folderMigration));
  const upgrade = spawnSync(binary, ["migrate", "up", ...apiArgs], { encoding:"utf8" });
  assert.equal(upgrade.status,0,upgrade.stdout || upgrade.stderr);
  assert.match(upgrade.stdout,new RegExp("Applied " + folderMigration.replace(".", "\\.")));
  await serve();

  const legacyRead = status(await req(coll("docs",legacy.id),writer.token),200);
  assert.equal(legacyRead.client,a.id); assert.equal(legacyRead.folder,"");
  assert.deepEqual(legacyRead.tags,["Brand/Guidelines"]); assert.equal(legacyRead.content,legacy.content);
  assert.equal(legacyRead.published,true); assert.deepEqual(legacyRead.shared_with,[outsider.record.id]);

  const alphaFolder = await make("doc_folders", { client:a.id, name:" Brand   guides " },manager.token);
  const betaFolder = await make("doc_folders", { client:b.id, name:"Brand guides" },manager.token);
  const workspace = await make("doc_folders", { name:"Agency templates" },manager.token);
  assert.equal(alphaFolder.name,"Brand guides");
  const duplicate = await req(coll("doc_folders"),manager.token,"POST",{client:a.id,name:"brand guides"});
  status(duplicate,400);
  assert.match(duplicate.result.message,/already exists/i);
  status(await req(coll("doc_folders"),manager.token,"POST",{client:a.id,name:"Bad/Folder"}),400);
  status(await req(coll("doc_folders"),writer.token,"POST",{client:a.id,name:"Cannot create"}),400);
  status(await req(coll("doc_folders",alphaFolder.id),manager.token,"PATCH",{client:b.id}),400);

  const list = async token => status(await req(coll("doc_folders"),token),200).items.map(x=>x.id);
  assert.deepEqual(new Set(await list(writer.token)),new Set([alphaFolder.id,workspace.id]));
  assert.deepEqual(new Set(await list(outsider.token)),new Set([betaFolder.id,workspace.id]));
  assert.equal((await list(sales.token)).length,0);
  status(await req(coll("doc_folders",alphaFolder.id),outsider.token),404);
  status(await req(coll("doc_folders",alphaFolder.id),""),404);
  const placed = status(await req(coll("docs",legacy.id) + "?expand=folder",writer.token,"PATCH",{client:a.id,folder:alphaFolder.id}),200);
  assert.equal(placed.folder,alphaFolder.id);
  assert.equal(placed.expand.folder.name,"Brand guides");
  assert.equal(placed.content,legacyRead.content);
  assert.deepEqual(placed.tags,legacyRead.tags);
  assert.deepEqual(placed.shared_with,legacyRead.shared_with);
  assert.equal(placed.published,true);
  assert.equal(placed.visibility,"private");
  const outsideRead = status(await req(coll("docs",legacy.id) + "?expand=folder",outsider.token),200);
  assert(!outsideRead.expand?.folder);
  const publicRead = status(await req(coll("docs",legacy.id) + "?expand=folder",""),200);
  assert(!publicRead.expand?.folder);
  status(await req(coll("docs",locked.id),outsider.token),404);
  status(await req(coll("docs",legacy.id),outsider.token,"PATCH",{folder:null}),404);
  status(await req(coll("docs",legacy.id),writer.token,"PATCH",{client:a.id,folder:betaFolder.id}),400);
  status(await req(coll("docs",legacy.id),writer.token,"PATCH",{client:b.id,folder:betaFolder.id}),403);
  status(await req(coll("docs",legacy.id),manager.token,"PATCH",{client:b.id,folder:alphaFolder.id}),400);
  status(await req(coll("docs",legacy.id),manager.token,"PATCH",{client:b.id,folder:betaFolder.id}),200);
  // Old sharing still grants editing the author's text after they lose filing access.
  status(await req(coll("docs",legacy.id),writer.token,"PATCH",{content:"<p>Author edit after move</p>"}),200);
  status(await req(coll("docs",legacy.id),writer.token,"PATCH",{client:null,folder:null}),403);
  status(await req(coll("doc_folders",betaFolder.id),manager.token,"PATCH",{name:"Approved brand"}),200);
  const back = status(await req(coll("docs",legacy.id),manager.token,"PATCH",{client:null,folder:workspace.id}),200);
  assert.equal(back.client,""); assert.equal(back.folder,workspace.id); assert.equal(back.id,legacy.id);
  console.log("Docs real PocketBase smoke passed: staged legacy upgrade, no lost content/tags/shares, client-scoped folders and authorised moves, existing public access intact.");
} finally {
  await stop();
  await rm(dir,{recursive:true,force:true});
}
