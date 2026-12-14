import { createAdapter } from "./adapter.mjs";
import { createR2Store } from "./r2.mjs";

const key = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing required environment variable " + name);
  return value;
};
const account = key("R2_ACCOUNT_ID");
const bucket = key("R2_BUCKET");
const prefix = key("R2_PREFIX");
const jurisdiction = (process.env.R2_JURISDICTION || "").trim();
if (!/^[a-f0-9]{32}$/i.test(account)) throw new Error("R2_ACCOUNT_ID must be a Cloudflare account ID.");
if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error("Invalid R2 bucket name.");
if (!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(prefix) || prefix.length > 100) {
  throw new Error("R2_PREFIX must be unique to this installation; use only letters, numbers, /, - and _.");
}
if (jurisdiction && !["eu", "fedramp"].includes(jurisdiction)) throw new Error("Unsupported R2 jurisdiction.");
const store = createR2Store({
  endpoint: "https://" + account + (jurisdiction ? "." + jurisdiction : "") + ".r2.cloudflarestorage.com",
  bucket, prefix,
  accessKeyId: key("R2_ACCESS_KEY_ID"), secretAccessKey: key("R2_SECRET_ACCESS_KEY"),
});
const server = createAdapter({
  dbPath: key("STORAGE_DB"), store, apiKey: key("DRIVE_ADAPTER_KEY"),
  publicOrbitOrigin: (process.env.ORBIT_PUBLIC_URL || "").trim(),
});
const port = Number(process.env.PORT || 8080);
server.listen(port, "0.0.0.0", () => console.log("Orbit R2 adapter listening on port " + port));
