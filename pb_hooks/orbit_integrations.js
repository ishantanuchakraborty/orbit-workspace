// Integration credentials and destinations are operator-managed env vars only.
// Never accept a destination or credentials from a browser request.
const kitePath = /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/api\/leads\/[0-9a-f-]{36}\/?$/i;
const testKitePath = /^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+\/api\/leads\/[0-9a-f-]{36}\/?$/i;
function env(name) { return ($os.getenv(name) || "").trim(); }
function requireManager(auth) {
  const roles = auth ? auth.getStringSlice("roles") : [];
  if (!roles.includes("admin") && !roles.includes("manager")) throw new ForbiddenError("Only Orbit admins and managers can manage integrations.");
}
function wubbleConfig() {
  return { url: env("WUBBLE_WEBHOOK_URL"), key: env("WUBBLE_API_KEY") };
}
function kiteConfig() {
  const url = env("KITECRM_LEADS_WEBHOOK_URL");
  const key = env("KITECRM_API_KEY");
  return { url, key, configured: !!key && (kitePath.test(url) || testKitePath.test(url)) };
}
function status(auth) {
  requireManager(auth);
  const w = wubbleConfig();
  return { wubble: !!w.url && !!w.key, kitecrm: kiteConfig().configured };
}
function checkWubble(auth) {
  requireManager(auth);
  const { url, key } = wubbleConfig();
  if (!key || !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/api\/v1\/send\/?$/i.test(url) &&
      !/^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+\/api\/v1\/send\/?$/i.test(url)) {
    throw new BadRequestError("Set the Wubble /api/v1/send URL and API key on the Orbit server first.");
  }
  let reply;
  try {
    reply = $http.send({ method: "GET", url: url.replace(/\/send\/?$/, "/pipelines"), headers: { Authorization: "Bearer " + key, Accept: "application/json" }, timeout: 8 });
  } catch (_) { throw new BadRequestError("Orbit could not reach Wubble. Check the server URL and try again."); }
  if (reply.statusCode !== 200 || !reply.json) throw new BadRequestError("Wubble did not accept the connection. Check the API key and server URL.");
  return { ok: true };
}
function getLead(app, id) {
  const lead = app.findRecordById("leads", id);
  if ((lead.getString("category") || "crm") !== "crm") {
    throw new BadRequestError("Only CRM leads can be sent to KiteCRM.");
  }
  return lead;
}
function exportFor(app, leadId) {
  return app.findRecordsByFilter("kitecrm_exports", "lead = {:lead}", "", 1, 0, { lead: leadId })[0] || null;
}
function kiteStatus(app, auth, leadId) {
  requireManager(auth);
  getLead(app, leadId);
  const record = exportFor(app, leadId);
  return { configured: kiteConfig().configured, state: record ? record.getString("state") : null };
}
function sendToKite(app, auth, leadId) {
  requireManager(auth);
  const conf = kiteConfig();
  if (!conf.configured) throw new BadRequestError("Set a KiteCRM lead-source webhook URL and key on the Orbit server first.");
  const lead = getLead(app, leadId);
  const contact = lead.getString("contact").trim();
  const email = /^[^\s,;@]+@[^\s,;@]+\.[^\s,;@]+$/.test(contact);
  const phone = /^[+\d ().-]+$/.test(contact) && contact.replace(/\D/g, "").length >= 6 && contact.replace(/\D/g, "").length <= 15;
  if (!email && !phone) throw new BadRequestError("Save a single phone number or email address on this lead before sending.");
  const payload = { name: lead.getString("name"), source_detail: "Orbit" };
  if (email) payload.email = contact;
  else payload.phone = contact;

  let claimId = "";
  app.runInTransaction((tx) => {
    const existing = exportFor(tx, lead.id);
    if (existing) {
      if (existing.getString("state") === "sent") return;
      throw new BadRequestError("This lead may already be in KiteCRM. Check there before trying to send it again.");
    }
    const claim = new Record(tx.findCollectionByNameOrId("kitecrm_exports"));
    claim.set("lead", lead.id);
    claim.set("state", "sending");
    tx.save(claim);
    claimId = claim.id;
  });
  if (!claimId) return { configured: true, state: "sent" };
  const claim = app.findRecordById("kitecrm_exports", claimId);
  let reply;
  try {
    reply = $http.send({
      method: "POST", url: conf.url,
      headers: { Authorization: "Bearer " + conf.key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload), timeout: 10,
    });
  } catch (_) {}
  if (reply && [400, 401, 403, 404, 422, 429].includes(reply.statusCode)) {
    app.delete(claim);
    throw new BadRequestError("KiteCRM rejected the lead. Check its lead-source setup and try again.");
  }
  const body = reply && reply.json;
  if (reply && reply.statusCode >= 200 && reply.statusCode < 300 && typeof body?.personId === "string" && body.personId) {
    claim.set("state", "sent");
    claim.set("person_id", body.personId);
    app.save(claim);
    return { configured: true, state: "sent" };
  }
  // A timeout can occur after KiteCRM accepted a lead. Do not automatically retry.
  claim.set("state", "uncertain");
  app.save(claim);
  return { configured: true, state: "uncertain" };
}
module.exports = { status, checkWubble, kiteStatus, sendToKite };
