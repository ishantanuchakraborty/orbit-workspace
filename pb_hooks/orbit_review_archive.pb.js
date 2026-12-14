/// <reference path="../pb_data/types.d.ts" />
routerAdd("POST", "/api/orbit/reviews/{id}/archive", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  return e.json(201, require(__hooks + "/orbit_reviews.js").mintArchive(e.app, e.auth, e.request.pathValue("id")));
}, $apis.requireAuth());
routerAdd("GET", "/api/orbit/review-archive/{token}", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  return e.json(200, require(__hooks + "/orbit_reviews.js").archivedDetail(e.app, e.request.pathValue("token")));
}, $apis.skipSuccessActivityLog());
routerAdd("GET", "/api/orbit/review-archive/{token}/preview/{assetId}", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  const url = require(__hooks + "/orbit_reviews.js").archivedPreview(e.app, e.request.pathValue("token"), e.request.pathValue("assetId"));
  return e.redirect(302, url);
}, $apis.skipSuccessActivityLog());
