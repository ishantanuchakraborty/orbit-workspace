/// <reference path="../pb_data/types.d.ts" />
//
// Aquilyn Drive integration.
//
// The drive's API key grants full file and folder access, so it never leaves
// this process. Orbit's browser talks only to Orbit; PocketBase signs the
// upload with the drive and hands back a single-use presigned URL, and the
// bytes go straight from the designer's machine to R2 — never through here.
//
//   browser ──1─► Orbit (this file) ──2─► Drive API   (key stays here)
//           ◄─3── { url, r2Key } ◄──────
//           ──4── PUT bytes ───────────────────────────► R2
//           ──5─► Orbit ──6─► Drive /files/confirm
//
// Env: DRIVE_API_URL (default https://drive.aquilyn.in), DRIVE_API_KEY.
// With no key the whole feature reports itself as unconfigured rather than
// failing at some random point mid-upload.

function driveProvider() {
  return ($os.getenv("DRIVE_PROVIDER") || "aquilyn_drive").trim();
}
function directR2() {
  return driveProvider() === "cloudflare_r2";
}
function driveBase() {
  const url = ($os.getenv("DRIVE_API_URL") || "").trim();
  return (url || (directR2() ? "" : "https://drive.aquilyn.in")).replace(/\/+$/, "");
}

function driveKey() {
  return $os.getenv("DRIVE_API_KEY") || "";
}

function driveConfigured() {
  return driveKey() !== "" && (driveProvider() === "aquilyn_drive" || (directR2() && !!driveBase()));
}

/**
 * Why the drive isn't working, in enough detail to act on.
 *
 * "Not connected" covers at least four different problems — the variable was
 * never set, the container wasn't restarted after setting it, the key is
 * wrong, the host is unreachable — and they need different fixes. Reports the
 * key's length and prefix but never the key.
 */
function driveDiagnostics() {
  const key = driveKey();
  const base = driveBase();

  if (!driveConfigured()) {
    return {
      configured: false,
      reason: "no_key",
      url: base,
      detail: directR2()
        ? "Set DRIVE_API_URL to the private R2 adapter and set DRIVE_API_KEY to its shared secret."
        : "Storage is optional. Set a supported DRIVE_PROVIDER and its runtime credentials to enable uploads.",
    };
  }

  const shape = key.length + " chars" + (key.indexOf("aqd_") === 0 ? ", aqd_ prefix" : ", no aqd_ prefix");

  try {
    driveFetch("GET", directR2() ? "/api/check" : "/api/folders");
    return { configured: true, reason: "ok", url: base, key: shape };
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    return {
      configured: false,
      reason: msg.indexOf("rejected") !== -1 ? "bad_key" : "unreachable",
      url: base,
      key: shape,
      detail: msg,
    };
  }
}

/**
 * One call to the drive. Throws an ApiError the frontend can show verbatim —
 * the drive's own messages ("Folder not found", "upload already confirmed")
 * are more useful than anything we'd invent.
 */
function driveFetch(method, path, body) {
  if (!driveConfigured()) {
    throw new BadRequestError("Drive isn't connected — set DRIVE_API_KEY on the server.");
  }

  let res;
  try {
    res = $http.send({
      url: driveBase() + path,
      method: method,
      headers: {
        Authorization: "Bearer " + driveKey(),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      // A direct R2 confirmation can include a large server-side copy.
      timeout: path.endsWith("/orbit-shoots/multipart/complete") ? 92 : directR2() && path === "/api/files/confirm" ? 45 : 10,
    });
  } catch (err) {
    console.log("[orbit] storage unreachable:", method);
    throw new BadRequestError("Could not reach the configured storage provider.");
  }

  const data = res.json || {};
  if (res.statusCode < 200 || res.statusCode >= 300) {
    console.log("[orbit] storage error:", method, res.statusCode);
    if (res.statusCode === 401) throw new BadRequestError("Drive rejected Orbit's API key.");
    if (path.startsWith("/api/integrations/orbit-shoots/multipart/") && [403,404,409,410,413,429,502].includes(res.statusCode)) {
      throw new ApiError(res.statusCode, typeof data.error === "string" ? data.error.slice(0,200) : "Drive could not finish this upload.");
    }
    throw new BadRequestError(data.error || "Drive returned " + res.statusCode + ".");
  }
  return data;
}

// ------------------------------------------------------------------ helpers

/** Assets hang off a content item or a project task — never both, never neither. */
function assertParent(body) {
  const item = body.content_item || "";
  const task = body.project_task || "";
  if (!item && !task) throw new BadRequestError("An asset must belong to a content item or a project task.");
  if (item && task) throw new BadRequestError("An asset belongs to one parent, not two.");
  return { item: item, task: task };
}

/**
 * Can this user attach to (or read) that parent?
 *
 * Deliberately re-derived here rather than trusted from the request: these
 * routes run with the drive's key, so "can Orbit reach the drive" must never
 * be confused with "can this person touch this record".
 */
function assertCanUse(app, auth, parent) {
  const roles = auth.getStringSlice("roles") || [];
  const privileged = roles.indexOf("admin") !== -1 || roles.indexOf("manager") !== -1;

  if (parent.item) {
    let rec;
    try {
      rec = app.findRecordById("content_items", parent.item);
    } catch (_) {
      throw new NotFoundError("Content item not found.");
    }
    if (privileged || rec.getString("assignee") === auth.id) return rec;
    // otherwise: on the client's team
    try {
      const client = app.findRecordById("clients", rec.getString("client"));
      if ((client.getStringSlice("assigned_team") || []).indexOf(auth.id) !== -1) return rec;
    } catch (_) {}
    throw new ForbiddenError("You don't have access to that content item.");
  }

  let rec;
  try {
    rec = app.findRecordById("project_tasks", parent.task);
  } catch (_) {
    throw new NotFoundError("Project task not found.");
  }
  if (privileged || rec.getString("assignee") === auth.id) return rec;
  throw new ForbiddenError("You don't have access to that task.");
}

/** The asset row plus the access check for whoever's asking. */
function assetFor(app, auth, assetId) {
  let asset;
  try {
    asset = app.findRecordById("drive_assets", assetId);
  } catch (_) {
    throw new NotFoundError("Asset not found.");
  }
  assertCanUse(app, auth, {
    item: asset.getString("content_item"),
    task: asset.getString("project_task"),
  });
  return asset;
}

function manageStorage(auth) {
  const roles = auth.getStringSlice("roles") || [];
  return roles.indexOf("admin") !== -1 || roles.indexOf("manager") !== -1;
}

function uploadScope(auth, parent) {
  return auth.id + ":" + (parent.item ? "item:" + parent.item : "task:" + parent.task);
}

const storageRecordId = (id) => typeof id === "string" && /^[a-z0-9]{15}$/i.test(id);
function parentMonth(value) {
  const match = /^(\d{4}-(?:0[1-9]|1[0-2]))-\d{2}(?:$|[ T])/.exec(value);
  return match ? match[1] : "undated";
}

// Resolve from the already-authorized record and its stored relations. Never
// accept object keys, dates or client/folder identifiers from upload callers.
function r2Placement(app, parent, record) {
  if (parent.item) {
    const client = record.getString("client");
    if (!storageRecordId(client)) return "unassigned";
    const cycleId = record.getString("cycle");
    if (storageRecordId(cycleId)) {
      let cycle;
      try { cycle = app.findRecordById("cycles", cycleId); } catch (_) {}
      if (cycle && cycle.getString("client") === client) {
        return "clients/" + client + "/" + parentMonth(cycle.getString("start_date")) + "/cycles/" + cycleId;
      }
    }
    return "clients/" + client + "/" + parentMonth(record.getString("publish_date"));
  }
  const projectId = record.getString("project");
  if (!storageRecordId(projectId)) return "unassigned";
  let project;
  try { project = app.findRecordById("projects", projectId); } catch (_) {}
  const client = project ? project.getString("client") : "";
  return (storageRecordId(client) ? "clients/" + client : "unassigned") + "/projects/" + projectId;
}

function assertR2Uploader(auth) {
  if (!directR2()) return;
  const roles = auth.getStringSlice("roles") || [];
  if (!roles.some((role) => ["admin", "manager", "smm", "designer", "editor"].indexOf(role) !== -1)) {
    throw new ForbiddenError("You don't have permission to attach storage files.");
  }
}

// ------------------------------------------------------------------- actions

function listFolders() {
  return driveFetch("GET", "/api/folders");
}

const MONTHS_FULL = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

function monthLabel(pbDate) {
  const parts = String(pbDate).slice(0, 10).split("-");
  const m = Number(parts[1]);
  return m >= 1 && m <= 12 ? MONTHS_FULL[m - 1] + " " + parts[0] : "";
}

/**
 * The folder this work belongs in, named the way the drive is already
 * organised: "Northwind Solar - August 2026" for a retainer post, "Northwind Solar -
 * Website Rebuild" for project work.
 *
 * Derived rather than chosen, because a designer picking from a long list is
 * how assets end up in the wrong month.
 */
function suggestedFolder(app, parent) {
  const brandOf = (clientId) => {
    try { return app.findRecordById("clients", clientId).getString("brand_name"); } catch (_) { return ""; }
  };

  if (parent.item) {
    let item;
    try { item = app.findRecordById("content_items", parent.item); } catch (_) { return ""; }
    const brand = brandOf(item.getString("client"));

    let period = "";
    const cycleId = item.getString("cycle");
    if (cycleId) {
      try { period = app.findRecordById("cycles", cycleId).getString("label"); } catch (_) {}
    }
    // ad-hoc work has no cycle — fall back to the month it goes live
    if (!period) period = monthLabel(item.getString("publish_date"));

    return [brand, period].filter(Boolean).join(" - ");
  }

  let task;
  try { task = app.findRecordById("project_tasks", parent.task); } catch (_) { return ""; }
  try {
    const project = app.findRecordById("projects", task.getString("project"));
    return [brandOf(project.getString("client")), project.getString("name")].filter(Boolean).join(" - ");
  } catch (_) {
    return "";
  }
}

/** Finds a folder by name (creating it if it's new) and returns its id. */
function ensureFolder(name, parentId) {
  const wanted = String(name || "").trim();
  if (!wanted) return "";

  const all = listFolders().folders || [];
  for (const f of all) {
    if (String(f.name).toLowerCase() === wanted.toLowerCase() && (f.parentId || "") === (parentId || "")) {
      return f.id;
    }
  }

  const body = { name: wanted };
  if (parentId) body.parentId = parentId;
  const created = driveFetch("POST", "/api/folders", body);
  return (created.folder && created.folder.id) || "";
}

/** Folders plus the one Orbit would file this particular work under. */
function folderOptions(app, auth, query) {
  const parent = { item: query.content_item || "", task: query.project_task || "" };
  let suggested = "";
  if (parent.item || parent.task) {
    assertCanUse(app, auth, parent);
    suggested = suggestedFolder(app, parent);
  }
  return { folders: directR2() && !manageStorage(auth) ? [] : listFolders().folders || [], suggested: suggested };
}

/**
 * Turns whatever the client asked for into a folder id.
 * `folderName` wins over `folderId` — it's what the "file it under…" flow
 * sends, and it may not exist yet.
 */
function resolveFolder(body) {
  if (body.folderName) return ensureFolder(body.folderName, body.folderParentId || "");
  return body.folderId || "";
}

function createFolder(auth, name, parentId) {
  if (directR2() && !manageStorage(auth)) throw new ForbiddenError("Only managers can create storage folders.");
  return ensureFolder(name, parentId);
}

/** Step 2 — ask the drive where to put the file. */
function presignUpload(app, auth, body) {
  const parent = assertParent(body);
  const record = assertCanUse(app, auth, parent);
  assertR2Uploader(auth);

  const name = (body.name || "").trim();
  if (!name) throw new BadRequestError("The file needs a name.");

  const upload = { name: name, mimeType: body.mimeType || "application/octet-stream" };
  if (directR2()) {
    upload.scope = uploadScope(auth, parent);
    upload.placement = r2Placement(app, parent, record);
  }
  return driveFetch("POST", "/api/files/presign-upload", upload);
}

/**
 * Step 6 — the bytes are in R2; record the file in the drive and link it here.
 *
 * If the drive confirms but our own row fails to save we'd have an asset in
 * the drive nobody can find from Orbit, so the local record is what the
 * caller waits on.
 */
function confirmUpload(app, auth, body) {
  const parent = assertParent(body);
  assertCanUse(app, auth, parent);

  assertR2Uploader(auth);
  if (!body.r2Key) throw new BadRequestError("Missing r2Key.");
  // A raw upload ticket can never be promoted through the final-files endpoint.
  if (app.findRecordsByFilter("post_materials", "upload_key = {:key}", "", 1, 0, { key: body.r2Key }).length) {
    throw new BadRequestError("Raw materials must be confirmed on their post’s Materials tab.");
  }

  const direct = directR2();
  // R2 contributors file under their authorized Orbit record, not under
  // an arbitrary folder sent by the browser, which may belong to a different client.
  const folderId = resolveFolder(direct && !manageStorage(auth) ? { folderName: suggestedFolder(app, parent) } : body);
  const payload = { r2Key: body.r2Key, name: body.name, folderId: folderId || undefined };
  if (direct) payload.scope = uploadScope(auth, parent);
  const confirmed = driveFetch("POST", "/api/files/confirm", payload);
  const file = confirmed.file || {};

  if (direct) {
    if (!/^r2_[a-f0-9]{32}$/.test(file.id || "")) throw new BadRequestError("The R2 adapter returned an invalid file identifier.");
    let rec = null;
    app.runInTransaction((tx) => {
      const existing = tx.findRecordsByFilter(
        "drive_assets", "drive_file_id = {:file}", "", 1, 0, { file: file.id },
      )[0];
      if (existing) {
        assertCanUse(tx, auth, {
          item: existing.getString("content_item"),
          task: existing.getString("project_task"),
        });
        rec = existing;
        return;
      }
      rec = saveAsset(tx, auth, body, parent, file, folderId);
    });
    return { asset: { id: rec.id, drive_file_id: rec.getString("drive_file_id") }, file: file };
  }

  const rec = saveAsset(app, auth, body, parent, file, folderId);
  return { asset: { id: rec.id, drive_file_id: rec.getString("drive_file_id") }, file: file };
}

function saveAsset(app, auth, body, parent, file, folderId) {
  const col = app.findCollectionByNameOrId("drive_assets");
  const rec = new Record(col);
  rec.set("drive_file_id", file.id || "");
  rec.set("name", file.name || body.name);
  rec.set("size", file.size || 0);
  rec.set("mime_type", file.mimeType || body.mimeType || "");
  rec.set("folder_id", file.folderId || folderId || "");
  rec.set("content_item", parent.item);
  rec.set("project_task", parent.task);
  rec.set("uploaded_by", auth.id);
  app.save(rec);
  return rec;
}

function isCarouselImage(mime, name) {
  const type = String(mime || "").toLowerCase();
  return /^image\/(?:png|jpeg|webp)$/.test(type) ||
    ((!type || type === "application/octet-stream") && /\.(?:png|jpe?g|webp)$/i.test(name));
}

/** Reorder only the slides of this post; no changes to R2 or publishing. */
function reorderCarousel(app, auth, contentItemId, ids) {
  const roles = auth.getStringSlice("roles") || [];
  if (!roles.some((role) => ["admin", "manager", "smm", "designer", "editor"].indexOf(role) !== -1)) {
    throw new ForbiddenError("You don't have permission to arrange carousel slides.");
  }
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 ||
      ids.some((id) => typeof id !== "string" || !id)) {
    throw new BadRequestError("Provide the full list of carousel slides in order.");
  }

  app.runInTransaction((txApp) => {
    const item = assertCanUse(txApp, auth, { item: contentItemId, task: "" });
    const type = txApp.findRecordById("post_types", item.getString("post_type"));
    if (type.getString("name").trim().toLowerCase() !== "carousel") {
      throw new BadRequestError("Only Carousel posts have a slide order.");
    }
    const records = txApp.findRecordsByFilter("drive_assets", "content_item = {:item}", "", 0, 0, { item: item.id });
    const slides = records.filter((r) => isCarouselImage(r.getString("mime_type"), r.getString("name")));
    const byId = new Map(slides.map((r) => [r.id, r]));
    if (ids.length !== slides.length || new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
      throw new BadRequestError("The slide list changed. Refresh the slides and try again.");
    }
    ids.forEach((id, index) => {
      const slide = byId.get(id);
      if (slide.getInt("carousel_position") !== index + 1) {
        slide.set("carousel_position", index + 1);
        txApp.save(slide);
      }
    });
  });
  return { ok: true };
}

/** A short-lived link straight to R2. `inline` previews instead of downloading. */
// Only the review service calls this after validating a frozen final asset.
function reviewPreviewUrl(fileId) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(fileId)) throw new NotFoundError("Preview unavailable.");
  const result = driveFetch("GET", "/api/files/" + encodeURIComponent(fileId) + "/download?inline=1&ttl=60");
  const url = typeof result.url === "string" ? result.url : "";
  // Keep the provider's signed address intact; even changing the hostname or
  // normalizing its path can invalidate its SigV4 signature.
  const target = /^https:\/\/([a-z0-9.-]+(?::[0-9]+)?)\//i.exec(url);
  if (!target || /[\u0000-\u0020\u007f\\#]/.test(url)) throw new NotFoundError("Preview unavailable.");
  const host = target[1].toLowerCase();
  const pathStyleR2 = /^[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(host);
  const drive = /^https:\/\/([a-z0-9.-]+(?::[0-9]+)?)(?:\/|$)/i.exec(driveBase());
  const sameDrive = !directR2() && drive && host === drive[1].toLowerCase();
  // Aquilyn Drive uses the AWS S3 SDK, which can put its bucket in the host.
  // Accept only one DNS-safe bucket label on the exact Cloudflare S3 suffix,
  // only for this provider, and only for signed S3 URLs. Do not accept custom
  // domains, public r2.dev URLs or arbitrary HTTPS redirects.
  const virtualR2 = driveProvider() === "aquilyn_drive" &&
    /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\.[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(host);
  const query = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
  const signed = /(?:^|&)X-Amz-Algorithm=AWS4-HMAC-SHA256(?:&|$)/.test(query) &&
    /(?:^|&)X-Amz-Signature=[a-f0-9]{64}(?:&|$)/i.test(query);
  if (!pathStyleR2 && !sameDrive && !(virtualR2 && signed)) throw new NotFoundError("Preview unavailable.");
  return url;
}

function downloadUrl(app, auth, assetId, inline) {
  const asset = assetFor(app, auth, assetId);
  const q = inline ? "?inline=1" : "";
  return driveFetch("GET", "/api/files/" + asset.getString("drive_file_id") + "/download" + q);
}

/** A no-login review page for the client. */
function createShare(app, auth, body) {
  const asset = assetFor(app, auth, body.asset);
  const payload = { fileId: asset.getString("drive_file_id") };
  if (body.expiresAt) payload.expiresAt = body.expiresAt;
  if (body.password) payload.password = body.password;

  const out = driveFetch("POST", "/api/shares", payload);
  const url = (out.share && out.share.url) || "";
  if (url) {
    asset.set("share_url", url);
    app.save(asset);
  }
  return out;
}

/** Removes it from the drive first — a dead row here is better than an orphan
 *  object in R2 that nobody is ever going to notice. */
function deleteAsset(app, auth, assetId) {
  const asset = assetFor(app, auth, assetId);
  if (directR2() && !manageStorage(auth) && asset.getString("uploaded_by") !== auth.id) {
    throw new ForbiddenError("Only the uploader or a manager can delete this file.");
  }
  driveFetch("DELETE", "/api/files/" + asset.getString("drive_file_id"));
  app.delete(asset);
  return { ok: true };
}

/**
 * Stamp publishedAt on every asset of a content item.
 *
 * Called when the item reaches the `published` stage, so the drive's own
 * publish tracking stays true without anyone maintaining it by hand. Best
 * effort: a drive hiccup must never block a stage move.
 */
function markPublished(app, contentItemId, whenIso) {
  if (!driveConfigured()) return { ok: false, reason: "drive not configured" };

  let assets = [];
  try {
    assets = app.findRecordsByFilter("drive_assets", `content_item = "${contentItemId}"`, "", 100, 0);
  } catch (err) {
    return { ok: false, reason: String(err) };
  }

  let stamped = 0;
  for (const a of assets) {
    if (a.getString("published_at")) continue; // already recorded
    try {
      driveFetch("PATCH", "/api/files/" + a.getString("drive_file_id"), { publishedAt: whenIso });
      a.set("published_at", whenIso);
      app.save(a);
      stamped++;
    } catch (err) {
      console.log("[orbit] drive publish stamp failed for", a.id, err);
    }
  }
  return { ok: true, stamped: stamped };
}

function redeemR2Share(token) {
  if (!directR2() || !/^[a-zA-Z0-9_-]{32}$/.test(token)) throw new NotFoundError("This link is no longer available.");
  let url = "";
  try { url = driveFetch("GET", "/api/shares/" + token).url || ""; }
  catch (_) { throw new NotFoundError("This link is no longer available."); }
  if (!/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com\//i.test(url)) {
    throw new NotFoundError("This link is no longer available.");
  }
  return url;
}


function materialAccess(app, auth, post, write) {
  const roles = auth.getStringSlice("roles") || [];
  const allowed = ["admin", "manager", "smm", "designer", "editor"];
  if (!write) allowed.push("copywriter");
  if (!roles.some((role) => allowed.indexOf(role) !== -1)) throw new ForbiddenError("You don't have permission to use post materials.");
  return assertCanUse(app, auth, { item: post, task: "" });
}

function materialRecord(app, auth, post, id) {
  materialAccess(app, auth, post, false);
  let rec;
  try { rec = app.findRecordById("post_materials", id); } catch (_) { throw new NotFoundError("Material not found."); }
  if (rec.getString("content_item") !== post) throw new NotFoundError("Material not found.");
  return rec;
}

function newMaterial(app, auth, post, name, kind) {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 300) throw new BadRequestError("Enter a name of 1–300 characters.");
  const rec = new Record(app.findCollectionByNameOrId("post_materials"));
  rec.set("content_item", post);
  rec.set("uploaded_by", auth.id);
  rec.set("kind", kind);
  rec.set("name", name.trim());
  return rec;
}

function presignMaterial(app, auth, post, body) {
  materialAccess(app, auth, post, true);
  const rec = newMaterial(app, auth, post, body.name, "pending");
  const mime = typeof body.mimeType === "string" && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(body.mimeType) && body.mimeType.length <= 150
    ? body.mimeType : "application/octet-stream";
  const upload = presignUpload(app, auth, { content_item: post, name: rec.getString("name"), mimeType: mime });
  if (!upload.url || typeof upload.r2Key !== "string" || !upload.r2Key || upload.r2Key.length > 2048) {
    throw new BadRequestError("Storage did not return an upload ticket.");
  }
  rec.set("upload_key", upload.r2Key);
  rec.set("mime_type", mime);
  app.save(rec);
  // The caller can only confirm this specific record, never submit a raw r2Key.
  return { url: upload.url, ticket: rec.id };
}

function confirmMaterial(app, auth, post, id) {
  materialAccess(app, auth, post, true);
  const rec = materialRecord(app, auth, post, id);
  const kind = rec.getString("kind");
  if (rec.getString("uploaded_by") !== auth.id || (kind !== "pending" && kind !== "file")) {
    throw new NotFoundError("Upload not found.");
  }
  if (kind === "file") return { id: rec.id };
  const created = Date.parse(rec.getString("created").replace(" ", "T"));
  if (!isFinite(created) || Date.now() - created > 24 * 60 * 60 * 1000) throw new BadRequestError("This upload ticket expired. Start the upload again.");
  const r2Key = rec.getString("upload_key");
  const payload = { r2Key: r2Key, name: rec.getString("name") };
  if (directR2()) payload.scope = uploadScope(auth, { item: post, task: "" });
  else {
    const name = suggestedFolder(app, { item: post, task: "" });
    payload.folderId = ensureFolder([name, "Raw materials"].filter(Boolean).join(" - ")) || undefined;
  }
  const file = driveFetch("POST", "/api/files/confirm", payload).file || {};
  if (typeof file.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(file.id) ||
      (directR2() && !/^r2_[a-f0-9]{32}$/.test(file.id))) {
    throw new BadRequestError("Storage returned an invalid file identifier.");
  }
  rec.set("kind", "file");
  rec.set("storage_id", file.id);
  rec.set("size", file.size || 0);
  app.save(rec);
  return { id: rec.id };
}

function addMaterialLink(app, auth, post, body) {
  materialAccess(app, auth, post, true);
  const rec = newMaterial(app, auth, post, body.name, "link");
  const url = typeof body.url === "string" ? body.url.trim() : "";
  // Never fetched or embedded by Orbit. Block non-HTTPS, whitespace and URL
  // credentials rather than exposing a trusted-looking link to a surprising host.
  if (url.length > 2048 || !/^https:\/\/[^/?#@\s\\]+(?:[/?#][^\s\\]*)?$/i.test(url)) {
    throw new BadRequestError("Enter a valid HTTPS link without embedded credentials.");
  }
  rec.set("link_url", url);
  app.save(rec);
  return { id: rec.id };
}

function downloadMaterial(app, auth, post, id) {
  const rec = materialRecord(app, auth, post, id);
  if (rec.getString("kind") !== "file") throw new NotFoundError("File not found.");
  return driveFetch("GET", "/api/files/" + encodeURIComponent(rec.getString("storage_id")) + "/download");
}

function deleteMaterial(app, auth, post, id) {
  materialAccess(app, auth, post, true);
  const rec = materialRecord(app, auth, post, id);
  const kind = rec.getString("kind");
  if (kind === "pending") throw new NotFoundError("Material not found.");
  if (rec.getString("uploaded_by") !== auth.id && !manageStorage(auth)) {
    throw new ForbiddenError("Only the uploader or a manager can remove this material.");
  }
  if (kind === "file") driveFetch("DELETE", "/api/files/" + encodeURIComponent(rec.getString("storage_id")));
  app.delete(rec);
  return { ok: true };
}

function productionStorageConfig() {
  const separateUrl = String($os.getenv("PRODUCTION_R2_ADAPTER_URL") || "").trim().replace(/\/+$/, "");
  const separateKey = String($os.getenv("PRODUCTION_R2_ADAPTER_KEY") || "").trim();
  if (separateUrl || separateKey) {
    // This is an operator-controlled private service origin, never a field
    // from a client, contractor, or particular upload.
    if (!/^https?:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/i.test(separateUrl) ||
        separateKey.length < 32 || /[\u0000-\u0020\u007f]/.test(separateKey)) return null;
    return { url: separateUrl, key: separateKey };
  }
  return directR2() && driveConfigured() ? { url: driveBase(), key: driveKey() } : null;
}
function productionDriveIndexConfig() {
  const origin = String($os.getenv("PRODUCTION_DRIVE_INDEX_URL") || "").trim().replace(/\/+$/, "");
  const key = String($os.getenv("PRODUCTION_DRIVE_INDEX_KEY") || "").trim();
  const required = $os.getenv("PRODUCTION_DRIVE_INDEX_REQUIRED") === "true" || !!(origin || key);
  const valid = /^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?$/i.test(origin) &&
    /^[a-zA-Z0-9_-]{32,128}$/.test(key);
  return { required: required, enabled: valid, origin: origin, key: key };
}
function productionNativeDrive() {
  return driveProvider() === "aquilyn_drive" && driveConfigured();
}
function productionAdapterReady() {
  const index = productionDriveIndexConfig();
  return !!productionStorageConfig() && (!index.required || index.enabled);
}
function productionStorageReady() { return productionNativeDrive() || productionAdapterReady(); }
function productionIndexInDrive(file) {
  const c = productionDriveIndexConfig();
  if (!c.required) return;
  if (!c.enabled) throw new ApiError(502, "Production storage is not ready. Ask the shoot coordinator.");
  let response;
  try {
    response = $http.send({url:c.origin+"/api/integrations/orbit-shoots/index-file",method:"POST",timeout:25,
      headers:{Authorization:"Bearer "+c.key,"Content-Type":"application/json"},body:JSON.stringify(file)});
  } catch (_) {
    throw new ApiError(502, "Could not file the upload in Drive. Select the same file to retry.");
  }
  const saved=response.json||{};
  if (response.statusCode < 200 || response.statusCode >= 300 ||
      typeof saved.id !== "string" || !/^[a-zA-Z0-9_-]{10,80}$/.test(saved.id) || saved.size !== file.size) {
    throw new ApiError(502, "Could not file the upload in Drive. Select the same file to retry or ask the shoot coordinator.");
  }
}
function productionFetch(method, path, body) {
  const c = productionStorageConfig();
  if (!c || (method === "POST" && !productionAdapterReady())) throw new BadRequestError("Production uploads require configured private storage.");
  let response;
  try {
    response = $http.send({ url: c.url + path, method: method, timeout: 92,
      headers: { Authorization: "Bearer " + c.key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined });
  } catch (_) {
    throw new ApiError(502, "Could not reach the Production storage adapter. Try again.");
  }
  if (response.statusCode >= 200 && response.statusCode < 300) return response.json || {};
  const allowed = [400, 404, 409, 410, 413, 429];
  if (allowed.includes(response.statusCode)) {
    const error = response.json && typeof response.json.error === "string" ? response.json.error.slice(0, 200) : "Production storage request could not finish.";
    throw new ApiError(response.statusCode, error);
  }
  throw new ApiError(502, "Production storage is unavailable.");
}
function productionPresign(scope, placement, name, mime, size, shoot) {
  if (productionNativeDrive()) {
    const out = driveFetch("POST","/api/integrations/orbit-shoots/multipart/start",{
      scope, name, mime, size, client:shoot.client, clientName:shoot.clientName,
      shoot:shoot.shoot, shootTitle:shoot.shootTitle
    });
    if (!out || !/^[a-f0-9]{32}$/.test(out.r2Key || "")) throw new ApiError(502, "Drive returned an invalid upload ticket.");
    return {r2Key:"aqs_"+out.r2Key,partSize:out.partSize};
  }
  return productionFetch("POST","/api/shoots/start",{scope,placement,name,mime,size});
}
function productionMultipart(action, scope, ticket, part) {
  if (!["status","part","complete"].includes(action)) throw new BadRequestError("Invalid Production upload action.");
  if (/^aqs_[a-f0-9]{32}$/.test(ticket)) {
    if (!productionNativeDrive()) throw new ApiError(502, "Reconnect Aquilyn Drive to resume this upload.");
    return driveFetch("POST","/api/integrations/orbit-shoots/multipart/"+action,{scope,ticket:ticket.slice(4),part});
  }
  return productionFetch("POST","/api/shoots/"+action,{scope,ticket,part});
}
// Preserve the original signed URL for both R2 layouts; never rewrite the host.
const PRODUCTION_R2_URL = /^https:\/\/(?:[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\.)?[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com\//i;
function productionDownload(id) {
  const native=/^aqshoot_[a-f0-9]{32}$/.test(id);
  if (!native && !/^r2_[a-f0-9]{32}$/.test(id)) throw new NotFoundError("Production file unavailable.");
  if (native && !productionNativeDrive()) throw new NotFoundError("Reconnect Drive to download this file.");
  const out = native ? driveFetch("GET","/api/files/"+id+"/download") : productionFetch("GET","/api/files/"+id+"/download?ttl=60");
  if (typeof out.url !== "string" || !PRODUCTION_R2_URL.test(out.url) ||
      /[\u0000-\u0020\u007f\\#]/.test(out.url)) throw new NotFoundError("Production file unavailable.");
  return out.url;
}
module.exports = {
  productionStorageReady, productionIndexInDrive, productionPresign, productionMultipart, productionDownload,
  presignMaterial, confirmMaterial, addMaterialLink, downloadMaterial, deleteMaterial,
  driveProvider: driveProvider,
  createFolder: createFolder,
  redeemR2Share: redeemR2Share,
  driveConfigured: driveConfigured,
  driveDiagnostics: driveDiagnostics,
  listFolders: listFolders,
  folderOptions: folderOptions,
  ensureFolder: ensureFolder,
  presignUpload: presignUpload,
  confirmUpload: confirmUpload,
  reorderCarousel: reorderCarousel,
  downloadUrl: downloadUrl,
  reviewPreviewUrl: reviewPreviewUrl,
  createShare: createShare,
  deleteAsset: deleteAsset,
  markPublished: markPublished,
};

