// Runs every smoke suite in order and prints one summary.
//
//   ./pocketbase serve          (in another shell)
//   node scripts/all-smoke.mjs
//
// Drive is skipped unless a stand-in is running, since it needs one:
//   node scripts/fake-drive.mjs
//   DRIVE_API_URL=http://127.0.0.1:8791 DRIVE_API_KEY=test-key ./pocketbase serve
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

const SUITES = [
  ["phase0-smoke", "schema + access rules"],
  ["phase5-smoke", "hooks, crons, notifications"],
  ["crm-smoke", "CRM wall"],
  ["forms-smoke", "public forms"],
  ["docs-smoke", "doc sharing"],
  ["doc-share-smoke", "doc share alerts"],
  ["portal-smoke", "client portal"],
  ["meeting-share-smoke", "meeting invites"],
  ["client-convert-smoke", "project → retainer"],
  ["activity-alerts-smoke", "pipeline alerts to admins"],
  ["mcp-smoke", "MCP server (stdio)"],
  ["mcp-remote-smoke", "MCP server (HTTP)"],
  ["adaccounts-smoke", "Meta ad accounts", { needsMeta: true }],
  ["drive-smoke", "Aquilyn Drive", { needsDrive: true }],
];

const run = (file) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [join(here, `${file}.mjs`)], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      const line = out.trim().split("\n").filter(Boolean).pop() ?? "no output";
      resolve({ code, line, out });
    });
  });

const driveUp = await fetch(process.env.FAKE_DRIVE_URL || "http://127.0.0.1:8791/api/folders", {
  headers: { Authorization: "Bearer test-key" },
}).then((r) => r.ok).catch(() => false);

const metaUp = await fetch("http://127.0.0.1:8792/v21.0/me/businesses?access_token=test-meta-token")
  .then((r) => r.ok)
  .catch(() => false);

let failed = 0;
let skipped = 0;

for (const [file, label, opts] of SUITES) {
  if (opts?.needsDrive && !driveUp) {
    console.log(`SKIP  ${label.padEnd(28)} (no stand-in drive on 8791)`);
    skipped++;
    continue;
  }
  if (opts?.needsMeta && !metaUp) {
    console.log(`SKIP  ${label.padEnd(28)} (no stand-in Meta on 8792)`);
    skipped++;
    continue;
  }
  const { code, line, out } = await run(file);
  const mark = code === 0 ? "ok  " : "FAIL";
  console.log(`${mark}  ${label.padEnd(28)} ${line}`);
  if (code !== 0) {
    failed++;
    // only the failures are worth the screen space
    for (const l of out.split("\n").filter((l) => l.startsWith("FAIL"))) console.log("        " + l);
  }
}

console.log(
  failed === 0
    ? `\nAll suites passed${skipped ? ` (${skipped} skipped)` : ""}.`
    : `\n${failed} suite${failed === 1 ? "" : "s"} failed.`,
);
process.exit(failed ? 1 : 0);
