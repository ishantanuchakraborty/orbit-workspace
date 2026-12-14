/// <reference path="../pb_data/types.d.ts" />
routerAdd("GET", "/api/orbit/team/{id}/review-whatsapp", (e) => {
  const alerts = require(`${__hooks}/orbit_review_wubble.js`);
  return e.json(200, alerts.readStaffPreference(e.app, e.auth, e.request.pathValue("id")));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/orbit/team/{id}/review-whatsapp", (e) => {
  const alerts = require(`${__hooks}/orbit_review_wubble.js`);
  return e.json(200, alerts.setStaffPreference(e.app, e.auth, e.request.pathValue("id"), e.requestInfo().body || {}));
}, $apis.requireAuth("users"));

// Keep preference saves on the narrow route, so opting out and clearing pending
// queue items happen together. Other profile and assignment APIs are untouched.
onRecordCreateRequest((e) => {
  require(`${__hooks}/orbit_review_wubble.js`).protectPreferenceFields(e, true);
  e.next();
}, "users");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/orbit_review_wubble.js`).protectPreferenceFields(e, false);
  e.next();
}, "users");
