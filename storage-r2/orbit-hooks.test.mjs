import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const hook = readFileSync(new URL("../pb_hooks/orbit_drive.js", import.meta.url), "utf8");

test("Orbit keeps existing Aquilyn config and binds direct R2 to the current user and post", () => {
  const env = {};
  const calls = [];
  const actor = { id: "aaaaaaaaaaaaaaa", getStringSlice: () => ["designer"] };
  const post = "bbbbbbbbbbbbbbb";
  const id = "r2_" + "d".repeat(32);
  const client = "ccccccccccccccc";
  const cycle = "eeeeeeeeeeeeeee";
  const task = "fffffffffffffff";
  const project = "ggggggggggggggg";
  const itemData = { assignee: actor.id, client, cycle, publish_date: "2027-01-15 00:00:00.000Z" };
  const cycleData = { client, start_date: "2026-12-15 00:00:00.000Z" };
  const record = (data) => ({ getString: (field) => data[field] || "" });
  const records = {
    content_items: { [post]: record(itemData) },
    cycles: { [cycle]: record(cycleData) },
    project_tasks: { [task]: record({ assignee: actor.id, project }) },
    projects: { [project]: record({ client }) },
  };
  const db = [];
  class Record {
    constructor() { this.id = "asset" + db.length; this.data = {}; }
    set(key, value) { this.data[key] = value; }
    getString(key) { return this.data[key] ?? ""; }
  }
  const app = {
    findRecordById: (collection, id) => {
      if (records[collection]?.[id]) return records[collection][id];
      throw Error("Missing record");
    },
    findRecordsByFilter: (_, __, ___, ____, _____, args) => db.filter((a) => a.getString("drive_file_id") === args.file),
    findCollectionByNameOrId: (name) => name,
    runInTransaction: (fn) => fn(app),
    save: (record) => db.push(record),
  };
  const build = new Function("module", "$os", "$http", "Record", "BadRequestError", "ForbiddenError", "NotFoundError", hook);
  const mod = { exports: {} };
  build(mod, { getenv: (name) => env[name] }, { send: (params) => {
    calls.push(params);
    return { statusCode: 200, json: { file: { id, name: "Slide.png", mimeType: "image/png", size: 42 } } };
  } }, Record, Error, Error, Error);
  const drive = mod.exports;
  assert.equal(drive.driveConfigured(), false);
  env.DRIVE_API_KEY = "fake-aquilyn";
  assert.equal(drive.driveConfigured(), true);
  drive.presignUpload(app, actor, { content_item: post, name: "Slide.png", mimeType: "image/png" });
  assert.equal(calls.at(-1).url, "https://drive.aquilyn.in/api/files/presign-upload");
  assert.equal(JSON.parse(calls.at(-1).body).scope, undefined);
  env.DRIVE_PROVIDER = "disabled";
  assert.equal(drive.driveConfigured(), false);
  env.DRIVE_PROVIDER = "cloudflare_r2";
  assert.equal(drive.driveConfigured(), false);
  env.DRIVE_API_URL = "http://r2-private-adapter:8080";
  assert.equal(drive.driveConfigured(), true);
  drive.presignUpload(app, actor, { content_item: post, name: "Slide.png", mimeType: "image/png", scope: "wrong", placement: "unassigned" });
  assert.equal(JSON.parse(calls.at(-1).body).scope, actor.id + ":item:" + post);
  assert.equal(JSON.parse(calls.at(-1).body).placement, "clients/" + client + "/2026-12/cycles/" + cycle);
  cycleData.client = "zzzzzzzzzzzzzzz";
  drive.presignUpload(app, actor, { content_item: post, name: "Other.png" });
  assert.equal(JSON.parse(calls.at(-1).body).placement, "clients/" + client + "/2027-01");
  drive.presignUpload(app, actor, { project_task: task, name: "Proof.png", client: "zzzzzzzzzzzzzzz" });
  assert.equal(JSON.parse(calls.at(-1).body).placement, "clients/" + client + "/projects/" + project);
  assert.match(calls.at(-1).url, /^http:\/\/r2-private-adapter:8080\//);
  assert.deepEqual(drive.folderOptions(app, actor, { content_item: post }).folders, []);
  const first = drive.confirmUpload(app, actor, { content_item: post, r2Key: "signed-test-ticket", folderId: "untrusted" });
  const retry = drive.confirmUpload(app, actor, { content_item: post, r2Key: "signed-test-ticket" });
  assert.equal(retry.asset.id, first.asset.id);
  assert.equal(db.length, 1);
  const confirmations = calls.filter((call) => call.url.endsWith("/api/files/confirm"));
  assert.equal(confirmations.length, 2);
  for (const confirmation of confirmations) {
    assert.notEqual(JSON.parse(confirmation.body).folderId, "untrusted");
    assert.equal(JSON.parse(confirmation.body).scope, actor.id + ":item:" + post);
  }
});
