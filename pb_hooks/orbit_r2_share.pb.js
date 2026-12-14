// Variant only used when an installation opts into its direct R2 adapter.
routerAdd("GET", "/api/orbit/drive/r2-share/{token}", (e) => {
  const { redeemR2Share } = require(`${__hooks}/orbit_drive.js`);
  const url = redeemR2Share(e.request.pathValue("token"));
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Referrer-Policy", "no-referrer");
  return e.redirect(302, url);
}, $apis.skipSuccessActivityLog());
