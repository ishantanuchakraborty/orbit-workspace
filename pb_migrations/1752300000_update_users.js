/// <reference path="../pb_data/types.d.ts" />
//
// Orbit — users auth collection setup.
//
// - Login = username + password (identityFields swapped from email to username).
// - Public signup DISABLED: createRule requires an authenticated app-admin.
// - manageRule lets app-admins (role "admin", not PB superusers) set/change
//   passwords via the regular records API — this powers the Add Employee screen.
// - Roles are stored as short non-overlapping tokens ("smm", never
//   "social_media_manager") because all permission checks use the `~` contains
//   operator on the multi-select.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  // drop the default demo-ish fields we don't use
  users.fields.removeByName("name");
  users.fields.removeByName("avatar");

  // email is just an optional profile field — login is by username
  users.fields.getByName("email").required = false;

  users.fields.add(new TextField({
    name: "username",
    required: true,
    min: 3,
    max: 30,
    pattern: "^[a-z0-9._-]+$",
  }));

  users.fields.add(new TextField({
    name: "full_name",
    required: true,
    max: 100,
  }));

  users.fields.add(new SelectField({
    name: "roles",
    required: true,
    maxSelect: 6,
    values: ["admin", "manager", "smm", "copywriter", "designer", "editor"],
  }));

  users.fields.add(new TextField({
    name: "position",
    max: 100,
  }));

  // E.164, e.g. +919876543210 — consumed by the Wubble alert hooks
  users.fields.add(new TextField({
    name: "whatsapp_number",
    pattern: "^\\+[1-9][0-9]{7,14}$",
  }));

  users.fields.add(new BoolField({
    name: "active",
  }));

  // partial: ignores blank usernames on legacy rows so the migration stays
  // re-appliable; new records can't be blank anyway (field is required)
  users.addIndex("idx_users_username", true, "username", "username != ''");

  // username+password login; email stays as an optional profile field
  users.passwordAuth.identityFields = ["username"];
  users.oauth2.enabled = false;
  users.otp.enabled = false;
  users.mfa.enabled = false;
  users.authAlert.enabled = false; // no SMTP; alerts go via WhatsApp instead

  users.listRule = '@request.auth.id != ""';
  users.viewRule = '@request.auth.id != ""';
  users.createRule = '@request.auth.roles ~ "admin"';
  users.updateRule = '@request.auth.roles ~ "admin"';
  users.deleteRule = '@request.auth.roles ~ "admin"';
  users.manageRule = '@request.auth.roles ~ "admin"';

  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");

  for (const f of ["username", "full_name", "roles", "position", "whatsapp_number", "active"]) {
    users.fields.removeByName(f);
  }
  users.removeIndex("idx_users_username");

  users.passwordAuth.identityFields = ["email"];
  users.authAlert.enabled = true;

  users.listRule = null;
  users.viewRule = null;
  users.createRule = null;
  users.updateRule = null;
  users.deleteRule = null;
  users.manageRule = null;

  app.save(users);
});
