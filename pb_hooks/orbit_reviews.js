/// <reference path="../pb_data/types.d.ts" />
const COLLECTION = "client_post_reviews";
const ARCHIVE = "client_post_review_tickets";
const RETAINED_VERSIONS = 8;
const ARCHIVE_TTL_MS = 10 * 60 * 1000;
const SAFE_MEDIA = /^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|ogg))$/;
const ID = /^[a-z0-9]{15}$/i;
const DAY = 86400000;
const dead = () => new NotFoundError("This review link is no longer available.");
const parse = (row, field) => JSON.parse(row.getString(field) || "null");
function teamMayReview(app, auth, post) {
  const roles = auth ? auth.getStringSlice("roles") || [] : [];
  if (roles.includes("admin") || roles.includes("manager")) return;
  if (roles.includes("smm")) {
    const client = get(app, "clients", post.getString("client"));
    if (post.getString("assignee") === auth.id || (client.getStringSlice("assigned_team") || []).includes(auth.id)) return;
  }
  throw new ForbiddenError("An admin, manager or assigned social media manager can manage reviews.");
}
function get(app, collection, id) {
  if (typeof id !== "string" || !ID.test(id)) throw dead();
  try { return app.findRecordById(collection, id); } catch (_) { throw dead(); }
}
// Resolve recipients from the current client/post and the version that was
// actually reviewed. Do not notify the whole workspace or previously removed staff.
function reviewRecipients(app, post, row, snapshot) {
  const client = get(app, "clients", post.getString("client"));
  if (client.id !== snapshot.client) return [];
  const account = client.getString("account_owner");
  const assigned = post.getString("assignee");
  const team = client.getStringSlice("assigned_team") || [];
  const editorUploads = [];
  for (const expected of snapshot.assets) {
    try {
      const record = get(app, "drive_assets", expected.id);
      if (record.getString("content_item") === post.id &&
          record.getString("drive_file_id") === expected.file) editorUploads.push(record.getString("uploaded_by"));
    } catch (_) {}
  }
  const owner = row.getString("created_by");
  const hits = [];
  for (const id of new Set([account, assigned, owner, ...editorUploads])) {
    if (!id) continue;
    let staff;
    try { staff = get(app, "users", id); } catch (_) { continue; }
    if (!staff.getBool("active")) continue;
    const roles = staff.getStringSlice("roles") || [];
    const isEditor = roles.includes("designer") || roles.includes("editor");
    const internal = roles.some((r) => ["admin","manager","smm","copywriter","designer","editor"].includes(r));
    if (((id === account || id === assigned) && internal) ||
        (team.includes(id) && ((isEditor && editorUploads.includes(id)) || (id === owner && roles.includes("smm"))))) hits.push(id);
  }
  return hits;
}
function mayNotifyReviewUser(app, reviewId, userId) {
  try {
    const row = get(app, COLLECTION, reviewId);
    const post = get(app, "content_items", row.getString("content_item"));
    const snapshot = parse(row, "snapshot");
    return !!parse(row, "decision") && reviewRecipients(app, post, row, snapshot).includes(userId);
  } catch (_) { return false; }
}
function storeReviewAlerts(tx, post, row, snapshot, decision) {
  const recipients = reviewRecipients(tx, post, row, snapshot);
  if (!recipients.length) return;
  const outcome = decision.decision === "approved" ? "Client approved" : "Client requested changes on";
  const title = (snapshot.title || "Untitled post").trim().replace(/\s+/g, " ").slice(0, 250);
  const count = decision.comments.length;
  const feedback = (count ? " • " + count + (count === 1 ? " comment" : " comments") : "") + (decision.voice_note ? " • Voice note" : "");
  const version = row.getInt("version");
  const path = "/content/" + post.id + "/review#version-" + version;
  for (const id of recipients) {
    const notice = new Record(tx.findCollectionByNameOrId("notifications"));
    notice.set("user", id);
    notice.set("message", outcome + " " + title + " · V" + version + feedback);
    notice.set("link", path);
    notice.set("read", false);
    tx.save(notice);
    try {
      require(__hooks + "/orbit_review_wubble.js").enqueueReviewWhatsApp(tx, { review_id: row.id, user_id: id, decision: decision.decision,
        post_title: title, version: version, feedback: count, link: path });
    } catch (_) {
      // Outbound transport/config must never block a client response or bell notification.
      console.log("[orbit] Review WhatsApp queue unavailable");
    }
  }
}
function recent(app, postId, limit) {
  return app.findRecordsByFilter(COLLECTION, "content_item = {:post}", "-version", limit, 0, { post: postId });
}
function typeOf(app, post) {
  const id = post.getString("post_type");
  try { return get(app, "post_types", id).getString("name") || "Post"; } catch (_) { return "Post"; }
}
function getAsset(app, post, id) {
  const a = get(app, "drive_assets", id);
  const mime = a.getString("mime_type").toLowerCase();
  if (a.getString("content_item") !== post || a.getString("project_task") ||
      !SAFE_MEDIA.test(mime)) throw dead();
  const file = a.getString("drive_file_id");
  // An adapter returns opaque identifiers, never a caller-provided key or URL.
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(file)) throw dead();
  return { id: a.id, name: a.getString("name"), mime_type: mime, file: file, position: a.getInt("carousel_position") };
}
function statusFor(app, row, snapshot) {
  if (row.getString("revoked_at")) return "revoked";
  const expiry = Date.parse(row.getString("expires_at"));
  if (!Number.isFinite(expiry) || expiry <= Date.now()) return "expired";
  try {
    const post = get(app, "content_items", row.getString("content_item"));
    if (recent(app, post.id, 1)[0]?.id !== row.id ||
        post.getString("client") !== snapshot.client ||
        post.getString("caption") !== snapshot.caption ||
        post.getString("post_type") !== snapshot.type_id ||
        (post.getString("heading") || post.getString("post_concept") || "") !== snapshot.title) return "stale";
    for (const expected of snapshot.assets) {
      const current = getAsset(app, post.id, expected.id);
      if (current.file !== expected.file || current.mime_type !== expected.mime_type || current.position !== expected.position) return "stale";
    }
  } catch (_) { return "stale"; }
  return parse(row, "decision")?.decision || "pending";
}
function summary(app, row, snapshot) {
  return { id: row.id, content_item: row.getString("content_item"), version: row.getInt("version"),
    title: snapshot.title, content_type: snapshot.content_type, status: statusFor(app, row, snapshot),
    expires_at: row.getString("expires_at"), created_at: row.getString("created_at") };
}
function create(app, auth, body) {
  const days = body.expires_in_days === undefined ? 7 : body.expires_in_days;
  if (!Number.isInteger(days) || days < 1 || days > 14) throw new BadRequestError("Choose 1 to 14 days.");
  const ids = body.asset_ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 20 || new Set(ids).size !== ids.length) {
    throw new BadRequestError("Select 1 to 20 different final preview assets.");
  }
  const token = $security.randomString(48);
  let result;
  app.runInTransaction((tx) => {
    const post = get(tx, "content_items", body.content_item);
    teamMayReview(tx, auth, post);
    const client = post.getString("client");
    get(tx, "clients", client);
    const caption = post.getString("caption");
    if (body.caption !== undefined && body.caption !== caption) throw new BadRequestError("Save the caption on the post before creating a review.");
    const snapshot = { client: client, caption: caption, title: post.getString("heading") || post.getString("post_concept") || "",
      type_id: post.getString("post_type"), content_type: typeOf(tx, post), assets: ids.map((id) => getAsset(tx, post.id, id)) };
    const encoded = JSON.stringify(snapshot);
    if (encoded.length > 45000) throw new BadRequestError("The review snapshot is too large.");
    const row = new Record(tx.findCollectionByNameOrId(COLLECTION));
    row.set("content_item", post.id);
    row.set("version", (recent(tx, post.id, 1)[0]?.getInt("version") || 0) + 1);
    row.set("token_hash", $security.sha256(token));
    row.set("snapshot", encoded);
    row.set("created_at", new Date().toISOString());
    row.set("created_by", auth.id);
    row.set("expires_at", new Date(Date.now() + days * DAY).toISOString());
    tx.save(row);
    // One transaction keeps allocation and retention atomic. Deleting only the
    // old review rows also removes their temporary ticket rows through relation
    // cascade; no Drive asset or storage provider is called.
    let excess;
    do {
      excess = tx.findRecordsByFilter(COLLECTION, "content_item = {:post}", "-version", 50, RETAINED_VERSIONS, { post: post.id });
      for (const old of excess) tx.delete(old);
    } while (excess.length === 50);
    result = summary(tx, row, snapshot);
  });
  return { review: result, token: token };
}
function history(app, auth, postId) {
  const post = get(app, "content_items", postId);
  if (!auth || !auth.getBool("active")) throw new ForbiddenError("This account can’t view client feedback.");
  let canManage = false;
  try { teamMayReview(app, auth, post); canManage = true; } catch (_) {}
  const reviewed = recent(app, postId, RETAINED_VERSIONS)
    .map((row) => ({ row: row, snapshot: parse(row, "snapshot") }))
    .filter(({ snapshot }) => snapshot.client === post.getString("client"));
  if (!canManage && !reviewed.some(({ row, snapshot }) => reviewRecipients(app, post, row, snapshot).includes(auth.id))) {
    throw new ForbiddenError("Only the assigned team and account owner can view this feedback.");
  }
  return { can_manage: canManage, reviews: reviewed.map(({ row, snapshot }) => {
    const result = summary(app, row, snapshot);
    result.assets = snapshot.assets.map((asset) => ({ id: asset.id, name: asset.name }));
    result.decision = parse(row, "decision");
    result.created_by = row.getString("created_by");
    result.revoked_at = row.getString("revoked_at") || null;
    return result;
  }) };
}
function revoke(app, auth, id) {
  app.runInTransaction((tx) => {
    const row = get(tx, COLLECTION, id);
    teamMayReview(tx, auth, get(tx, "content_items", row.getString("content_item")));
    if (!row.getString("revoked_at")) {
      row.set("revoked_at", new Date().toISOString());
      tx.save(row);
    }
  });
  return { ok: true, status: "revoked" };
}
function viaToken(app, token) {
  if (!/^[A-Za-z0-9]{48}$/.test(token)) throw dead();
  try { return app.findFirstRecordByFilter(COLLECTION, "token_hash = {:hash}", { hash: $security.sha256(token) }); }
  catch (_) { throw dead(); }
}
function portalClient(app, token) {
  return require(__hooks + "/orbit_portal.js").portalByToken(app, token).getString("client");
}
function select(app, access) {
  const row = access.portal ? get(app, COLLECTION, access.id) : viaToken(app, access.token);
  const snapshot = parse(row, "snapshot");
  if (access.portal && snapshot.client !== portalClient(app, access.token)) throw dead();
  const result = summary(app, row, snapshot);
  if (result.status === "revoked" || result.status === "expired") throw dead();
  return { row: row, snapshot: snapshot, result: result };
}
function previewBase(access) {
  return access.portal ? "/api/orbit/portal/" + encodeURIComponent(access.token) + "/reviews/" + access.id + "/preview/"
    : "/api/orbit/review/" + encodeURIComponent(access.token) + "/preview/";
}
function detail(app, access) {
  const { row, snapshot, result } = select(app, access);
  const superseded = result.status === "stale";
  if (superseded && !mayReadSuperseded(app, row, snapshot)) {
    return { ...result, title: "", content_type: "Post", caption: "", assets: [], decision: null, read_only: true };
  }
  const base = previewBase(access);
  return { ...result, ...(superseded ? { read_only: true } : {}), caption: snapshot.caption, assets: snapshot.assets.map((a) =>
    ({ id: a.id, name: a.name, mime_type: a.mime_type, preview_url: base + a.id })),
    decision: parse(row, "decision") };
}
function grid(app, token) {
  const client = portalClient(app, token);
  const rows = app.findRecordsByFilter(COLLECTION, "content_item.client = {:client}", "-created_at,-version", 120, 0, { client: client });
  const seen = new Set();
  const reviews = [];
  for (const row of rows) {
    const postId = row.getString("content_item");
    if (seen.has(postId)) continue;
    seen.add(postId);
    const snapshot = parse(row, "snapshot");
    if (snapshot.client !== client) continue;
    const result = summary(app, row, snapshot);
    if (["expired", "revoked", "stale"].includes(result.status)) continue;
    const cover = snapshot.assets.find((a) => a.mime_type.startsWith("image/")) || snapshot.assets[0];
    if (cover) result.cover_mime_type = cover.mime_type;
    if (cover) result.cover_url = previewBase({ portal: true, token: token, id: row.id }) + cover.id;
    reviews.push(result);
  }
  return { reviews: reviews };
}
function text(value, max, label) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw new BadRequestError(label + " is required and must be at most " + max + " characters.");
  }
  return value.trim();
}
function commentsFor(body, assets) {
  const raw = body.comments === undefined ? [] : body.comments;
  if (!Array.isArray(raw) || raw.length > 10) throw new BadRequestError("Add at most 10 comments.");
  return raw.map((comment) => {
    if (!comment || typeof comment !== "object") throw new BadRequestError("Invalid comment.");
    const out = { text: text(comment.text, 1200, "Comment"), created_at: new Date().toISOString() };
    if (comment.asset_id != null) {
      const a = assets.find((v) => v.id === comment.asset_id);
      if (!a) throw new BadRequestError("Comment on an asset in this review.");
      out.asset_id = a.id;
      if (comment.timestamp_seconds != null) {
        const time = comment.timestamp_seconds;
        if (!a.mime_type.startsWith("video/") || typeof time !== "number" || !Number.isFinite(time) || time < 0 || time > 86400) {
          throw new BadRequestError("A valid timestamp can only be added to a video.");
        }
        out.timestamp_seconds = Math.round(time * 1000) / 1000;
      }
    } else if (comment.timestamp_seconds != null) throw new BadRequestError("Select a video before adding a timestamp.");
    return out;
  });
}
function decide(app, access, body, voiceFile) {
  let decision;
  app.runInTransaction((tx) => {
    const { row, snapshot, result } = select(tx, access);
    if (result.status !== "pending") throw new ApiError(409, "This review was superseded or already answered.");
    if (!["approved", "changes_requested"].includes(body.decision)) throw new BadRequestError("Choose approve or request changes.");
    const comments = commentsFor(body, snapshot.assets);
    if (voiceFile && body.decision !== "changes_requested") throw new BadRequestError("Voice notes are only available for change requests.");
    if (body.decision === "changes_requested" && !comments.length && !voiceFile) throw new BadRequestError("Explain what should change or add a voice note.");
    let voiceAnchor = null;
    if (voiceFile) {
      if (!Number.isFinite(voiceFile.size) || voiceFile.size < 1 || voiceFile.size > 2097152) {
        throw new BadRequestError("Record a voice note under 2 MB.");
      }
      const a = body.voice_anchor || {};
      if (!a || typeof a !== "object" || Array.isArray(a)) throw new BadRequestError("Invalid voice note anchor.");
      const [point] = commentsFor({ comments: [{ text: "Voice note", asset_id: a.asset_id, timestamp_seconds: a.timestamp_seconds }] }, snapshot.assets);
      voiceAnchor = {};
      if (point.asset_id) voiceAnchor.asset_id = point.asset_id;
      if (typeof point.timestamp_seconds === "number") voiceAnchor.timestamp_seconds = point.timestamp_seconds;
      row.set("voice_note", voiceFile);
    }
    decision = { decision: body.decision, reviewer_name: "Client", reviewer_kind: "client",
      decided_at: new Date().toISOString(), comments: comments, ...(voiceAnchor ? { voice_note: voiceAnchor } : {}) };
    row.set("decision", JSON.stringify(decision));
    tx.save(row);
    storeReviewAlerts(tx, get(tx, "content_items", row.getString("content_item")), row, snapshot, decision);
  });
  return { status: decision.decision, decision: decision };
}
function teamVoiceFile(app, auth, id) {
  const row = get(app, COLLECTION, id);
  const item = row.getString("content_item");
  const filename = row.getString("voice_note");
  if (!/^[a-z0-9_.-]+\.(?:m4a|mp4|webm|ogg)$/i.test(filename)) throw dead();
  const data = history(app, auth, item);
  if (!data.reviews.some((review) => review.id === row.id && review.decision?.voice_note)) throw dead();
  return { key: row.baseFilesPath() + "/" + filename, name: "review-voice-" + row.getInt("version") + filename.slice(filename.lastIndexOf(".")) };
}
function preview(app, access, id) {
  const { row, snapshot, result } = select(app, access);
  if (result.status === "stale" && !mayReadSuperseded(app, row, snapshot)) throw dead();
  const asset = snapshot.assets.find((a) => a.id === id);
  if (!asset) throw dead();
  return require(__hooks + "/orbit_drive.js").reviewPreviewUrl(asset.file);
}
// The original link may show a superseded version only while still valid
// and only if the exact saved final objects still belong to the same client.
// A stale current proof (edited before a new version is issued) stays hidden.
function mayReadSuperseded(app, row, snapshot) {
  try {
    const post = get(app, "content_items", row.getString("content_item"));
    if (post.getString("client") !== snapshot.client) return false;
    const versions = recent(app, post.id, RETAINED_VERSIONS);
    return versions[0]?.id !== row.id && versions.some((v) => v.id === row.id) &&
      snapshot.assets.every((a) => archiveAssetAvailable(app, post, a));
  } catch (_) { return false; }
}
function scopedArchive(app, id, auth) {
  if (!auth || !auth.getBool("active")) throw new ForbiddenError("An active team account is required.");
  const row = get(app, COLLECTION, id);
  const post = get(app, "content_items", row.getString("content_item"));
  teamMayReview(app, auth, post);
  const snapshot = parse(row, "snapshot");
  // Never expose a previous client's snapshot when a post is reassigned.
  if (post.getString("client") !== snapshot.client ||
      !recent(app, post.id, RETAINED_VERSIONS).some((version) => version.id === row.id)) throw dead();
  return { row: row, post: post, snapshot: snapshot };
}
function mintArchive(app, auth, id) {
  const token = $security.randomString(48);
  const expires = new Date(Date.now() + ARCHIVE_TTL_MS).toISOString();
  app.runInTransaction((tx) => {
    const scope = scopedArchive(tx, id, auth);
    // Expired tickets are useless; sweep only these disposable records.
    const now = new Date().toISOString();
    for (const old of tx.findRecordsByFilter(ARCHIVE, "expires_at <= {:now}", "expires_at", 100, 0, { now: now })) {
      tx.delete(old);
    }
    const grant = new Record(tx.findCollectionByNameOrId(ARCHIVE));
    grant.set("review", scope.row.id);
    grant.set("issued_to", auth.id);
    grant.set("token_hash", $security.sha256(token));
    grant.set("expires_at", expires);
    tx.save(grant);
  });
  return { token: token, expires_at: expires };
}
function viaArchive(app, token) {
  if (!/^[A-Za-z0-9]{48}$/.test(token)) throw dead();
  try {
    const grant = app.findFirstRecordByFilter(ARCHIVE, "token_hash = {:hash}", { hash: $security.sha256(token) });
    const expires = Date.parse(grant.getString("expires_at"));
    if (!Number.isFinite(expires) || expires <= Date.now()) throw dead();
    const auth = get(app, "users", grant.getString("issued_to"));
    return { ...scopedArchive(app, grant.getString("review"), auth), expires_at: grant.getString("expires_at") };
  } catch (_) { throw dead(); }
}
function archiveAssetAvailable(app, post, expected) {
  try {
    const current = getAsset(app, post.id, expected.id);
    // Reordering/renaming the unchanged file never alters archived order and
    // labels. A removed/replaced/reparented file is never fetched via history.
    return current.file === expected.file && current.mime_type === expected.mime_type;
  } catch (_) { return false; }
}
function archivedDetail(app, token) {
  const { row, post, snapshot, expires_at } = viaArchive(app, token);
  const base = "/api/orbit/review-archive/" + encodeURIComponent(token) + "/preview/";
  return { ...summary(app, row, snapshot), read_only: true, archived_until: expires_at,
    caption: snapshot.caption, assets: snapshot.assets.map((a) =>
      ({ id: a.id, name: a.name, mime_type: a.mime_type, preview_url: base + a.id,
        available: archiveAssetAvailable(app, post, a) })),
    decision: parse(row, "decision") };
}
function archivedPreview(app, token, id) {
  const { post, snapshot } = viaArchive(app, token);
  const asset = snapshot.assets.find((a) => a.id === id);
  if (!asset || !archiveAssetAvailable(app, post, asset)) throw dead();
  return require(__hooks + "/orbit_drive.js").reviewPreviewUrl(asset.file);
}
module.exports = { create, history, revoke, detail, grid, decide, preview, mintArchive, archivedDetail, archivedPreview, mayNotifyReviewUser, teamVoiceFile };
