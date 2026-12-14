/// <reference path="../pb_data/types.d.ts" />
routerAdd("GET", "/api/orbit/reviews/{id}/voice", (e) => {
  const file = require(__hooks + "/orbit_reviews.js").teamVoiceFile(e.app, e.auth, e.request.pathValue("id"));
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().set("X-Content-Type-Options", "nosniff");
  e.response.header().set("Referrer-Policy", "no-referrer");
  const fs = e.app.newFilesystem();
  try { return fs.serve(e.response, e.request, file.key, file.name); }
  finally { fs.close(); }
}, $apis.requireAuth("users"), $apis.skipSuccessActivityLog());
