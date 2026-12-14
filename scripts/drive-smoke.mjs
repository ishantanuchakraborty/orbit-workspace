// Aquilyn Drive integration: the whole round trip against a stand-in drive —
// presign, PUT the bytes, confirm, list, download, share, publish stamp,
// delete — plus the access walls. Self-cleaning.
//
//   node scripts/fake-drive.mjs &          (or let the runner start it)
//   DRIVE_API_URL=http://127.0.0.1:8791 DRIVE_API_KEY=test-key ./pocketbase serve
//   node scripts/drive-smoke.mjs
const BASE = "http://127.0.0.1:8090";
const FAKE = process.env.FAKE_DRIVE_URL || "http://127.0.0.1:8791";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  cond ? pass++ : fail++;
  console.log((cond ? "PASS" : "FAIL") + "  " + name + (extra ? "  [" + extra + "]" : ""));
};

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

const su = (await api("/api/collections/_superusers/auth-with-password", {
  method: "POST", body: { identity: "smoke@test.local", password: "Smoke12345!" },
})).json.token;

// A crashed earlier run leaves its fixtures behind, and the next run's user
// creates then fail on the unique index — silently, since the body still
// parses. Clear ours out first so a failure is never a stale-data artefact.
async function sweep() {
  for (const [col, filter] of [
    ["content_items", 'post_concept = "ZZ drive test"'],
    ["clients", 'brand_name = "ZZ Drive Client"'],
    ["users", 'username ~ "zzdr"'],
  ]) {
    const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: su });
    for (const r of json?.items ?? []) await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: su });
  }
}
await sweep();

// ---- cast: a designer who owns the work, and one who doesn't ---------------
const mkUser = async (username, roles) => {
  const res = await api("/api/collections/users/records", {
    method: "POST", token: su,
    body: { username, password: "ZzDrive12345!", passwordConfirm: "ZzDrive12345!", full_name: "ZZ " + username, roles, active: true },
  });
  if (!res.json?.id) throw new Error(`could not create ${username}: ${JSON.stringify(res.json)}`);
  return res.json;
};
const login = async (u) =>
  (await api("/api/collections/users/auth-with-password", { method: "POST", body: { identity: u, password: "ZzDrive12345!" } })).json.token;

const designer = await mkUser("zzdrdesigner", ["designer"]);
const outsider = await mkUser("zzdroutsider", ["designer"]);
const admin = await mkUser("zzdradmin", ["admin"]);
const dTok = await login("zzdrdesigner");
const oTok = await login("zzdroutsider");
const aTok = await login("zzdradmin");

const pt = (await api("/api/collections/post_types/records?perPage=1", { token: su })).json.items[0];
const client = (await api("/api/collections/clients/records", {
  method: "POST", token: su,
  body: { brand_name: "ZZ Drive Client", engagement_type: "retainer", cycle_type: "calendar_monthly", status: "active", account_owner: admin.id, assigned_team: [admin.id] },
})).json;
const cycle = (await api("/api/collections/cycles/records", {
  method: "POST", token: su,
  body: { client: client.id, start_date: "2026-08-01 00:00:00Z", end_date: "2026-08-31 00:00:00Z", label: "August 2026", status: "active", quota_total: 1 },
})).json;
const item = (await api("/api/collections/content_items/records", {
  method: "POST", token: su,
  body: { client: client.id, cycle: cycle.id, post_type: pt.id, stage: "design", assignee: designer.id, post_concept: "ZZ drive test" },
})).json;

// ---- 1. wiring --------------------------------------------------------------
const status = await api("/api/orbit/drive/status", { token: dTok });
ok("drive reports itself connected", status.json?.configured === true, JSON.stringify(status.json));
ok("anonymous can't reach the drive routes", (await api("/api/orbit/drive/status")).status === 401);

const folders = await api("/api/orbit/drive/folders", { token: dTok });
ok("folders come back from the drive", (folders.json?.folders ?? []).length > 0, JSON.stringify(folders.json).slice(0, 90));

// ---- 1b. the folder Orbit derives for this work ----------------------------
const suggestFor = await api(`/api/orbit/drive/folders?content_item=${item.id}`, { token: dTok });
ok("Orbit derives the folder from client + cycle",
  suggestFor.json?.suggested === "ZZ Drive Client - August 2026",
  JSON.stringify(suggestFor.json?.suggested));

// ---- 2. access walls --------------------------------------------------------
const stranger = await api("/api/orbit/drive/presign", {
  method: "POST", token: oTok, body: { name: "sneaky.png", mimeType: "image/png", content_item: item.id },
});
ok("someone else's content item can't be uploaded to", stranger.status === 403, "got " + stranger.status);

const noParent = await api("/api/orbit/drive/presign", {
  method: "POST", token: dTok, body: { name: "orphan.png", mimeType: "image/png" },
});
ok("an asset must name a parent", noParent.status === 400, "got " + noParent.status);

const twoParents = await api("/api/orbit/drive/presign", {
  method: "POST", token: dTok, body: { name: "x.png", mimeType: "image/png", content_item: item.id, project_task: item.id },
});
ok("an asset can't have two parents", twoParents.status === 400, "got " + twoParents.status);

// ---- 3. the round trip ------------------------------------------------------
const presign = await api("/api/orbit/drive/presign", {
  method: "POST", token: dTok, body: { name: "hero.png", mimeType: "image/png", content_item: item.id },
});
ok("the assignee gets a presigned URL", presign.status === 200 && !!presign.json?.url, JSON.stringify(presign.json).slice(0, 90));
ok("the presigned URL points at storage, not Orbit", (presign.json?.url ?? "").startsWith(FAKE + "/r2/"));

const bytes = new Uint8Array(2048).fill(7);
const put = await fetch(presign.json.url, { method: "PUT", headers: { "Content-Type": "image/png" }, body: bytes });
ok("the bytes go straight to storage", put.ok, "status " + put.status);

// upload with no folder chosen — Orbit files it under the derived name and
// creates that folder in the drive, which is the whole point of the feature
const confirm = await api("/api/orbit/drive/confirm", {
  method: "POST", token: dTok,
  body: { r2Key: presign.json.r2Key, name: "hero.png", mimeType: "image/png", folderName: "ZZ Drive Client - August 2026", content_item: item.id },
});
ok("the upload is confirmed and linked", confirm.status === 200 && !!confirm.json?.asset?.id, JSON.stringify(confirm.json).slice(0, 120));
const assetId = confirm.json?.asset?.id;
ok("the drive recorded the real byte count", confirm.json?.file?.size === 2048, String(confirm.json?.file?.size));
ok("the drive attributes it to Orbit", confirm.json?.file?.uploadedBy?.name === "Orbit");

const madeFolders = (await api("/api/orbit/drive/folders", { token: dTok })).json?.folders ?? [];
const derived = madeFolders.find((f) => f.name === "ZZ Drive Client - August 2026");
ok("the derived folder was created in the drive", !!derived, madeFolders.map((f) => f.name).join(", "));
ok("the file landed in it", confirm.json?.file?.folderId === derived?.id, `${confirm.json?.file?.folderId} vs ${derived?.id}`);

// a second upload reuses that folder rather than making a duplicate
const p2 = await api("/api/orbit/drive/presign", {
  method: "POST", token: dTok, body: { name: "hero-v2.png", mimeType: "image/png", content_item: item.id },
});
await fetch(p2.json.url, { method: "PUT", headers: { "Content-Type": "image/png" }, body: new Uint8Array(16) });
const c2 = await api("/api/orbit/drive/confirm", {
  method: "POST", token: dTok,
  body: { r2Key: p2.json.r2Key, name: "hero-v2.png", mimeType: "image/png", folderName: "ZZ Drive Client - August 2026", content_item: item.id },
});
const afterSecond = (await api("/api/orbit/drive/folders", { token: dTok })).json?.folders ?? [];
ok("a second upload reuses the folder, doesn't duplicate it",
  afterSecond.filter((f) => f.name === "ZZ Drive Client - August 2026").length === 1,
  afterSecond.map((f) => f.name).join(", "));
ok("both files sit in the same folder", c2.json?.file?.folderId === derived?.id);
await api(`/api/orbit/drive/asset/${c2.json?.asset?.id}`, { method: "DELETE", token: dTok });

// ---- 4. who can see the row ------------------------------------------------
const mine = await api(`/api/collections/drive_assets/records?filter=${encodeURIComponent(`content_item="${item.id}"`)}`, { token: dTok });
ok("the assignee lists the asset", (mine.json?.items ?? []).length === 1);
const theirs = await api(`/api/collections/drive_assets/records?filter=${encodeURIComponent(`content_item="${item.id}"`)}`, { token: oTok });
ok("an unrelated designer lists nothing", (theirs.json?.items ?? []).length === 0);
const asAdmin = await api("/api/collections/drive_assets/records", { token: aTok });
ok("an admin sees it", (asAdmin.json?.items ?? []).length >= 1);

const handRolled = await api("/api/collections/drive_assets/records", {
  method: "POST", token: dTok, body: { drive_file_id: "forged", name: "forged.png", content_item: item.id },
});
ok("rows can't be hand-rolled around the routes", handRolled.status === 400 || handRolled.status === 403, "got " + handRolled.status);

// ---- 5. download + share ----------------------------------------------------
const dl = await api(`/api/orbit/drive/download/${assetId}`, { token: dTok });
ok("a download URL comes back", dl.status === 200 && !!dl.json?.url, JSON.stringify(dl.json).slice(0, 80));
const dlOther = await api(`/api/orbit/drive/download/${assetId}`, { token: oTok });
ok("an outsider can't get a download URL", dlOther.status === 403 || dlOther.status === 404, "got " + dlOther.status);

const share = await api("/api/orbit/drive/share", { method: "POST", token: dTok, body: { asset: assetId } });
ok("a client review link is created", share.status === 200 && !!share.json?.share?.url, JSON.stringify(share.json).slice(0, 80));

// ---- 6. publishing stamps the drive ----------------------------------------
for (const stage of ["final_review", "ready", "scheduled", "published"]) {
  const move = await api(`/api/collections/content_items/records/${item.id}`, {
    method: "PATCH", token: aTok, body: { stage },
  });
  ok("pipeline permits review and publication in sequence: " + stage, move.status === 200);
}
await new Promise((r) => setTimeout(r, 700)); // the stamp is a post-update hook
const driveState = await (await fetch(FAKE + "/__state", { headers: { Authorization: "Bearer test-key" } })).json();
const stamped = driveState.files.find((f) => f.name === "hero.png");
ok("publishing the post stamps publishedAt in the drive", !!stamped?.publishedAt, String(stamped?.publishedAt));
const localRow = (await api(`/api/collections/drive_assets/records/${assetId}`, { token: aTok })).json;
ok("Orbit records the publish date too", !!localRow?.published_at, String(localRow?.published_at));

// ---- 7. delete removes the object as well ----------------------------------
const del = await api(`/api/orbit/drive/asset/${assetId}`, { method: "DELETE", token: dTok });
ok("the asset is deleted", del.status === 200, "got " + del.status);
const after = await (await fetch(FAKE + "/__state", { headers: { Authorization: "Bearer test-key" } })).json();
ok("the file is gone from the drive too", !after.files.some((f) => f.name === "hero.png"));
ok("the Orbit row is gone", (await api(`/api/collections/drive_assets/records/${assetId}`, { token: aTok })).status === 404);

// ---- 8. Carousel ordering stays inside one post ----------------------------
const getType = async (name) => (await api("/api/collections/post_types/records?filter=" + encodeURIComponent('name = "' + name + '"'), { token: su })).json.items[0];
const carouselType = await getType("Carousel");
const staticType = await getType("Static");
const makePost = async (postType) => (await api("/api/collections/content_items/records", {
  method: "POST", token: su,
  body: { client: client.id, cycle: cycle.id, post_type: postType.id, stage: "design", assignee: designer.id, post_concept: "ZZ drive test" },
})).json;
const carousel = await makePost(carouselType);
const staticPost = await makePost(staticType);
const seedAsset = async (content, key, mime) => (await api("/api/collections/drive_assets/records", {
  method: "POST", token: su, body: { drive_file_id: key, content_item: content.id, name: key, mime_type: mime, uploaded_by: designer.id },
})).json;
const first = await seedAsset(carousel, "cover.png", "image/png");
const second = await seedAsset(carousel, "detail.jpg", "image/jpeg");
const brief = await seedAsset(carousel, "brief.pdf", "application/pdf");
const foreign = await seedAsset(staticPost, "foreign.png", "image/png");
const order = (record, ids, token = dTok) => api("/api/orbit/drive/carousel-order/" + record.id, {
  method: "PUT", token, body: { ids },
});
const pos = async (asset) => (await api("/api/collections/drive_assets/records/" + asset.id, { token: su })).json.carousel_position;
const deniedOrder = await order(carousel, [second.id, first.id], oTok);
ok("outsider is blocked from reordering", deniedOrder.status === 403, "got " + deniedOrder.status);
const otherPost = await order(staticPost, [foreign.id]);
ok("only carousel posts accept slide order", otherPost.status === 400, "got " + otherPost.status);
const duplicate = await order(carousel, [first.id, first.id]);
ok("duplicate slide IDs are rejected", duplicate.status === 400);
const crossPost = await order(carousel, [first.id, foreign.id]);
ok("cannot include a file from another post", crossPost.status === 400);
const notAnImage = await order(carousel, [first.id, brief.id]);
ok("other attached files are not slides", notAnImage.status === 400);
const notAll = await order(carousel, [second.id]);
ok("stale or partial order is rejected without writes", notAll.status === 400 && (await pos(first)) === 0);
const ordered = await order(carousel, [second.id, first.id]);
ok("assigned designer can save the order", ordered.status === 200, JSON.stringify(ordered.json).slice(0, 180));
ok("positions are persisted only on the selected slides", (await pos(second)) === 1 && (await pos(first)) === 2 && (await pos(brief)) === 0 && (await pos(foreign)) === 0);
ok("reordering does not change the workflow stage", (await api("/api/collections/content_items/records/" + carousel.id, { token: su })).json.stage === "design");

// ---- cleanup ----------------------------------------------------------------
await api("/api/collections/content_items/records/" + item.id, { method: "DELETE", token: su });
await api("/api/collections/cycles/records/" + cycle.id, { method: "DELETE", token: su });
await api("/api/collections/clients/records/" + client.id, { method: "DELETE", token: su });
for (const u of [designer, outsider, admin])
  await api("/api/collections/users/records/" + u.id, { method: "DELETE", token: su });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
