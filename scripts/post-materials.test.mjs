import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const hook = readFileSync(new URL("../pb_hooks/orbit_drive.js", import.meta.url), "utf8");

function fixture() {
  const collections = { content_items: new Map(), clients: new Map(), drive_assets: new Map(), post_materials: new Map() };
  const calls = [];
  const admin = { id: "aaaaaaaaaaaaaaa", getStringSlice: () => ["admin"] };
  const uploader = { id: "bbbbbbbbbbbbbbb", getStringSlice: () => ["designer"] };
  const nonMember = { id: "ccccccccccccccc", getStringSlice: () => ["designer"] };
  const crm = { id: uploader.id, getStringSlice: () => ["crm"] };
  const copy = { id: "ggggggggggggggg", getStringSlice: () => ["copywriter"] };
  const post = "ddddddddddddddd", altPost = "eeeeeeeeeeeeeee", client = "fffffffffffffff";
  let sequence = 0;
  class Record {
    constructor(collection) { this.collection = collection; this.id = String(++sequence).padStart(15, "0"); this.data = { created: new Date().toISOString() }; }
    set(key, value) { this.data[key] = value; }
    getString(key) { return this.data[key] ?? ""; }
    getStringSlice(key) { return this.data[key] ?? []; }
  }
  const add = (collection, id, values) => {
    const rec = new Record(collection);
    rec.id = id;
    Object.assign(rec.data, values);
    collections[collection].set(id, rec);
  };
  add("clients", client, { assigned_team: [uploader.id, copy.id], brand_name: "Fixture" });
  add("content_items", post, { client, assignee: uploader.id });
  add("content_items", altPost, { client, assignee: uploader.id });
  const app = {
    findRecordById: (collection, id) => {
      const record = collections[collection]?.get(id);
      if (!record) throw Error("Missing record");
      return record;
    },
    findRecordsByFilter: (name, filter, _sort, _limit, _offset, params) => [...collections[name].values()]
      .filter((r) => filter.includes("upload_key") ? r.getString("upload_key") === params.key : true),
    findCollectionByNameOrId: (name) => name,
    save: (rec) => collections[rec.collection].set(rec.id, rec),
    delete: (rec) => collections[rec.collection].delete(rec.id),
  };
  const env = { DRIVE_PROVIDER: "cloudflare_r2", DRIVE_API_URL: "http://test-adapter", DRIVE_API_KEY: "fixture" };
  let rawIndex = 0;
  const http = { send: (request) => {
    calls.push(request);
    const result = request.url.endsWith("presign-upload")
      ? { r2Key: "provider-key-" + ++rawIndex, url: "https://example.test/upload" }
      : request.url.endsWith("confirm") ? { file: { id: "r2_" + "f".repeat(32), size: 7 } }
      : request.url.endsWith("download") ? { url: "https://example.test/download" }
      : request.url.endsWith("/api/folders") ? { folders: [{ id: "raw-folder", name: "Fixture - Raw materials" }] } : {};
    return { statusCode: 200, json: result };
  } };
  const mod = { exports: {} };
  new Function("module", "$os", "$http", "Record", "BadRequestError", "ForbiddenError", "NotFoundError", hook)(
    mod, { getenv: (name) => env[name] }, http, Record, Error, Error, Error,
  );
  return { drive: mod.exports, app, admin, uploader, nonMember, crm, copy, post, altPost, calls, collections, env };
}

test("a material upload uses the real post and its owner; final confirmation cannot claim its ticket", () => {
  const { drive, app, admin, uploader, nonMember, crm, copy, post, altPost, calls, collections } = fixture();
  for (const actor of [nonMember, crm, copy]) assert.throws(() => drive.presignMaterial(app, actor, post, { name: "Raw.mp4" }), /permission|access/i);
  assert.equal(calls.length, 0);
  const first = drive.presignMaterial(app, uploader, post, { name: "Raw.mp4", mimeType: "video/mp4" });
  const second = drive.presignMaterial(app, uploader, post, { name: "Source.jpg", mimeType: "image/jpeg" });
  assert.notEqual(first.ticket, second.ticket);
  assert.deepEqual(Object.keys(first).sort(), ["ticket", "url"]);
  assert.equal(JSON.parse(calls[0].body).scope, uploader.id + ":item:" + post);
  assert.throws(() => drive.confirmMaterial(app, uploader, altPost, first.ticket), /not found/i);
  assert.throws(() => drive.confirmMaterial(app, admin, post, first.ticket), /not found/i);
  assert.throws(() => drive.downloadMaterial(app, uploader, post, first.ticket), /not found/i);
  assert.throws(() => drive.confirmUpload(app, uploader, { content_item: post, r2Key: "provider-key-1" }), /Raw materials/);
  assert.equal(drive.confirmMaterial(app, uploader, post, first.ticket).id, first.ticket);
  assert.equal(drive.confirmMaterial(app, uploader, post, first.ticket).id, first.ticket);
  assert.equal(calls.filter(c => c.url.endsWith("/confirm")).length, 1);
  assert.equal(JSON.parse(calls.at(-1).body).r2Key, "provider-key-1");
  assert.equal(collections.drive_assets.size, 0);
  assert.equal(collections.post_materials.get(first.ticket).getString("kind"), "file");
  assert.equal(drive.downloadMaterial(app, copy, post, first.ticket).url, "https://example.test/download");
  assert.throws(() => drive.downloadMaterial(app, nonMember, post, first.ticket), /access/i);
  assert.throws(() => drive.downloadUrl(app, uploader, first.ticket, true), /Asset not found/);
  assert.throws(() => drive.createShare(app, uploader, { asset: first.ticket }), /Asset not found/);
});

test("private links do not call the storage provider; only managers and the uploader can remove", () => {
  const { drive, app, admin, uploader, nonMember, copy, post, calls, collections } = fixture();
  for (const url of ["javascript:alert(1)", "http://example.com", "https://user@example.com", "https://example.com\\fake"]) {
    assert.throws(() => drive.addMaterialLink(app, uploader, post, { name: "Link", url }), /HTTPS/);
  }
  const item = drive.addMaterialLink(app, uploader, post, { name: "Shoot reference", url: "https://example.com/reference" });
  assert.equal(collections.post_materials.get(item.id).getString("kind"), "link");
  assert.throws(() => drive.deleteMaterial(app, nonMember, post, item.id), /access/i);
  assert.throws(() => drive.deleteMaterial(app, copy, post, item.id), /permission/i);
  assert.equal(drive.deleteMaterial(app, admin, post, item.id).ok, true);
  assert.equal(calls.length, 0);
});

test("Aquilyn uploads use a raw materials folder and cannot be confirmed as a final post asset", () => {
  const { drive, app, uploader, post, calls, env } = fixture();
  env.DRIVE_PROVIDER = "aquilyn_drive";
  const { ticket } = drive.presignMaterial(app, uploader, post, { name: "shoot.mov", mimeType: "video/quicktime" });
  assert.throws(() => drive.confirmUpload(app, uploader, { content_item: post, r2Key: "provider-key-1" }), /Raw materials/);
  drive.confirmMaterial(app, uploader, post, ticket);
  const payload = JSON.parse(calls.at(-1).body);
  assert.equal(payload.folderId, "raw-folder");
  assert.equal(payload.scope, undefined);
});

