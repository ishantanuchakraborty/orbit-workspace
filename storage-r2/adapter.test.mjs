import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createAdapter } from "./adapter.mjs";

test("adapter is private, isolates tickets by record, and keeps confirmed files immutable", async () => {
  const key = "a".repeat(64);
  const staging = new Map();
  const confirmed = new Map();
  let clock = Date.parse("2026-12-12T00:00:00Z");
  const calls = [];
  const store = {
    async check() { calls.push("check"); },
    async presignUpload(ticket, mime, ttl) { calls.push(["put", ticket, mime, ttl]); return "https://r2.test/staging/" + ticket; },
    async confirm(ticket, mime, placement) {
      calls.push(["confirm", placement]);
      if (confirmed.has(ticket)) return confirmed.get(ticket);
      if (!staging.has(ticket)) return null;
      confirmed.set(ticket, staging.get(ticket));
      return confirmed.get(ticket);
    },
    async download(ticket, name, mime, inline, ttl, placement) {
      calls.push(["get", name, mime, inline, ttl, placement]);
      return "https://r2.test/files/" + ticket;
    },
    async delete(ticket, placement) { calls.push(["delete", placement]); confirmed.delete(ticket); },
  };
  const server = createAdapter({ dbPath: ":memory:", store, apiKey: key, publicOrbitOrigin: "https://orbit.example.com", now: () => clock });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const call = async (method, path, body, token = key) => {
    const res = await fetch(base + path, {
      method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    const scope = "aaaaaaaaaaaaaaa:item:bbbbbbbbbbbbbbb";
    assert.equal((await call("GET", "/api/folders", null, "wrong secret")).status, 401);
    assert.deepEqual((await call("GET", "/api/check")).body, { ok: true });
    assert.deepEqual(calls, ["check"]);
    assert.equal((await call("POST", "/api/files/presign-upload", { name: "Bad.png" })).status, 400);
    assert.equal((await call("POST", "/api/files/presign-upload", { name: "Bad.png", mimeType: "x/html\r\n", scope })).status, 400);
    const { body: folder } = await call("POST", "/api/folders", { name: "Client - December 2026" });
    const { body: sameFolder } = await call("POST", "/api/folders", { name: "Client - December 2026" });
    assert.equal(sameFolder.folder.id, folder.folder.id);
    const placement = "clients/bbbbbbbbbbbbbbb/2026-12/cycles/ccccccccccccccc";
    assert.equal((await call("POST", "/api/files/presign-upload", { name: "Bad.png", scope, placement: "../../elsewhere" })).status, 400);
    const { status: presign, body: upload } = await call("POST", "/api/files/presign-upload", { name: "Slide.png", mimeType: "image/png", scope, placement });
    assert.equal(presign, 200);
    assert.match(upload.r2Key, /^[a-f0-9]{32}$/);
    assert.match(upload.url, /\/staging\//);
    const attach = { r2Key: upload.r2Key, scope, folderId: folder.folder.id };
    assert.equal((await call("POST", "/api/files/confirm", { ...attach, scope: "aaaaaaaaaaaaaaa:item:ccccccccccccccc" })).status, 404);
    assert.equal((await call("POST", "/api/files/confirm", { ...attach, scope: "ddddddddddddddd:item:bbbbbbbbbbbbbbb" })).status, 404);
    assert.equal((await call("POST", "/api/files/confirm", { ...attach, r2Key: "../../another/account" })).status, 404);
    assert.equal((await call("POST", "/api/files/confirm", attach)).status, 400);
    staging.set(upload.r2Key, 350);
    const { body: first, status: attached } = await call("POST", "/api/files/confirm", { ...attach, name: "Renamed.png", placement: "unassigned" });
    assert.deepEqual(calls.at(-1), ["confirm", placement]);
    assert.equal(attached, 200);
    assert.equal(first.file.name, "Slide.png");
    assert.equal(first.file.size, 350);
    staging.set(upload.r2Key, 999); // replaying an old upload URL can't replace the confirmed file
    assert.equal((await call("POST", "/api/files/confirm", attach)).body.file.size, 350);
    assert.equal((await call("GET", "/api/files/" + first.file.id + "/download?inline=1")).status, 200);
    assert.equal((await call("GET", "/api/files/" + upload.r2Key + "/download")).status, 404);
    assert.deepEqual(calls.at(-1), ["get", "Slide.png", "image/png", true, undefined, placement]);
    assert.equal((await call("POST", "/api/shares", { fileId: first.file.id, password: "secret" })).status, 400);
    const share = await call("POST", "/api/shares", { fileId: first.file.id });
    assert.equal(share.status, 200);
    assert.match(share.body.share.url, /^https:\/\/orbit\.example\.com\/api\/orbit\/drive\/r2-share\/[A-Za-z0-9_-]{32}$/);
    const token = share.body.share.url.split("/").at(-1);
    assert.equal((await call("GET", "/api/shares/" + token)).status, 200);
    assert.deepEqual(calls.at(-1), ["get", "Slide.png", "image/png", true, 60, placement]);
    clock += 24 * 3600e3 + 1;
    assert.equal((await call("GET", "/api/shares/" + token)).status, 404);
    const next = await call("POST", "/api/shares", { fileId: first.file.id });
    assert.equal(next.status, 200);
    assert.equal((await call("PATCH", "/api/files/" + first.file.id, { publishedAt: new Date(clock).toISOString() })).status, 200);
    assert.equal((await call("DELETE", "/api/files/" + first.file.id)).status, 200);
    assert.deepEqual(calls.at(-1), ["delete", placement]);
    const legacy = (await call("POST", "/api/files/presign-upload", { name: "Old.png", mimeType: "image/png", scope })).body;
    staging.set(legacy.r2Key, 1);
    const legacyFile = (await call("POST", "/api/files/confirm", { r2Key: legacy.r2Key, scope })).body.file;
    assert.equal((await call("GET", "/api/files/" + legacyFile.id + "/download")).status, 200);
    assert.deepEqual(calls.at(-1), ["get", "Old.png", "image/png", false, undefined, null]);
    assert.equal((await call("GET", "/api/shares/" + next.body.share.url.split("/").at(-1))).status, 404);
    assert.equal((await call("GET", "/api/files/" + first.file.id + "/download")).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
