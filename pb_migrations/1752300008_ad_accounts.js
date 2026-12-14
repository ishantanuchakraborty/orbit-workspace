/// <reference path="../pb_data/types.d.ts" />
//
// Ad Accounts (Phase 1) — Meta ad-account health, admin/manager-only.
// Answers one question: which client accounts are about to stop spending?
//
// Money is stored in MINOR UNITS (paise) as integers — divide by 100 only at
// render. Balance has two sources of truth: api_balance (synced, treat with
// suspicion) and manual_balance (admin-entered, wins when fresh). See the
// implementation brief §2.
//
// Access: list/view = admin or manager; create/update/delete = admin only
// (the sync hook runs as superuser and bypasses rules; managers are read-only).

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const adminOrManager = `${isAdmin} || @request.auth.roles ~ "manager"`;
  const clientsId = app.findCollectionByNameOrId("clients").id;

  app.save(new Collection({
    name: "ad_accounts",
    type: "base",
    fields: [
      { name: "meta_account_id", type: "text", required: true, max: 40 }, // numeric, no act_ prefix
      { name: "name", type: "text", max: 200 }, // from Meta; may be blank
      { name: "client", type: "relation", collectionId: clientsId, maxSelect: 1, cascadeDelete: false }, // nullable; one client → many accounts
      { name: "account_status", type: "text", max: 40 }, // ACTIVE / DISABLED / CLOSED …
      { name: "disable_reason", type: "text", max: 200 },
      { name: "currency", type: "text", max: 10 }, // store it, don't hardcode INR
      { name: "amount_spent", type: "number", onlyInt: true }, // minor units
      { name: "spend_cap", type: "number", onlyInt: true }, // minor units, nullable
      { name: "api_balance", type: "number", onlyInt: true }, // minor units, treat with suspicion
      { name: "business_id", type: "text", max: 40 }, // empty = no owning BM
      { name: "business_name", type: "text", max: 200 },
      { name: "manual_balance", type: "number", onlyInt: true }, // minor units, admin-entered
      { name: "manual_balance_at", type: "date" },
      { name: "is_tracked", type: "bool" }, // opt-in; keeps noise accounts out
      { name: "notes", type: "text", max: 5000 },
      { name: "last_synced_at", type: "date" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_ad_accounts_meta_id ON ad_accounts (meta_account_id)"],
    listRule: adminOrManager,
    viewRule: adminOrManager,
    createRule: isAdmin,
    updateRule: isAdmin,
    deleteRule: isAdmin,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("ad_accounts"));
});
