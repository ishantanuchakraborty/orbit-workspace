// Validate the branding route's contract without starting PocketBase.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const hook = await readFile(new URL("../pb_hooks/orbit_branding.pb.js", import.meta.url), "utf8");
function payload(env = {}, host = "127.0.0.1:8090") {
  let output;
  runInNewContext(hook, {
    routerAdd(method, path, handler) {
      assert.equal(method, "GET");
      assert.equal(path, "/api/orbit/branding");
      handler({ request: { host }, json(code, data) {
        assert.equal(code, 200);
        output = JSON.parse(JSON.stringify(data));
        return data;
      } });
    },
    $os: { getenv(key) { return env[key]; } },
  });
  return output;
}

const empty = payload();
assert.equal(empty.workspaceName, "Orbit Workspace");
assert.equal(empty.logoPath, "");
assert(Object.values(empty.letterhead).every((value) => value === ""));
const custom = payload({
  ORBIT_WORKSPACE_NAME: "  Studio North  ",
  ORBIT_WORKSPACE_LOGO_PATH: "/branding/studio.svg",
  ORBIT_LETTERHEAD_LEGAL_NAME: "Studio North Ltd",
  ORBIT_LETTERHEAD_EMAIL: "hello@example.org",
  ORBIT_LETTERHEAD_WEBSITE: "example.org",
  ORBIT_LETTERHEAD_ADDRESS: "Street\nCity",
  DRIVE_API_KEY: "not-public",
});
assert.equal(custom.workspaceName, "Studio North");
assert.equal(custom.logoPath, "/branding/studio.svg");
assert.equal(custom.letterhead.legalName, "Studio North Ltd");
assert.equal(custom.letterhead.email, "hello@example.org");
assert.equal(custom.letterhead.address, "Street City");
assert(!JSON.stringify(custom).includes("not-public"));
for (const url of ["https://outside.example/logo.svg", "//outside.example/logo.svg", "/../logo.svg", "/branding/../logo.svg", "/logo.svg?token=1", "javascript:alert(1)"]) {
  assert.equal(payload({ ORBIT_WORKSPACE_LOGO_PATH: url }).logoPath, "", url);
}
assert.equal(payload({ ORBIT_WORKSPACE_NAME: "X".repeat(120) }).workspaceName.length, 80);
assert.equal(payload({}, "orbit.aquilyn.in").workspaceName, "Orbit Workspace");
assert.equal(payload({}, "orbit.aquilyn.in").letterhead.legalName, "Aquilyn Digital LLP");
assert.equal(payload({}, "orbit.aquilyn.in:443").letterhead.logoPath, "/aquilyn-logo.png");
assert.equal(payload({}, "orbit.aquilyn.in.example").letterhead.legalName, "");
assert.equal(payload({ ORBIT_LETTERHEAD_PROFILE: "neutral" }, "orbit.aquilyn.in").letterhead.legalName, "");
assert.equal(payload({ ORBIT_LETTERHEAD_LEGAL_NAME: "Other Ltd" }, "orbit.aquilyn.in").letterhead.taxLabel, "");
console.log("Branding contract passed: defaults, customization, local logo allowlist and no secret exposure.");
