import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { validPlacement } from "./placement.mjs";

const hash = (value) => createHash("sha256").update(value).digest();
const id = () => randomBytes(16).toString("hex");
const idRe = /^[a-f0-9]{32}$/;
const scopeRe = /^[a-z0-9]{15}:(?:item|task):[a-z0-9]{15}$/i;
const safeMime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i;
const SHOOT = /^[a-z0-9]{15}:shoot:([a-z0-9]{15})$/;
const SHOOT_MAX = 8 * 1024 ** 3;
const SHOOT_PART = 32 * 1024 ** 2;
const UPLOAD_SECONDS = 900;
const dayMs = 86400e3;
const fail = (status, message) => Object.assign(new Error(message), { status });

function validateName(value, max = 230) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    throw fail(400, "A valid file or folder name is required.");
  }
  return value.trim();
}
function validateId(value) {
  if (typeof value !== "string" || !idRe.test(value)) throw fail(404, "File not found.");
  return value;
}
async function jsonBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw fail(413, "Request is too large.");
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw fail(400, "Expected a JSON object."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail(400, "Expected a JSON object.");
  return value;
}
function send(res, code, body) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

export function createAdapter({ dbPath, store, apiKey, publicOrbitOrigin = "", now = Date.now }) {
  if (typeof apiKey !== "string" || apiKey.length < 32 || !dbPath || !store) throw new Error("Set a random adapter key of at least 32 characters.");
  if (publicOrbitOrigin) {
    const origin = new URL(publicOrbitOrigin);
    if (origin.protocol !== "https:" || origin.origin !== publicOrbitOrigin ||
        origin.username || origin.password || publicOrbitOrigin.length > 175) {
      throw new Error("ORBIT_PUBLIC_URL must be the exact HTTPS origin with no trailing slash.");
    }
  }
  const secretHash = hash("Bearer " + apiKey);
  const db = new DatabaseSync(dbPath);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;" +
    "CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, parent TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(parent,name COLLATE NOCASE));" +
    "CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, scope TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, folder TEXT, size INTEGER, created INTEGER NOT NULL, " +
    "expires INTEGER NOT NULL, state TEXT NOT NULL, claimed INTEGER, published TEXT);" +
    "CREATE TABLE IF NOT EXISTS shares (token_hash BLOB PRIMARY KEY, file TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE, expires INTEGER NOT NULL);"
  );
  // Old rows retain their flat file path; staging and public IDs are unchanged.
  if (!db.prepare("PRAGMA table_info(files)").all().some((column) => column.name === "placement")) {
    db.exec("ALTER TABLE files ADD COLUMN placement TEXT");
  }
  if (!db.prepare("PRAGMA table_info(files)").all().some((column) => column.name === "multipart_upload")) {
    db.exec("ALTER TABLE files ADD COLUMN multipart_upload TEXT");
  }
  const folderShape = (r) => ({ id: r.id, name: r.name, parentId: r.parent || null, createdAt: r.created });
  const fileId = (raw) => typeof raw === "string" && /^r2_[a-f0-9]{32}$/.test(raw) ? raw.slice(3) : "";
  function checkedFolder(raw) {
    if (!raw) return null;
    const rec = db.prepare("SELECT * FROM folders WHERE id = ?").get(validateId(raw));
    if (!rec) throw fail(400, "Folder not found.");
    return rec.id;
  }
  function readyFile(raw) {
    const rec = db.prepare("SELECT * FROM files WHERE id=? AND state='ready'").get(fileId(raw));
    if (!rec) throw fail(404, "File not found.");
    return rec;
  }
  function shapeFile(rec) {
    return { file: { id: "r2_" + rec.id, name: rec.name, mimeType: rec.mime, size: rec.size,
      folderId: rec.folder || null, createdAt: new Date(rec.created).toISOString(), publishedAt: rec.published || null } };
  }
  function sweep() {
    db.prepare("DELETE FROM shares WHERE expires<=?").run(now());
    db.prepare("DELETE FROM files WHERE state='pending' AND expires<=?").run(now() - dayMs);
  }

  const server = createServer(async (req, res) => {
    req.setTimeout(95_000);
    if (req.headers && !timingSafeEqual(hash(req.headers.authorization || ""), secretHash)) {
      return send(res, 401, { error: "Adapter key rejected." });
    }
    try {
      const { pathname, searchParams } = new URL(req.url, "http://adapter.invalid");
      const method = req.method;
      if (method === "GET" && pathname === "/api/check") {
        await store.check();
        return send(res, 200, { ok: true });
      }
      if (method === "GET" && pathname === "/api/folders") {
        return send(res, 200, { folders: db.prepare("SELECT * FROM folders ORDER BY created").all().map(folderShape) });
      }
      if (method === "POST" && pathname === "/api/folders") {
        const body = await jsonBody(req);
        const name = validateName(body.name);
        const parent = checkedFolder(body.parentId) || "";
        db.prepare("INSERT OR IGNORE INTO folders VALUES (?, ?, ?, ?)").run(id(), name, parent, new Date(now()).toISOString());
        return send(res, 200, { folder: folderShape(db.prepare("SELECT * FROM folders WHERE parent=? AND name=? COLLATE NOCASE").get(parent, name)) });
      }
      if (method === "POST" && pathname.startsWith("/api/shoots/")) {
        const body = await jsonBody(req);
        const scope = typeof body.scope === "string" && SHOOT.exec(body.scope);
        if (!scope) throw fail(400, "An authorized shoot is required.");
        if (pathname === "/api/shoots/start") {
          const placement = body.placement;
          if (!validPlacement(placement) || !new RegExp("^clients/[a-z0-9]{15}/shoots/" + scope[1] + "$").test(placement)) {
            throw fail(400, "Invalid shoot placement.");
          }
          const name = validateName(body.name);
          const mime = body.mime;
          const size = body.size;
          if (typeof mime !== "string" || !safeMime.test(mime) ||
              !Number.isSafeInteger(size) || size < 1 || size > SHOOT_MAX) throw fail(400, "Invalid shoot file.");
          const ticket = id();
          const upload = await store.startMultipart(ticket, placement, mime);
          db.prepare("INSERT INTO files (id,scope,name,mime,size,created,expires,state,placement,multipart_upload) VALUES(?,?,?,?,?,?,?,'multipart',?,?)")
            .run(ticket, body.scope, name, mime, size, now(), now() + 6 * dayMs, placement, upload);
          return send(res, 200, { r2Key: ticket, partSize: SHOOT_PART });
        }
        const ticket = validateId(body.ticket);
        const row = db.prepare("SELECT * FROM files WHERE id=? AND scope=? AND multipart_upload IS NOT NULL").get(ticket, body.scope);
        if (!row || !["multipart", "multipart_finalizing", "ready"].includes(row.state)) throw fail(404, "Upload not found.");
        const count = Math.ceil(row.size / SHOOT_PART);
        if (row.state === "ready") {
          if (pathname === "/api/shoots/complete") return send(res, 200, shapeFile(row));
          if (pathname === "/api/shoots/status") return send(res, 200, { ready: true, parts: [], partSize: SHOOT_PART });
          throw fail(409, "Already finalized.");
        }
        if (now() > row.expires) throw fail(410, "This upload expired.");
        const expected = (number) => number === count ? row.size - SHOOT_PART * (count - 1) : SHOOT_PART;
        if (pathname === "/api/shoots/part") {
          if (row.state !== "multipart" || !Number.isInteger(body.part) || body.part < 1 || body.part > count) throw fail(409, "Invalid part.");
          const url = await store.signPart(ticket, row.placement, row.multipart_upload, body.part, UPLOAD_SECONDS);
          return send(res, 200, { url });
        }
        if (pathname === "/api/shoots/status") {
          const list = await store.listParts(ticket, row.placement, row.multipart_upload);
          if (list === null && await store.completedSize(ticket, row.placement) === row.size) {
            return send(res, 200, { ready: true, parts: [], partSize: SHOOT_PART });
          }
          if (!list) throw fail(410, "This upload is no longer active.");
          return send(res, 200, { partSize: SHOOT_PART, parts: list
            .filter((p) => p.number >= 1 && p.number <= count && p.size === expected(p.number)).map((p) => p.number) });
        }
        if (pathname === "/api/shoots/complete") {
          if (row.state === "multipart_finalizing" && row.claimed > now() - 60_000) throw fail(409, "Upload already finalizing.");
          db.prepare("UPDATE files SET state='multipart_finalizing', claimed=? WHERE id=?").run(now(), ticket);
          try {
            if (await store.completedSize(ticket, row.placement) !== row.size) {
              const parts = (await store.listParts(ticket, row.placement, row.multipart_upload) || []).sort((a,b) => a.number - b.number);
              if (parts.length !== count || !parts.every((p,i) => p.number === i+1 && p.size === expected(p.number))) {
                throw fail(409, "Not all expected bytes have been uploaded.");
              }
              await store.completeMultipart(ticket, row.placement, row.multipart_upload, parts);
              if (await store.completedSize(ticket, row.placement) !== row.size) throw fail(502, "R2 did not verify the completed file.");
            }
          } catch (error) {
            db.prepare("UPDATE files SET state='multipart', claimed=NULL WHERE id=?").run(ticket);
            throw error;
          }
          db.prepare("UPDATE files SET state='ready', claimed=NULL WHERE id=?").run(ticket);
          return send(res, 200, shapeFile(readyFile("r2_" + ticket)));
        }
        throw fail(404, "Not found.");
      }
      if (method === "POST" && pathname === "/api/files/presign-upload") {
        const body = await jsonBody(req);
        if (typeof body.scope !== "string" || !scopeRe.test(body.scope)) throw fail(400, "Upload needs an authorized Orbit record.");
        // Older Orbit callers without a placement keep the original format.
        const placement = body.placement;
        if (placement !== undefined && !validPlacement(placement)) throw fail(400, "Invalid upload placement.");
        const name = validateName(body.name, 300);
        const mime = body.mimeType || "application/octet-stream";
        if (typeof mime !== "string" || mime.length > 150 || !safeMime.test(mime)) throw fail(400, "Invalid content type.");
        sweep();
        const ticket = id();
        const url = await store.presignUpload(ticket, mime, UPLOAD_SECONDS);
        db.prepare("INSERT INTO files (id, scope, name, mime, created, expires, placement, state) VALUES(?, ?, ?, ?, ?, ?, ?, 'pending')")
          .run(ticket, body.scope, name, mime, now(), now() + UPLOAD_SECONDS * 1000, placement ?? null);
        // Orbit calls its existing contract field r2Key. This value is an
        // opaque adapter ID, never a freely choosable bucket object key.
        return send(res, 200, { url, r2Key: ticket });
      }
      if (method === "POST" && pathname === "/api/files/confirm") {
        const body = await jsonBody(req);
        const ticket = validateId(body.r2Key);
        const row = db.prepare("SELECT * FROM files WHERE id=? AND scope=?").get(ticket, typeof body.scope === "string" ? body.scope : "");
        if (!row) throw fail(404, "Upload not found for this record.");
        if (row.state === "ready") return send(res, 200, shapeFile(row));
        if (row.state === "deleting" || now() > row.expires + 3600e3) throw fail(409, "The upload has expired. Upload it again.");
        const folder = checkedFolder(body.folderId);
        if (row.state === "finalizing" && row.claimed > now() - 90_000) throw fail(409, "Upload is already being confirmed. Try again shortly.");
        db.prepare("UPDATE files SET state='finalizing', claimed=? WHERE id=?").run(now(), ticket);
        let size;
        try {
          size = await store.confirm(ticket, row.mime, row.placement);
          if (size === null) throw fail(400, "The file has not reached storage yet.");
        } catch (error) {
          db.prepare("UPDATE files SET state='pending', claimed=NULL WHERE id=?").run(ticket);
          throw error;
        }
        db.prepare("UPDATE files SET state='ready', folder=?, size=?, claimed=NULL WHERE id=?").run(folder, size, ticket);
        return send(res, 200, shapeFile(readyFile("r2_" + ticket)));
      }

      const download = pathname.match(/^\/api\/files\/([^/]+)\/download$/);
      if (method === "GET" && download) {
        const rec = readyFile(download[1]);
        const seconds = searchParams.get("ttl") === "60" ? 60 : 900;
        const url = await store.download(rec.id, rec.name, rec.mime, searchParams.get("inline") === "1", seconds === 900 ? undefined : seconds, rec.placement);
        return send(res, 200, { url, expiresInSeconds: seconds });
      }
      if (method === "POST" && pathname === "/api/shares") {
        const body = await jsonBody(req);
        const rec = readyFile(body.fileId);
        if (!publicOrbitOrigin) throw fail(400, "Set ORBIT_PUBLIC_URL on the R2 adapter before sharing.");
        if (body.password) throw fail(400, "This storage provider supports expiring links, not link passwords.");
        const expiry = body.expiresAt === undefined ? now() + dayMs : Date.parse(body.expiresAt);
        if (!Number.isFinite(expiry) || expiry < now() + 1000 || expiry > now() + 7 * dayMs) {
          throw fail(400, "Link expiry must be within seven days.");
        }
        sweep();
        const token = randomBytes(24).toString("base64url");
        db.prepare("INSERT INTO shares VALUES (?, ?, ?)").run(hash(token), rec.id, expiry);
        return send(res, 200, { share: { url: publicOrbitOrigin + "/api/orbit/drive/r2-share/" + token, expiresAt: new Date(expiry).toISOString() } });
      }
      const share = pathname.match(/^\/api\/shares\/([a-zA-Z0-9_-]{32})$/);
      if (method === "GET" && share) {
        const rec = db.prepare("SELECT f.*, s.expires AS link_expiry FROM shares s JOIN files f ON f.id=s.file WHERE s.token_hash=? AND s.expires>? AND f.state='ready'")
          .get(hash(share[1]), now());
        if (!rec) throw fail(404, "This link is no longer available.");
        const ttl = Math.max(1, Math.min(60, Math.floor((rec.link_expiry - now()) / 1000)));
        return send(res, 200, { url: await store.download(rec.id, rec.name, rec.mime, true, ttl, rec.placement) });
      }
      const file = pathname.match(/^\/api\/files\/([^/]+)$/);
      if (method === "PATCH" && file) {
        const rec = readyFile(file[1]);
        const body = await jsonBody(req);
        if (typeof body.publishedAt !== "string" || !Number.isFinite(Date.parse(body.publishedAt))) throw fail(400, "Invalid published date.");
        db.prepare("UPDATE files SET published=? WHERE id=?").run(new Date(body.publishedAt).toISOString(), rec.id);
        return send(res, 200, shapeFile(readyFile(file[1])));
      }
      if (method === "DELETE" && file) {
        const rec = db.prepare("SELECT * FROM files WHERE id=? AND state IN ('ready','deleting')").get(fileId(file[1]));
        if (!rec) throw fail(404, "File not found.");
        db.prepare("UPDATE files SET state='deleting' WHERE id=?").run(rec.id);
        await store.delete(rec.id, rec.placement);
        db.prepare("DELETE FROM files WHERE id=?").run(rec.id);
        return send(res, 200, { ok: true });
      }
      throw fail(404, "Not found.");
    } catch (error) {
      // Don't echo bucket keys, credentials or upstream response bodies.
      send(res, error.status || 502, { error: error.status ? error.message : "Could not complete the private R2 storage request." });
    }
  });
  server.on("close", () => db.close());
  return server;
}
