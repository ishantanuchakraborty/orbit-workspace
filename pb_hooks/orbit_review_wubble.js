/// <reference path="../pb_data/types.d.ts" />
// Outbox for opt-in, role-scoped team review alerts. Never runs a transport
// inside a review transaction and never copies a caption/comment into WhatsApp.
const QUEUE = "review_wubble_queue";
const NAMED_APPROVED = "orbit_review_approved_v2";
const NAMED_CHANGES = "orbit_review_changes_needed_v2";
const ID = /^[a-z0-9]{15}$/;
const PREFERENCE = "review_whatsapp_alerts";
const CONSENT_PHONE = "review_whatsapp_phone_hash";
const INTERNAL = ["admin", "manager", "smm", "copywriter", "designer", "editor"];
const MAX_AGE = 60 * 60 * 1000;
const INTERRUPTED = 5 * 60 * 1000;
const env = (name) => String($os.getenv(name) || "").trim();
const originPattern = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?::[0-9]{1,5})?$/i;
const template = (value) => /^[a-z0-9_]{1,100}$/.test(value);
const decisionOk = (value) => value === "approved" || value === "changes_requested";
const date = (value) => new Date(value).toISOString();
function legacyIds() {
  return new Set(env("REVIEW_WUBBLE_USER_IDS").split(",").map((value) => value.trim()).filter((id) => ID.test(id)));
}
function config() {
  if (env("REVIEW_WUBBLE_ENABLED") !== "true") return null;
  const url = env("WUBBLE_WEBHOOK_URL");
  const key = env("WUBBLE_API_KEY");
  const origin = env("ORBIT_PUBLIC_URL");
  const approved = env("WUBBLE_TMPL_REVIEW_APPROVED");
  const changes = env("WUBBLE_TMPL_REVIEW_CHANGES");
  const ids = legacyIds();
  const suffix = "/api/v1/send";
  if (!originPattern.test(origin) || !url.endsWith(suffix) || !originPattern.test(url.slice(0, -suffix.length)) ||
      !key || /[\u0000-\u0020\u007f]/.test(key) || !template(approved) || !template(changes) || approved === changes) return null;
  // The supported named templates have exactly three variables. Reject a mix
  // rather than sending a client name into a legacy two-variable template.
  const touchesNamedPair = [approved, changes].some((name) => name === NAMED_APPROVED || name === NAMED_CHANGES);
  const includeClient = approved === NAMED_APPROVED && changes === NAMED_CHANGES;
  if (touchesNamedPair && !includeClient) return null;
  return { url: url, key: key, origin: origin, approved: approved, changes: changes, ids: ids, includeClient: includeClient };
}
function find(app, collection, id) {
  if (typeof id !== "string" || !ID.test(id)) return null;
  try { return app.findRecordById(collection, id); } catch (_) { return null; }
}
function lookup(app, collection, filter, params) {
  try { return app.findFirstRecordByFilter(collection, filter, params); } catch (_) { return null; }
}
function decoded(row, field) {
  try { return JSON.parse(row.getString(field) || "null"); } catch (_) { return null; }
}
function activeNumber(user) {
  if (!user || !user.getBool("active")) return "";
  const raw = user.getString("whatsapp_number").trim();
  if (!/^\+[0-9 ().-]+$/.test(raw)) return "";
  const clean = "+" + raw.replace(/\D/g, "");
  return /^\+[1-9][0-9]{7,14}$/.test(clean) ? clean : "";
}
function consentHash(user, phone) {
  // The stored opt-in follows the exact confirmed work number, not a future
  // edit to that user's contact. This digest is not the outbox fingerprint.
  return $security.sha256("orbit-review-consent-v1\u0000" + user.id + "\u0000" + phone);
}
function optedIn(c, user, phone) {
  if (!user || !phone) return false;
  const selected = user.getString(PREFERENCE);
  if (selected === "on") return user.getString(CONSENT_PHONE) === consentHash(user, phone);
  if (selected === "off") return false;
  return !selected && c.ids.has(user.id);
}
function staffForSetting(app, actor, id) {
  const roles = actor?.getStringSlice("roles") || [];
  if (!actor?.getBool("active") || !roles.some((role) => INTERNAL.includes(role)) ||
      (actor.id !== id && !roles.includes("admin") && !roles.includes("manager"))) {
    throw new ForbiddenError("You can manage only your own review alerts.");
  }
  const user = find(app, "users", id);
  const staffRoles = user?.getStringSlice("roles") || [];
  if (!user || !staffRoles.some((role) => INTERNAL.includes(role))) throw new NotFoundError("Staff record not found.");
  return user;
}
function preferenceView(user) {
  const selected = user.getString(PREFERENCE);
  const phone = activeNumber(user);
  const legacy = legacyIds();
  return {
    preference: selected === "on" || selected === "off" ? selected : "unset",
    legacy_opt_in: !selected && legacy.has(user.id),
    has_active_work_number: !!phone,
    consent_matches_number: selected === "on" && !!phone && user.getString(CONSENT_PHONE) === consentHash(user, phone),
    transport_enabled: env("REVIEW_WUBBLE_ENABLED") === "true",
    transport_configured: !!config(),
  };
}
function readStaffPreference(app, actor, id) {
  return preferenceView(staffForSetting(app, actor, id));
}
function setStaffPreference(app, actor, id, body) {
  if (body.preference !== "on" && body.preference !== "off") throw new BadRequestError("Choose On or Off.");
  if (body.preference === "on" && body.consent !== true) throw new BadRequestError("Confirm the staff member opted in at their saved work number.");
  let state;
  app.runInTransaction((tx) => {
    const user = staffForSetting(tx, actor, id);
    const phone = activeNumber(user);
    if (body.preference === "on" && !phone) throw new BadRequestError("An active account and a valid work WhatsApp number are required.");
    user.set(PREFERENCE, body.preference);
    user.set(CONSENT_PHONE, body.preference === "on" ? consentHash(user, phone) : "");
    tx.save(user);
    if (body.preference === "off") {
      const queued = tx.findRecordsByFilter(QUEUE, "recipient = {:id} && state = 'queued'", "", 0, 0, { id: id });
      const now = date(Date.now());
      for (const row of queued) {
        row.set("state", "skipped");
        row.set("result_code", "preference_off");
        row.set("finished_at", now);
        tx.save(row);
      }
    }
    state = preferenceView(user);
  });
  return state;
}
function protectPreferenceFields(event, creating) {
  if (event.auth?.collection().name === "_superusers") return;
  for (const key of [PREFERENCE, CONSENT_PHONE]) {
    const previous = creating ? "" : event.record.original().getString(key);
    if (event.record.getString(key) !== previous) throw new BadRequestError("Use Team → Review alerts on WhatsApp to change this preference.");
  }
}
function fingerprint(c, phone) {
  return $security.sha256(c.key + "\u0000" + phone);
}
function reviewContext(app, id, kind, version) {
  if (!decisionOk(kind) || !Number.isSafeInteger(version) || version < 1) return null;
  const review = find(app, "client_post_reviews", id);
  if (!review || review.getInt("version") !== version || review.getString("revoked_at")) return null;
  const snapshot = decoded(review, "snapshot");
  const decision = decoded(review, "decision");
  if (!snapshot || !decision || decision.decision !== kind) return null;
  const post = find(app, "content_items", review.getString("content_item"));
  if (!post || post.getString("archived_at") || post.getString("client") !== snapshot.client) return null;
  const client = find(app, "clients", snapshot.client);
  if (!client || client.getString("archived_at")) return null;
  return { review: review, post: post, clientId: snapshot.client, path: "/content/" + post.id + "/review#version-" + version };
}
function mayNotify(app, user, scope) {
  // Lazy lookup avoids a circular module load: review routes only enqueue.
  const authorize = require(__hooks + "/orbit_reviews.js").mayNotifyReviewUser;
  return typeof authorize === "function" && authorize(app, scope.review.id, user.id) === true;
}
function enqueueReviewWhatsApp(tx, data) {
  try {
    const c = config();
    if (!c || !data) return false;
    const scope = reviewContext(tx, data.review_id, data.decision, data.version);
    if (!scope || data.link !== scope.path) return false;
    const user = find(tx, "users", data.user_id);
    const phone = activeNumber(user);
    if (!optedIn(c, user, phone) || !mayNotify(tx, user, scope)) return false;
    const phoneHash = fingerprint(c, phone);
    if (lookup(tx, QUEUE, "review = {:review} && (recipient = {:user} || number_hash = {:number})",
        { review: data.review_id, user: data.user_id, number: phoneHash })) return false;
    const row = new Record(tx.findCollectionByNameOrId(QUEUE));
    row.set("review", data.review_id);
    row.set("recipient", data.user_id);
    row.set("number_hash", phoneHash);
    row.set("decision", data.decision);
    row.set("version", data.version);
    row.set("state", "queued");
    row.set("created_at", date(Date.now()));
    tx.save(row);
    return true;
  } catch (_) {
    // Wubble must not block client approval or internal notifications. This
    // diagnostic intentionally contains no phone, links, user IDs, or secrets.
    console.log("[orbit] could not queue a review WhatsApp notification");
    return false;
  }
}
function finish(app, id, outcome, reason, now) {
  app.runInTransaction((tx) => {
    const row = find(tx, QUEUE, id);
    if (!row || row.getString("state") !== "sending") return;
    row.set("state", outcome);
    row.set("result_code", reason);
    row.set("finished_at", date(now));
    tx.save(row);
  });
}
function claim(app, id, c, now) {
  let request = null;
  app.runInTransaction((tx) => {
    const row = find(tx, QUEUE, id);
    if (!row || row.getString("state") !== "queued") return;
    const created = Date.parse(row.getString("created_at"));
    const user = find(tx, "users", row.getString("recipient"));
    const phone = activeNumber(user);
    const kind = row.getString("decision");
    const version = row.getInt("version");
    const scope = reviewContext(tx, row.getString("review"), kind, version);
    if (!Number.isFinite(created) || now - created >= MAX_AGE || !scope || !optedIn(c, user, phone) ||
        fingerprint(c, phone) !== row.getString("number_hash") || !mayNotify(tx, user, scope)) {
      row.set("state", "skipped");
      row.set("result_code", "outdated_or_ineligible");
      row.set("finished_at", date(now));
      tx.save(row);
      return;
    }
    const params = [String(version), c.origin + scope.path];
    if (c.includeClient) {
      const client = find(tx, "clients", scope.clientId);
      const label = client && client.getString("brand_name").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
      if (!label || label.length > 120) {
        row.set("state", "skipped");
        row.set("result_code", "client_label_unavailable");
        row.set("finished_at", date(now));
        tx.save(row);
        return;
      }
      params.unshift(label);
    }
    row.set("state", "sending");
    row.set("attempted_at", date(now));
    tx.save(row);
    request = { phone: phone, message_type: "template",
      template_name: kind === "approved" ? c.approved : c.changes,
      template_params: params };
  });
  return request;
}
function flushReviewWhatsApp(app, now = Date.now(), send = (request) => $http.send(request)) {
  const c = config();
  if (!c) return;
  const interrupted = app.findRecordsByFilter(QUEUE, "state = 'sending' && attempted_at <= {:cutoff}", "attempted_at", 32, 0,
    { cutoff: date(now - INTERRUPTED) });
  for (const row of interrupted) finish(app, row.id, "uncertain", "interrupted", now);
  const due = app.findRecordsByFilter(QUEUE, "state = 'queued'", "created_at,id", 8, 0);
  for (const row of due) {
    let request;
    try { request = claim(app, row.id, c, now); }
    catch (_) { console.log("[orbit] could not claim a review WhatsApp notification"); continue; }
    if (!request) continue;
    let state = "uncertain";
    let reason = "network";
    try {
      const res = send({ url: c.url, method: "POST", timeout: 8,
        headers: { Authorization: "Bearer " + c.key, "Content-Type": "application/json" },
        body: JSON.stringify(request) });
      const status = res.statusCode;
      reason = Number.isInteger(status) ? "http_" + status : "unknown_response";
      const result = res.json;
      if (status >= 200 && status < 300 && !(result && (result.success === false || result.ok === false || result.error || ["failed", "error"].includes(result.status)))) {
        // This is acknowledgement by Wubble, not WhatsApp delivery.
        state = "accepted";
      } else if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        state = "rejected";
      }
    } catch (_) { /* A timeout might have sent successfully; never retry. */ }
    try { finish(app, row.id, state, reason, Date.now()); }
    catch (_) { console.log("[orbit] could not record review WhatsApp acknowledgement"); }
  }
}
module.exports = { enqueueReviewWhatsApp, flushReviewWhatsApp, readStaffPreference, setStaffPreference, protectPreferenceFields };
