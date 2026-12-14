/// <reference path="../pb_data/types.d.ts" />
// Load helpers inside handlers: PocketBase executes each hook in its own VM.
routerAdd("POST", "/api/orbit/reviews", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  return e.json(201, require(__hooks + "/orbit_reviews.js").create(e.app, e.auth, e.requestInfo().body || {}));
}, $apis.requireAuth());
routerAdd("GET", "/api/orbit/reviews/{postId}", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  return e.json(200, require(__hooks + "/orbit_reviews.js").history(e.app, e.auth, e.request.pathValue("postId")));
}, $apis.requireAuth());
routerAdd("POST", "/api/orbit/reviews/{id}/revoke", (e) => {
  return e.json(200, require(__hooks + "/orbit_reviews.js").revoke(e.app, e.auth, e.request.pathValue("id")));
}, $apis.requireAuth());
routerAdd("GET", "/api/orbit/review/{token}", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  return e.json(200, require(__hooks + "/orbit_reviews.js").detail(e.app, { token: e.request.pathValue("token") }));
}, $apis.skipSuccessActivityLog());
routerAdd("POST", "/api/orbit/review/{token}/decision", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  const input = require(__hooks + "/orbit_review_voice.js").decisionInput(e);
  return e.json(200, require(__hooks + "/orbit_reviews.js").decide(e.app, { token: e.request.pathValue("token") }, input.body, input.file));
}, $apis.bodyLimit(2359296), $apis.skipSuccessActivityLog());
routerAdd("GET", "/api/orbit/review/{token}/preview/{assetId}", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  return e.redirect(302, require(__hooks + "/orbit_reviews.js").preview(e.app, { token: e.request.pathValue("token") }, e.request.pathValue("assetId")));
}, $apis.skipSuccessActivityLog());
routerAdd("GET", "/api/orbit/portal/{token}/reviews", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  return e.json(200, require(__hooks + "/orbit_reviews.js").grid(e.app, e.request.pathValue("token")));
}, $apis.skipSuccessActivityLog());
routerAdd("GET", "/api/orbit/portal/{token}/reviews/{reviewId}", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  const access = { portal: true, token: e.request.pathValue("token"), id: e.request.pathValue("reviewId") };
  return e.json(200, require(__hooks + "/orbit_reviews.js").detail(e.app, access));
}, $apis.skipSuccessActivityLog());
routerAdd("POST", "/api/orbit/portal/{token}/reviews/{reviewId}/decision", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  const access = { portal: true, token: e.request.pathValue("token"), id: e.request.pathValue("reviewId") };
  const input = require(__hooks + "/orbit_review_voice.js").decisionInput(e);
  return e.json(200, require(__hooks + "/orbit_reviews.js").decide(e.app, access, input.body, input.file));
}, $apis.bodyLimit(2359296), $apis.skipSuccessActivityLog());
routerAdd("GET", "/api/orbit/portal/{token}/reviews/{reviewId}/preview/{assetId}", (e) => {
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  const access = { portal: true, token: e.request.pathValue("token"), id: e.request.pathValue("reviewId") };
  return e.redirect(302, require(__hooks + "/orbit_reviews.js").preview(e.app, access, e.request.pathValue("assetId")));
}, $apis.skipSuccessActivityLog());
