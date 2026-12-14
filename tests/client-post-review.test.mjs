import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const css = (s) => s.repeat(15);
const ids = { post: css("p"), client: css("c"), wrong: css("w"), video: css("v"), slide: css("s"), raw: css("r"), other: css("o") };
class NotFound extends Error {}
class Forbidden extends Error {}
class Bad extends Error {}
class Api extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function fixture() {
  let tokenCount = 0;
  const sha256 = (value) => createHash("sha256").update(value).digest("hex");
  const callbacks = {};
  const portal = (app, token) => {
    if (token === "valid-client-portal-token") return new Row("client_portals", { client: ids.client });
    if (token === "different-client-portal-token") return new Row("client_portals", { client: ids.wrong });
    throw new NotFound();
  };
  const reviewsCode = readFileSync(new URL("../pb_hooks/orbit_reviews.js", import.meta.url), "utf8");
  const routesCode = readFileSync(new URL("../pb_hooks/orbit_reviews.pb.js", import.meta.url), "utf8") +
    readFileSync(new URL("../pb_hooks/orbit_review_archive.pb.js", import.meta.url), "utf8");
  class Row {
    constructor(collection, value = {}) { this.collection = collection; this.fields = value; this.id = value.id || (++tokenCount).toString().padStart(15, "0"); }
    getString(field) { return this.fields[field] || ""; }
    getStringSlice(field) { return this.fields[field] || []; }
    getBool(field) { return this.fields[field] === true; }
    getInt(field) { return Number(this.fields[field]) || 0; }
    set(field, value) { this.fields[field] = value; }
  }
  const rows = {
    content_items: [new Row("content_items", { id: ids.post, client: ids.client, title: "First", caption: "Saved exact caption\n#example", stage: "final_review" })],
    clients: [new Row("clients", { id: ids.client, assigned_team: ["attached-smm"] })],
    drive_assets: [
      new Row("drive_assets", { id: ids.video, content_item: ids.post, mime_type: "video/mp4", drive_file_id: "video-fixture", name: "v.mp4" }),
      new Row("drive_assets", { id: ids.slide, content_item: ids.post, mime_type: "image/png", drive_file_id: "slide-fixture", name: "one.png", carousel_position: 1 }),
      new Row("drive_assets", { id: ids.other, content_item: ids.wrong, mime_type: "image/png", drive_file_id: "different-post", name: "no.png" }),
    ],
    post_materials: [new Row("post_materials", { id: ids.raw, content_item: ids.post, mime_type: "image/png" })],
    client_post_reviews: [],
    client_post_review_tickets: [],
    users: [new Row("users", { id: css("a"), roles: ["admin"], active: true })],
    notifications: [],
    queued: [],
  };
  const app = {
    runInTransaction: (cb) => cb(app),
    findCollectionByNameOrId: (name) => name,
    delete: (r) => {
      rows[r.collection] = rows[r.collection].filter((x) => x !== r);
      if (r.collection === "client_post_reviews") {
        rows.client_post_review_tickets = rows.client_post_review_tickets.filter((x) => x.fields.review !== r.id);
      }
    },
    save: (r) => { if (!rows[r.collection].includes(r)) rows[r.collection].push(r); },
    findRecordById: (collection, id) => { const row = rows[collection]?.find((r) => r.id === id); if (!row) throw new NotFound(); return row; },
    findFirstRecordByFilter: (collection, _, fields) => {
      const r = rows[collection].find((x) => x.fields.token_hash === fields.hash);
      if (!r) throw new NotFound();
      return r;
    },
    findRecordsByFilter: (collection, _, sort, limit, offset, { post, client, now }) => rows[collection]
      .filter((r) => now ? r.fields.expires_at <= now : post ? r.fields.content_item === post : client === rows.content_items[0].fields.client)
      .sort((a, b) => b.fields.version - a.fields.version).slice(offset, offset + limit),
  };
  const mod = { exports: {} };
  new Function("module", "Record", "NotFoundError", "ForbiddenError", "BadRequestError", "ApiError", "$security", "require", "__hooks", reviewsCode)(
    mod, Row, NotFound, Forbidden, Bad, Api, { sha256, randomString: () => (++tokenCount).toString().padStart(48, "0") },
    (file) => file.endsWith("orbit_portal.js") ? { portalByToken: portal } :
      file.endsWith("orbit_review_wubble.js") ? { enqueueReviewWhatsApp: (_app, notice) => rows.queued.push(notice) } : { reviewPreviewUrl: (fileId) => "https://preview.example/" + fileId }, "/test"
  );
  new Function("routerAdd", "$apis", "require", "__hooks", routesCode)(
    (method, path, cb, guard) => { callbacks[method + " " + path] = { cb, guard }; },
    { requireAuth: () => "auth", skipSuccessActivityLog: () => "private", bodyLimit: () => "cap" }, (path) => path.endsWith("orbit_review_voice.js") ? { decisionInput: (e) => ({ body: e.requestInfo().body }) } : mod.exports, "/test"
  );
  const admin = rows.users[0];
  const request = (route, params = {}, payload = {}, auth = null) => {
    const { cb, guard } = callbacks[route];
    if (guard === "auth" && !auth) throw new Forbidden();
    const headers = {};
    return cb({ app, auth, request: { pathValue: (key) => params[key] },
      response: { header: () => ({ set: (key, value) => { headers[key] = value; } }) },
      requestInfo: () => ({ body: payload }), json: (code, body) => ({ code, body, headers }), redirect: (code, url) => ({ code, url, headers }) });
  };
  return { rows, request, admin, sha256, drive: mod.exports, Row };
}

test("private review routes enforce ownership and immutable version scope", () => {
  const { request, rows, admin, sha256 } = fixture();
  const create = (body = {}, auth = admin) => request("POST /api/orbit/reviews", {}, { content_item: ids.post, asset_ids: [ids.slide, ids.video], ...body }, auth);
  const get = (token) => request("GET /api/orbit/review/{token}", { token }).body;
  const decide = (token, body) => request("POST /api/orbit/review/{token}/decision", { token }, body).body;
  const normal = { decision: "approved" };
  assert.throws(() => create({}, null), Forbidden);
  assert.throws(() => create({}, { getStringSlice: () => ["designer"] }), Forbidden);
  assert.throws(() => create({}, { id: "other", getStringSlice: () => ["smm"] }), Forbidden);
  assert.throws(() => create({ asset_ids: [ids.raw] }), NotFound);
  assert.throws(() => create({ asset_ids: [ids.other] }), NotFound);
  assert.throws(() => create({ caption: "unsaved" }), Bad);
  assert.throws(() => get("bad"), NotFound);
  const a = create({}, { id: "attached-smm", getStringSlice: () => ["smm"] }).body;
  assert.equal(rows.client_post_reviews[0].fields.token_hash, sha256(a.token));
  assert.ok(!JSON.stringify(rows.client_post_reviews[0]).includes(a.token));
  assert.equal(get(a.token).caption, "Saved exact caption\n#example");
  assert.deepEqual(get(a.token).assets.map((x) => x.id), [ids.slide, ids.video]);
  assert.equal(get(a.token).assets[0].file, undefined);
  const valid = { token: "valid-client-portal-token", reviewId: a.review.id };
  const foreign = { token: "different-client-portal-token", reviewId: a.review.id };
  assert.throws(() => request("GET /api/orbit/portal/{token}/reviews/{reviewId}", foreign), NotFound);
  const listing = request("GET /api/orbit/portal/{token}/reviews", valid).body;
  assert.equal(listing.reviews.length, 1);
  assert.equal(listing.reviews[0].caption, undefined);
  assert.ok(!JSON.stringify(listing).includes(a.token));
  assert.equal(request("GET /api/orbit/portal/{token}/reviews/{reviewId}", valid).body.version, 1);
  assert.throws(() => request("GET /api/orbit/review/{token}/preview/{assetId}", { token: a.token, assetId: ids.raw }), NotFound);
  assert.equal(request("GET /api/orbit/review/{token}/preview/{assetId}", { token: a.token, assetId: ids.video }).code, 302);
  assert.throws(() => decide(a.token, { ...normal, comments: [{ text: "Bad timestamp", asset_id: ids.slide, timestamp_seconds: 3 }] }), Bad);
  const outcome = decide(a.token, { ...normal, decision: "changes_requested", comments: [{ text: "Tighten start", asset_id: ids.video, timestamp_seconds: 3.5 }] });
  assert.equal(outcome.decision.comments[0].timestamp_seconds, 3.5);
  assert.equal(outcome.decision.reviewer_name, "Client");
  assert.equal(outcome.decision.reviewer_kind, "client");
  assert.throws(() => decide(a.token, normal), { status: 409 });
  assert.equal(rows.content_items[0].fields.stage, "final_review");
  const b = create().body;
  assert.equal(get(a.token).status, "stale");
  assert.equal(get(a.token).assets.length, 2);
  assert.equal(get(a.token).read_only, true);
  assert.throws(() => decide(a.token, normal), { status: 409 });
  rows.content_items[0].set("caption", "new draft");
  assert.throws(() => decide(b.token, normal), { status: 409 });
  rows.content_items[0].set("caption", "Saved exact caption\n#example");
  const c = create().body;
  rows.drive_assets[1].set("carousel_position", 2);
  assert.equal(get(c.token).status, "stale");
  request("POST /api/orbit/reviews/{id}/revoke", { id: c.review.id }, {}, admin);
  assert.throws(() => get(c.token), NotFound);
  const d = create().body;
  rows.client_post_reviews.at(-1).set("expires_at", "2020-01-01T00:00:00.000Z");
  assert.throws(() => get(d.token), NotFound);
});

test("history tickets are read only, preserve exact values, and trim only older review rows", () => {
  const { request, rows, admin, sha256 } = fixture();
  const create = () => request("POST /api/orbit/reviews", {}, { content_item: ids.post, asset_ids: [ids.video, ids.slide] }, admin).body;
  const mint = (id, auth = admin) => request("POST /api/orbit/reviews/{id}/archive", { id }, {}, auth).body;
  const archive = (token) => request("GET /api/orbit/review-archive/{token}", { token }).body;
  const stream = (token, assetId) => request("GET /api/orbit/review-archive/{token}/preview/{assetId}", { token, assetId });
  const a = create();
  request("POST /api/orbit/review/{token}/decision", { token: a.token }, { decision: "approved" });
  request("POST /api/orbit/reviews/{id}/revoke", { id: a.review.id }, {}, admin);
  assert.throws(() => mint(a.review.id, null), Forbidden);
  assert.throws(() => mint(a.review.id, { id: css("n"), getStringSlice: () => ["smm"], getBool: () => true }), Forbidden);
  const granted = mint(a.review.id);
  assert.notEqual(granted.token, a.token);
  assert.equal(rows.client_post_review_tickets[0].fields.token_hash, sha256(granted.token));
  assert.throws(() => archive(a.token), NotFound);
  assert.throws(() => request("GET /api/orbit/review/{token}", { token: granted.token }), NotFound);
  assert.throws(() => request("GET /api/orbit/review/{token}", { token: a.token }), NotFound);
  assert.throws(() => request("POST /api/orbit/review/{token}/decision", { token: granted.token }, { decision: "approved" }), NotFound);
  assert.equal(archive(granted.token).read_only, true);
  assert.equal(archive(granted.token).status, "revoked");
  assert.equal(archive(granted.token).decision.decision, "approved");
  assert.deepEqual(archive(granted.token).assets.map(x => x.id), [ids.video, ids.slide]);
  rows.content_items[0].set("caption", "Version two");
  rows.drive_assets[1].set("carousel_position", 99);
  const b = create();
  assert.equal(archive(granted.token).caption, "Saved exact caption\n#example");
  assert.equal(stream(granted.token, ids.slide).url, "https://preview.example/slide-fixture");
  rows.drive_assets[1].set("drive_file_id", "replacement");
  assert.equal(archive(granted.token).assets[1].available, false);
  assert.throws(() => stream(granted.token, ids.slide), NotFound);
  assert.throws(() => stream(granted.token, ids.other), NotFound);
  rows.content_items[0].set("client", ids.wrong);
  assert.throws(() => mint(a.review.id), NotFound);
  assert.throws(() => archive(granted.token), NotFound);
  assert.deepEqual(request("GET /api/orbit/reviews/{postId}", { postId: ids.post }, {}, admin).body.reviews, []);
  rows.content_items[0].set("client", ids.client);
  admin.set("roles", ["designer"]);
  assert.throws(() => archive(granted.token), NotFound);
  admin.set("roles", ["admin"]);
  admin.set("active", false);
  assert.throws(() => archive(granted.token), NotFound);
  assert.throws(() => mint(a.review.id), Forbidden);
  admin.set("active", true);
  for (let i = 3; i <= 10; i++) assert.equal(create().review.version, i);
  assert.deepEqual(rows.client_post_reviews.map(x => x.fields.version), [3,4,5,6,7,8,9,10]);
  assert.equal(rows.drive_assets.length, 3);
  assert.equal(rows.post_materials.length, 1);
  assert.throws(() => archive(granted.token), NotFound);
  assert.throws(() => mint(b.review.id), NotFound);
  const h = request("GET /api/orbit/reviews/{postId}", { postId: ids.post }, {}, admin).body;
  const c = h.reviews.at(-1);
  const expired = mint(c.id);
  rows.client_post_review_tickets[0].set("expires_at", "2020-01-01T00:00:00.000Z");
  assert.throws(() => archive(expired.token), NotFound);
});


test("client decisions notify only the responsible staff and feedback links remain usable", () => {
  const { request, rows, admin, Row } = fixture();
  const account = new Row("users", { id: css("m"), roles:["smm"],active:true });
  const editor = new Row("users", { id: css("e"), roles:["editor"],active:true });
  const inactive = new Row("users", { id: css("i"), roles:["designer"],active:false });
  const other = new Row("users", { id: css("z"), roles:["smm"],active:true });
  rows.users.push(account,editor,inactive,other);
  rows.clients[0].set("account_owner",account.id);
  rows.clients[0].set("assigned_team",[editor.id,inactive.id,other.id]);
  rows.content_items[0].set("assignee",editor.id);
  rows.drive_assets[0].set("uploaded_by",editor.id);
  rows.drive_assets[1].set("uploaded_by",inactive.id);
  const r = request("POST /api/orbit/reviews", {}, {content_item:ids.post,asset_ids:[ids.video,ids.slide]},admin).body;
  const data = { decision:"changes_requested",comments:[{text:"A specific edit",asset_id:ids.video,timestamp_seconds:2}] };
  request("POST /api/orbit/review/{token}/decision",{token:r.token},data);
  assert.deepEqual(rows.notifications.map((n)=>n.fields.user),[account.id,editor.id]);
  assert.deepEqual(rows.queued.map((n)=>n.user_id),[account.id,editor.id]);
  assert.ok(rows.notifications.every((n)=>n.fields.message.includes("1 comment")&&!n.fields.message.includes("A specific edit")));
  assert.ok(rows.notifications.every((n)=>n.fields.link === "/content/"+ids.post+"/review#version-1"));
  assert.throws(()=>request("POST /api/orbit/review/{token}/decision",{token:r.token},data),{status:409});
  assert.equal(rows.notifications.length,2);
  for(const staff of [account,editor]) {
    const info=request("GET /api/orbit/reviews/{postId}",{postId:ids.post},{},staff).body;
    assert.equal(info.can_manage,false);
    assert.equal(info.reviews[0].decision.comments[0].text,"A specific edit");
  }
  assert.throws(()=>request("GET /api/orbit/reviews/{postId}",{postId:ids.post},{},inactive),Forbidden);
  editor.set("active",false);
  assert.throws(()=>request("GET /api/orbit/reviews/{postId}",{postId:ids.post},{},editor),Forbidden);
});

test("any assigned active staff role gets review alerts; unrelated staff do not", () => {
  for (const role of ["admin","manager","smm","copywriter","designer","editor","client"]) {
    const { request, rows, admin, Row } = fixture();
    const account = new Row("users", { id: css("m"), roles:["manager"],active:true });
    const assigned = new Row("users", { id: css("k"), roles:[role],active:true });
    const unrelated = new Row("users", { id: css("n"), roles:[role],active:true });
    rows.users.push(account, assigned, unrelated);
    rows.clients[0].set("account_owner", account.id);
    rows.clients[0].set("assigned_team", [unrelated.id]);
    rows.content_items[0].set("assignee", assigned.id);
    const r = request("POST /api/orbit/reviews", {}, {content_item:ids.post,asset_ids:[ids.video,ids.slide]},admin).body;
    request("POST /api/orbit/review/{token}/decision", {token:r.token}, {decision:"approved"});
    const expected = role === "client" ? [account.id] : [account.id, assigned.id];
    assert.deepEqual(rows.notifications.map((n)=>n.fields.user), expected, role);
    assert.deepEqual(rows.queued.map((n)=>n.user_id), expected, role);
    if (role === "copywriter") {
      const history = request("GET /api/orbit/reviews/{postId}", {postId:ids.post}, {}, assigned).body;
      assert.equal(history.can_manage, false);
      assert.equal(history.reviews[0].decision.decision, "approved");
      assert.throws(()=>request("GET /api/orbit/reviews/{postId}", {postId:ids.post}, {}, unrelated), Forbidden);
    }
  }
});
