/// <reference path="../pb_data/types.d.ts" />
// Public display text only; never return a secret, arbitrary env map or external logo URL.
routerAdd("GET", "/api/orbit/branding", (e) => {
  const display = (key, limit) => ($os.getenv(key) || "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, limit);
  const workspaceName = display("ORBIT_WORKSPACE_NAME", 80) || "Orbit Workspace";
  const requestedLogo = display("ORBIT_WORKSPACE_LOGO_PATH", 180);
  const safeLogo = /^\/(?:[\w-]+\/)*[\w.-]+\.(?:png|svg|jpe?g|webp)$/i.test(requestedLogo) ? requestedLogo : "";
  // Preserve the existing production stationery while the product UI goes
  // neutral. Self-hosted installs never inherit this public company identity.
  const host = String(e.request?.host || "").trim().toLowerCase().replace(/:\d+$/, "");
  const legacy = host === "orbit.aquilyn.in" &&
    display("ORBIT_LETTERHEAD_PROFILE", 20) !== "neutral" && !display("ORBIT_LETTERHEAD_LEGAL_NAME", 120);
  const legacyLetterhead = legacy ? {
    logoPath: "/aquilyn-logo.png",
    legalName: "Aquilyn Digital LLP",
    registration: "LLP Identification Number: ACV-2443",
    taxLabel: "GSTIN: 18ACNFA2400M1ZD",
    address: "House No. 15, Aquilyn Digital LLP, Sonacherra, Dwarbond, Sonachera Part 1, Cachar, Assam – 788113",
    phone: "+91 9395162610",
    email: "connect@aquilyn.in",
    website: "www.aquilyn.in",
  } : {};
  return e.json(200, {
    workspaceName,
    logoPath: safeLogo,
    letterhead: {
      logoPath: safeLogo || legacyLetterhead.logoPath || "",
      legalName: display("ORBIT_LETTERHEAD_LEGAL_NAME", 120) || legacyLetterhead.legalName || "",
      registration: display("ORBIT_LETTERHEAD_REGISTRATION", 160) || legacyLetterhead.registration || "",
      taxLabel: display("ORBIT_LETTERHEAD_TAX", 160) || legacyLetterhead.taxLabel || "",
      address: display("ORBIT_LETTERHEAD_ADDRESS", 300) || legacyLetterhead.address || "",
      phone: display("ORBIT_LETTERHEAD_PHONE", 60) || legacyLetterhead.phone || "",
      email: display("ORBIT_LETTERHEAD_EMAIL", 120) || legacyLetterhead.email || "",
      website: display("ORBIT_LETTERHEAD_WEBSITE", 150) || legacyLetterhead.website || "",
    },
  });
});
