/// <reference path="../pb_data/types.d.ts" />
// Internal routes only. No sharing, inline public preview or published stamps.
routerAdd("POST", "/api/orbit/materials/{post}/presign", (e) => {
  const drive = require(`${__hooks}/orbit_drive.js`);
  return e.json(200, drive.presignMaterial(e.app, e.auth, e.request.pathValue("post"), e.requestInfo().body || {}));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/orbit/materials/{post}/confirm/{id}", (e) => {
  const drive = require(`${__hooks}/orbit_drive.js`);
  return e.json(200, drive.confirmMaterial(e.app, e.auth, e.request.pathValue("post"), e.request.pathValue("id")));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/orbit/materials/{post}/link", (e) => {
  const drive = require(`${__hooks}/orbit_drive.js`);
  return e.json(200, drive.addMaterialLink(e.app, e.auth, e.request.pathValue("post"), e.requestInfo().body || {}));
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/orbit/materials/{post}/download/{id}", (e) => {
  const drive = require(`${__hooks}/orbit_drive.js`);
  return e.json(200, drive.downloadMaterial(e.app, e.auth, e.request.pathValue("post"), e.request.pathValue("id")));
}, $apis.requireAuth("users"));

routerAdd("DELETE", "/api/orbit/materials/{post}/{id}", (e) => {
  const drive = require(`${__hooks}/orbit_drive.js`);
  return e.json(200, drive.deleteMaterial(e.app, e.auth, e.request.pathValue("post"), e.request.pathValue("id")));
}, $apis.requireAuth("users"));

