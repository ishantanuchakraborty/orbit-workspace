// A stand-in for Aquilyn Drive, just enough to exercise Orbit's side of the
// integration end to end: presign → PUT bytes → confirm → download → share →
// delete, plus the publishedAt PATCH.
//
// It is NOT a drive implementation — bytes are held in memory and thrown away.
// It exists so the hook code can be tested for real without the production key.
//
//   node scripts/fake-drive.mjs [port]        (default 8791, key "test-key")
import { createServer } from "node:http";

const PORT = Number(process.argv[2] || 8791);
const KEY = "test-key";

const files = new Map(); // id -> record
const objects = new Map(); // r2Key -> bytes
const pending = new Map(); // r2Key -> { name, mimeType }
const shares = new Map();
const folders = [
  { id: "fld_clients", name: "Clients", parentId: null, createdAt: new Date().toISOString() },
  { id: "fld_northwind", name: "Northwind Solar", parentId: "fld_clients", createdAt: new Date().toISOString() },
];

let seq = 0;
const id = (p) => `${p}_${(++seq).toString().padStart(4, "0")}`;

const send = (res, code, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(code, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;

  // Stands in for the R2 bucket's CORS policy. Without this the browser blocks
  // the direct PUT — which is precisely the failure the real bucket has until
  // orbit.aquilyn.in is added to its allowed origins.
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Expose-Headers", "ETag");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  // --- the R2 stand-in: presigned PUT target, no auth header ----------------
  if (path.startsWith("/r2/") && req.method === "PUT") {
    const key = decodeURIComponent(path.slice(4));
    if (!pending.has(key)) return send(res, 403, { error: "Not presigned" });
    objects.set(key, await readBody(req));
    res.writeHead(200, { ETag: '"fake-etag"' });
    return res.end();
  }

  // --- everything under /api needs the key ---------------------------------
  if (path.startsWith("/api")) {
    if (req.headers.authorization !== `Bearer ${KEY}`) {
      return send(res, 401, { error: "Invalid API key" });
    }
  }

  const body = ["POST", "PATCH", "PUT"].includes(req.method)
    ? JSON.parse((await readBody(req)).toString() || "{}")
    : {};

  if (path === "/api/folders" && req.method === "GET") return send(res, 200, { folders });

  if (path === "/api/folders" && req.method === "POST") {
    if (!body.name) return send(res, 400, { error: "name is required" });
    const folder = {
      id: id("fld"),
      name: body.name,
      parentId: body.parentId ?? null,
      createdAt: new Date().toISOString(),
    };
    folders.push(folder);
    return send(res, 200, { folder });
  }

  if (path === "/api/files/presign-upload" && req.method === "POST") {
    if (!body.name) return send(res, 400, { error: "name is required" });
    const r2Key = `uploads/${id("obj")}-${body.name}`;
    pending.set(r2Key, { name: body.name, mimeType: body.mimeType });
    return send(res, 200, { url: `http://127.0.0.1:${PORT}/r2/${encodeURIComponent(r2Key)}`, r2Key });
  }

  if (path === "/api/files/confirm" && req.method === "POST") {
    if (!objects.has(body.r2Key)) return send(res, 400, { error: "Object not found in storage" });
    const existing = [...files.values()].find((f) => f.r2Key === body.r2Key);
    if (existing) return send(res, 409, { error: "Upload already confirmed" });
    const meta = pending.get(body.r2Key) || {};
    const file = {
      id: id("file"),
      r2Key: body.r2Key,
      name: body.name || meta.name,
      folderId: body.folderId ?? null,
      size: objects.get(body.r2Key).length,
      mimeType: meta.mimeType || "application/octet-stream",
      createdAt: new Date().toISOString(),
      publishedAt: null,
      uploadedBy: { name: "Orbit" },
    };
    files.set(file.id, file);
    return send(res, 200, { file });
  }

  const dl = path.match(/^\/api\/files\/([^/]+)\/download$/);
  if (dl && req.method === "GET") {
    const file = files.get(dl[1]);
    if (!file) return send(res, 404, { error: "Not found" });
    return send(res, 200, {
      url: `http://127.0.0.1:${PORT}/r2/${encodeURIComponent(file.r2Key)}?signed=1${url.searchParams.get("inline") ? "&inline=1" : ""}`,
      expiresInSeconds: 900,
    });
  }

  const one = path.match(/^\/api\/files\/([^/]+)$/);
  if (one && req.method === "PATCH") {
    const file = files.get(one[1]);
    if (!file) return send(res, 404, { error: "Not found" });
    Object.assign(file, body);
    return send(res, 200, { file });
  }
  if (one && req.method === "DELETE") {
    const file = files.get(one[1]);
    if (!file) return send(res, 404, { error: "Not found" });
    objects.delete(file.r2Key);
    files.delete(file.id);
    return send(res, 200, { ok: true });
  }

  if (path === "/api/shares" && req.method === "POST") {
    if (!body.fileId && !body.folderId) return send(res, 400, { error: "fileId or folderId required" });
    const token = id("tok");
    const share = { id: id("shr"), token, url: `http://127.0.0.1:${PORT}/s/${token}`, fileId: body.fileId ?? null };
    shares.set(share.id, share);
    return send(res, 200, { share });
  }

  // introspection for the test script
  if (path === "/__state") return send(res, 200, { files: [...files.values()], shares: [...shares.values()] });

  return send(res, 404, { error: "No such route: " + req.method + " " + path });
}).listen(PORT, "127.0.0.1", () => console.log(`fake drive on http://127.0.0.1:${PORT} (key ${KEY})`));
