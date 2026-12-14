/// <reference path="../pb_data/types.d.ts" />
routerAdd("POST", "/api/orbit/archive/clients/{id}", (e) => {
  return e.json(200, require(`${__hooks}/orbit_archive.js`).setArchived(
    e.app, e.auth, "clients", e.request.pathValue("id"), (e.requestInfo().body || {}).archived,
  ));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/orbit/archive/posts/{id}", (e) => {
  return e.json(200, require(`${__hooks}/orbit_archive.js`).setArchived(
    e.app, e.auth, "content_items", e.request.pathValue("id"), (e.requestInfo().body || {}).archived,
  ));
}, $apis.requireAuth("users"));

onRecordCreateRequest((e) => {
  require(`${__hooks}/orbit_archive.js`).protectArchiveMarker(e, true);
  e.next();
}, "clients");

onRecordUpdateRequest((e) => {
  const lib = require(`${__hooks}/orbit_archive.js`);
  lib.protectArchiveMarker(e, false);
  if (e.auth?.collection().name !== "_superusers" && e.record.original().getString("archived_at")) {
    throw new BadRequestError("Restore the client before editing their details.");
  }
  e.next();
}, "clients");

onRecordCreateRequest((e) => {
  const lib = require(`${__hooks}/orbit_archive.js`);
  lib.protectArchiveMarker(e, true);
  lib.protectClientWork(e.app, e.record);
  e.next();
}, "content_items");

onRecordUpdateRequest((e) => {
  const lib = require(`${__hooks}/orbit_archive.js`);
  lib.protectArchiveMarker(e, false);
  lib.protectPost(e.app, e.record.original());
  lib.protectPost(e.app, e.record);
  e.next();
}, "content_items");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/orbit_archive.js`).protectPost(e.app, e.record);
  e.next();
}, "content_items");

onRecordCreateRequest((e) => {
  require(`${__hooks}/orbit_archive.js`).protectClientWork(e.app, e.record);
  e.next();
}, "cycles");

onRecordUpdateRequest((e) => {
  const lib = require(`${__hooks}/orbit_archive.js`);
  lib.protectClientWork(e.app, e.record.original());
  lib.protectClientWork(e.app, e.record);
  e.next();
}, "cycles");

onRecordDeleteRequest((e) => {
  require(`${__hooks}/orbit_archive.js`).protectCycleDelete(e.app, e.record);
  e.next();
}, "cycles");
