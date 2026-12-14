import assert from "node:assert/strict";
import { test } from "node:test";
import { createR2Store } from "./r2.mjs";
test("signs only scoped staging writes and final-object reads, and promotes by conditional copy", async () => {
  const endpoint = "https://00000000000000000000000000000000.r2.cloudflarestorage.com";
  const calls = [];
  const store = createR2Store({
    endpoint, bucket: "test-bucket", prefix: "orbit/test", accessKeyId: "testkey", secretAccessKey: "testsecret",
    fetchImpl: async (req) => {
      calls.push(req);
      const path = new URL(req.url).pathname;
      if (req.method === "HEAD" && path.endsWith("/test-bucket")) return new Response(null);
      if (req.method === "HEAD" && path.includes("/files/")) return new Response(null, { status: 404 });
      if (req.method === "HEAD") return new Response(null, { headers: { "content-length": "350", etag: '"fixture"' } });
      if (req.method === "PUT") return new Response("<CopyObjectResult></CopyObjectResult>");
      return new Response(null, { status: 204 });
    },
  });
  const key = "1".repeat(32);
  const upload = new URL(await store.presignUpload(key, "image/png", 900));
  assert.equal(upload.pathname, "/test-bucket/orbit/test/staging/" + key);
  assert.equal(upload.searchParams.get("X-Amz-SignedHeaders"), "content-type;host");
  assert.equal(upload.searchParams.get("X-Amz-Expires"), "900");
  assert.ok(upload.searchParams.get("X-Amz-Signature"));
  await assert.throws(() => store.presignUpload("../elsewhere", "image/png", 900), /Invalid object identifier/);
  await store.check();
  assert.equal(await store.confirm(key, "image/png"), 350);
  assert.deepEqual(calls.map(x => x.method), ["HEAD", "HEAD", "HEAD", "PUT", "DELETE"]);
  const copy = calls[3];
  assert.equal(new URL(copy.url).pathname, "/test-bucket/orbit/test/files/" + key);
  assert.equal(copy.headers.get("x-amz-copy-source"), "/test-bucket/orbit/test/staging/" + key);
  assert.equal(copy.headers.get("x-amz-copy-source-if-match"), '"fixture"');
  assert.equal(copy.headers.get("cf-copy-destination-if-none-match"), "*");
  const placement = "clients/bbbbbbbbbbbbbbb/2026-12/cycles/ccccccccccccccc";
  const organized = "/test-bucket/orbit/test/files/" + placement + "/" + key;
  assert.equal(await store.confirm(key, "image/png", placement), 350);
  assert.equal(new URL(calls.at(-2).url).pathname, organized);
  assert.equal(new URL(await store.download(key, "Slide.png", "image/png", true, 60, placement)).pathname, organized);
  await store.delete(key, placement);
  assert.equal(new URL(calls.at(-1).url).pathname, organized);
  assert.throws(() => store.download(key, "Slide.png", "image/png", false, 60, "../test"), /Invalid object placement/);
  const inline = new URL(await store.download(key, "Slide.png", "image/png", true));
  assert.equal(inline.pathname, "/test-bucket/orbit/test/files/" + key);
  assert.equal(inline.searchParams.get("response-content-type"), "image/png");
  const fallback = new URL(await store.download(key, "Page.html", "text/html", true, 60));
  assert.equal(fallback.searchParams.get("response-content-type"), "application/octet-stream");
  assert.match(fallback.searchParams.get("response-content-disposition"), /^attachment/);
  assert.equal(fallback.searchParams.get("X-Amz-Expires"), "60");
});
