import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const hook = readFileSync(new URL("../pb_hooks/orbit_drive.js", import.meta.url), "utf8");
const account = "0123456789abcdef0123456789abcdef";
const signature = "f".repeat(64);
const signed = "?response-content-type=video%2Fmp4&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-SignedHeaders=host&X-Amz-Signature=" + signature;
const virtual = "https://aquilyn-drive." + account + ".r2.cloudflarestorage.com/fixture/Example%20reel.mp4" + signed;
const pathStyle = "https://" + account + ".r2.cloudflarestorage.com/aquilyn-drive/fixture/reel.mp4" + signed;

function fixture() {
  let url = virtual;
  const calls = [];
  const env = { DRIVE_API_KEY: "fixture-key" };
  const mod = { exports: {} };
  new Function("module", "$os", "$http", "NotFoundError", "BadRequestError", hook)(mod,
    { getenv: (key) => env[key] }, { send: (request) => {
      calls.push(request);
      return { statusCode: 200, json: { url } };
    } }, Error, Error);
  return { signer: mod.exports.reviewPreviewUrl, calls, env, setUrl: (value) => { url = value; } };
}

test("Aquilyn legacy provider preserves a signed virtual-hosted R2 Reel URL", () => {
  const { signer, calls, setUrl } = fixture();
  assert.equal(signer("fixture-cuid"), virtual);
  assert.match(calls[0].url, /^https:\/\/drive\.aquilyn\.in\/api\/files\/fixture-cuid\/download\?inline=1&ttl=60$/);
  setUrl(pathStyle);
  assert.equal(signer("fixture-cuid"), pathStyle);
  setUrl("https://drive.aquilyn.in/approved-preview/fixture");
  assert.equal(signer("fixture-cuid"), "https://drive.aquilyn.in/approved-preview/fixture");
});
test("review preview rejects unsafe or unrelated destinations and preserves direct R2 policy", () => {
  const { signer, calls, setUrl, env } = fixture();
  for (const url of [
    virtual.replace("https:", "http:"),
    virtual.replace(".com/", ".com.example.net/"),
    virtual.replace(".com/", ".com@evil.test/"),
    virtual.replace(".com/", ".com\\@evil.test/"),
    virtual.replace(".com/", ".com:443/"),
    virtual.replace("/fixture/", "/\r\nfixture/"),
    virtual + "#fragment",
    virtual.split("?")[0],
    virtual.replace(signature, "not-a-signature"),
    "https://public.r2.dev/reel.mp4" + signed,
    "https://random.example.net/reel.mp4" + signed,
  ]) {
    setUrl(url);
    assert.throws(() => signer("fixture-cuid"), /Preview unavailable/);
  }
  const requests = calls.length;
  assert.throws(() => signer("../other-file"), /Preview unavailable/);
  assert.equal(calls.length, requests);
  env.DRIVE_PROVIDER = "cloudflare_r2";
  env.DRIVE_API_URL = "http://private-adapter:8080";
  setUrl(virtual);
  assert.throws(() => signer("r2_fixture"), /Preview unavailable/);
  setUrl(pathStyle);
  assert.equal(signer("r2_fixture"), pathStyle);
});
