/// <reference path="../pb_data/types.d.ts" />
//
// Calendar (Phase 1) — meetings owned by admin/manager, private by default.
//
// Visibility is enforced at the API, not just the UI: a meeting is visible to
// its owner, to admins, and to anyone in `shared_with`. Nobody else can list or
// view it — a private meeting simply doesn't exist for them.
//
// Shared people may EDIT (per the founder's call) but not delete; only the
// owner or an admin can delete. Phase 2 adds client/lead links; Phase 3 adds
// reminders.

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const adminOrManager = `${isAdmin} || @request.auth.roles ~ "manager"`;
  const usersId = app.findCollectionByNameOrId("users").id;

  // owner, admin, or explicitly shared
  const canSee = `@request.auth.id != "" && (${isAdmin} || owner = @request.auth.id || shared_with.id ?= @request.auth.id)`;

  app.save(new Collection({
    name: "meetings",
    type: "base",
    fields: [
      { name: "title", type: "text", required: true, max: 200 },
      { name: "owner", type: "relation", collectionId: usersId, maxSelect: 1, required: true, cascadeDelete: true },
      { name: "start", type: "date", required: true },
      { name: "end", type: "date" },
      { name: "all_day", type: "bool" },
      { name: "location", type: "text", max: 500 }, // address or meeting link
      { name: "notes", type: "text", max: 10000 },
      // who it's with — phase 1 keeps this as a type + free-text name;
      // phase 2 adds real relations to clients / leads
      { name: "meeting_type", type: "select", maxSelect: 1, required: true, values: ["client", "lead", "cold", "internal", "other"] },
      { name: "with_name", type: "text", max: 200 },
      { name: "shared_with", type: "relation", collectionId: usersId, maxSelect: 30 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_meetings_start ON meetings (start)",
      "CREATE INDEX idx_meetings_owner ON meetings (owner)",
    ],
    listRule: canSee,
    viewRule: canSee,
    // admin/manager create their own meetings
    createRule: `(${adminOrManager}) && @request.body.owner = @request.auth.id`,
    // owner, admin, or a shared attendee may edit
    updateRule: canSee,
    // only the owner or an admin may delete
    deleteRule: `@request.auth.id != "" && (${isAdmin} || owner = @request.auth.id)`,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("meetings"));
});
