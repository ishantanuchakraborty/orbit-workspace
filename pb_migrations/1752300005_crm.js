/// <reference path="../pb_data/types.d.ts" />
//
// CRM module — a walled-off lead tracker for the sales team (incl. external
// part-time salespeople), fully separate from the operating system.
//
// - New role "crm". A crm-only user (no internal role) sees ONLY their leads.
// - Admin/Manager see & manage all leads and can manage crm salespeople
//   (managers constrained to crm-only accounts — no privilege escalation).
// - Hardens users/comments/time_off/post_types so an external crm user can't
//   list internal staff, discussions, leave or settings via the raw API.
// - No automation: a won lead never becomes a client.

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const isManager = '@request.auth.roles ~ "manager"';
  const adminOrManager = `${isAdmin} || ${isManager}`;
  // "holds any internal (non-CRM) role" — used to keep external crm users out
  const INTERNAL =
    '(@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager" || ' +
    '@request.auth.roles ~ "smm" || @request.auth.roles ~ "copywriter" || ' +
    '@request.auth.roles ~ "designer" || @request.auth.roles ~ "editor")';

  // ---- add the crm role to users -----------------------------------------
  const users = app.findCollectionByNameOrId("users");
  const roles = users.fields.getByName("roles");
  roles.values = ["admin", "manager", "smm", "copywriter", "designer", "editor", "crm"];
  roles.maxSelect = 7;

  // Wall external crm users off from the staff directory (names, WhatsApp
  // numbers, roles). Internal roles still see everyone; everyone sees self.
  users.listRule = `@request.auth.id != "" && (${INTERNAL} || id = @request.auth.id)`;
  users.viewRule = `@request.auth.id != "" && (${INTERNAL} || id = @request.auth.id)`;
  // Admin manages anyone. Manager may create/manage crm-only accounts and may
  // not escalate them. PB rules have no ternary and no :length on @request.data,
  // so "crm-only" = "has crm AND none of the internal roles".
  const noInternalRoles = (f) =>
    `${f} !~ "admin" && ${f} !~ "manager" && ${f} !~ "smm" && ` +
    `${f} !~ "copywriter" && ${f} !~ "designer" && ${f} !~ "editor"`;
  // create: the submitted roles must be crm-only
  const mgrCreate = `(${isManager} && @request.body.roles ~ "crm" && ${noInternalRoles("@request.body.roles")})`;
  // update/manage: the EXISTING account must be crm-only (base `roles` refs the
  // stored record on update), AND if the submitted body changes roles they must
  // stay crm-only — otherwise a manager could escalate a crm user to admin. A
  // profile-only edit omits roles (length 0) and passes. Verified in crm-smoke.
  const bodyRolesOk =
    `(@request.body.roles:length = 0 || (@request.body.roles ~ "crm" && ${noInternalRoles("@request.body.roles")}))`;
  const mgrEdit = `(${isManager} && roles ~ "crm" && ${noInternalRoles("roles")} && ${bodyRolesOk})`;
  users.createRule = `${isAdmin} || ${mgrCreate}`;
  users.updateRule = `${isAdmin} || ${mgrEdit}`;
  users.manageRule = `${isAdmin} || ${mgrCreate} || ${mgrEdit}`; // password set for crm users
  app.save(users);

  const usersId = users.id;

  // ---- harden the other "any authenticated" collections ------------------
  const comments = app.findCollectionByNameOrId("comments");
  comments.listRule = `@request.auth.id != "" && (${INTERNAL} || author = @request.auth.id)`;
  comments.viewRule = `@request.auth.id != "" && (${INTERNAL} || author = @request.auth.id)`;
  app.save(comments);

  const timeOff = app.findCollectionByNameOrId("time_off");
  timeOff.listRule = `@request.auth.id != "" && (${INTERNAL} || user = @request.auth.id)`;
  timeOff.viewRule = `@request.auth.id != "" && (${INTERNAL} || user = @request.auth.id)`;
  app.save(timeOff);

  const postTypes = app.findCollectionByNameOrId("post_types");
  postTypes.listRule = `@request.auth.id != "" && ${INTERNAL}`;
  postTypes.viewRule = `@request.auth.id != "" && ${INTERNAL}`;
  app.save(postTypes);

  // ---- leads --------------------------------------------------------------
  const SERVICES = [
    "social_media", "paid_ads", "seo", "branding", "video",
    "website", "web_app", "mobile_app", "wubble", "other",
  ];

  app.save(new Collection({
    name: "leads",
    type: "base",
    fields: [
      { name: "name", type: "text", required: true, max: 200 },
      { name: "owner", type: "relation", collectionId: usersId, maxSelect: 1, required: true },
      { name: "contact", type: "text", max: 200 }, // lead's phone/email (info only)
      { name: "interest", type: "select", maxSelect: SERVICES.length, values: SERVICES }, // pitched services
      { name: "stage", type: "select", maxSelect: 1, required: true, values: ["new", "contacted", "qualified", "proposal", "won", "lost"] },
      { name: "follow_up_date", type: "date" }, // drives the Wubble reminder to the owner
      { name: "notes", type: "text", max: 10000 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_leads_owner ON leads (owner)",
      "CREATE INDEX idx_leads_followup ON leads (follow_up_date)",
    ],
    // own-leads-only for crm users; admin/manager see all
    listRule: `@request.auth.id != "" && (${adminOrManager} || owner = @request.auth.id)`,
    viewRule: `@request.auth.id != "" && (${adminOrManager} || owner = @request.auth.id)`,
    // crm users may create only self-owned leads
    createRule: `${adminOrManager} || (@request.auth.roles ~ "crm" && @request.body.owner = @request.auth.id)`,
    updateRule: `@request.auth.id != "" && (${adminOrManager} || owner = @request.auth.id)`,
    deleteRule: adminOrManager,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("leads"));

  const isAdmin = '@request.auth.roles ~ "admin"';
  const adminOrManager = `${isAdmin} || @request.auth.roles ~ "manager"`;
  const auth = '@request.auth.id != ""';

  const users = app.findCollectionByNameOrId("users");
  const roles = users.fields.getByName("roles");
  roles.values = ["admin", "manager", "smm", "copywriter", "designer", "editor"];
  roles.maxSelect = 6;
  users.listRule = auth;
  users.viewRule = auth;
  users.createRule = isAdmin;
  users.updateRule = isAdmin;
  users.manageRule = isAdmin;
  app.save(users);

  const comments = app.findCollectionByNameOrId("comments");
  comments.listRule = auth;
  comments.viewRule = auth;
  app.save(comments);

  const timeOff = app.findCollectionByNameOrId("time_off");
  timeOff.listRule = auth;
  timeOff.viewRule = auth;
  app.save(timeOff);

  const postTypes = app.findCollectionByNameOrId("post_types");
  postTypes.listRule = auth;
  postTypes.viewRule = auth;
  app.save(postTypes);
});
