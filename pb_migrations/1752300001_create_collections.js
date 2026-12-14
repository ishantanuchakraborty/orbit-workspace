/// <reference path="../pb_data/types.d.ts" />
//
// Orbit — core schema.
//
// Rule conventions:
// - All role checks use `~` (contains) because `roles` is a multi-select.
// - Row-level visibility gate = client.assigned_team ~ @request.auth.id.
//   Field-level edit locks (e.g. designers can't edit copy) live in the React
//   UI by design — PocketBase rules are record-level only.
// - Omitted/null rules = superuser only (used for notifications.create, which
//   only pb_hooks write).
migrate((app) => {
  const usersId = app.findCollectionByNameOrId("users").id;

  const isAdmin = '@request.auth.roles ~ "admin"';
  const isManager = '@request.auth.roles ~ "manager"';
  const adminOrManager = `${isAdmin} || ${isManager}`;

  // ---- time_off -----------------------------------------------------------
  app.save(new Collection({
    name: "time_off",
    type: "base",
    fields: [
      { name: "user", type: "relation", collectionId: usersId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "start_date", type: "date", required: true },
      { name: "end_date", type: "date", required: true },
      { name: "reason", type: "text", max: 500 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    listRule: '@request.auth.id != ""',
    viewRule: '@request.auth.id != ""',
    createRule: `${adminOrManager} || user = @request.auth.id`,
    updateRule: `${adminOrManager} || user = @request.auth.id`,
    deleteRule: `${adminOrManager} || user = @request.auth.id`,
  }));

  // ---- post_types ---------------------------------------------------------
  app.save(new Collection({
    name: "post_types",
    type: "base",
    fields: [
      { name: "name", type: "text", required: true, max: 60 },
      { name: "brief_template", type: "editor" },
      { name: "active", type: "bool" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_post_types_name ON post_types (name)"],
    listRule: '@request.auth.id != ""',
    viewRule: '@request.auth.id != ""',
    createRule: isAdmin,
    updateRule: isAdmin,
    deleteRule: isAdmin,
  }));

  // ---- clients ------------------------------------------------------------
  app.save(new Collection({
    name: "clients",
    type: "base",
    fields: [
      { name: "brand_name", type: "text", required: true, max: 120 },
      { name: "engagement_type", type: "select", maxSelect: 1, required: true, values: ["retainer", "project", "both"] },
      { name: "cycle_type", type: "select", maxSelect: 1, values: ["calendar_monthly", "date_to_date", "rolling_30", "project_based"] },
      { name: "cycle_anchor_day", type: "number", onlyInt: true, min: 1, max: 31 },
      { name: "account_owner", type: "relation", collectionId: usersId, maxSelect: 1 },
      { name: "assigned_team", type: "relation", collectionId: usersId, maxSelect: 50 },
      { name: "status", type: "select", maxSelect: 1, required: true, values: ["active", "paused", "churned"] },
      { name: "notes", type: "text", max: 5000 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    listRule: `@request.auth.id != "" && (${adminOrManager} || assigned_team ~ @request.auth.id || account_owner = @request.auth.id)`,
    viewRule: `@request.auth.id != "" && (${adminOrManager} || assigned_team ~ @request.auth.id || account_owner = @request.auth.id)`,
    createRule: adminOrManager,
    updateRule: adminOrManager,
    deleteRule: adminOrManager,
  }));

  const clientsId = app.findCollectionByNameOrId("clients").id;
  const postTypesId = app.findCollectionByNameOrId("post_types").id;

  // visible when you can see the parent client
  const viaClient = `@request.auth.id != "" && (${adminOrManager} || client.assigned_team ~ @request.auth.id || client.account_owner = @request.auth.id)`;

  // ---- client_deliverables (quota template) -------------------------------
  app.save(new Collection({
    name: "client_deliverables",
    type: "base",
    fields: [
      { name: "client", type: "relation", collectionId: clientsId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "post_type", type: "relation", collectionId: postTypesId, maxSelect: 1, required: true },
      { name: "quantity", type: "number", onlyInt: true, min: 1, required: true },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_client_deliverables_client_type ON client_deliverables (client, post_type)"],
    listRule: viaClient,
    viewRule: viaClient,
    createRule: adminOrManager,
    updateRule: adminOrManager,
    deleteRule: adminOrManager,
  }));

  // ---- cycles (delivery windows — never billing) --------------------------
  app.save(new Collection({
    name: "cycles",
    type: "base",
    fields: [
      { name: "client", type: "relation", collectionId: clientsId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "start_date", type: "date", required: true },
      { name: "end_date", type: "date", required: true },
      { name: "label", type: "text", max: 60 },
      { name: "status", type: "select", maxSelect: 1, required: true, values: ["upcoming", "active", "closed"] },
      { name: "quota_total", type: "number", onlyInt: true, min: 0 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_cycles_client ON cycles (client)"],
    listRule: viaClient,
    viewRule: viaClient,
    createRule: adminOrManager,
    updateRule: adminOrManager,
    deleteRule: adminOrManager,
  }));

  const cyclesId = app.findCollectionByNameOrId("cycles").id;

  // ---- content_items (task + creative brief — the heart of the app) -------
  const contentVisible = `@request.auth.id != "" && (${adminOrManager} || assignee = @request.auth.id || client.assigned_team ~ @request.auth.id)`;

  app.save(new Collection({
    name: "content_items",
    type: "base",
    fields: [
      { name: "client", type: "relation", collectionId: clientsId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "cycle", type: "relation", collectionId: cyclesId, maxSelect: 1 }, // null = ad-hoc item
      { name: "post_type", type: "relation", collectionId: postTypesId, maxSelect: 1, required: true },
      { name: "post_concept", type: "text", max: 300 },
      { name: "stage", type: "select", maxSelect: 1, required: true, values: ["concept", "copywriting", "copy_review", "design", "final_review", "ready", "scheduled", "published"] },
      { name: "assignee", type: "relation", collectionId: usersId, maxSelect: 1 },
      { name: "due_date", type: "date" },     // internally ready
      { name: "publish_date", type: "date" }, // goes live — keep distinct from due_date
      { name: "platform", type: "select", maxSelect: 4, values: ["instagram", "facebook", "youtube", "linkedin"] },
      { name: "priority", type: "select", maxSelect: 1, values: ["low", "normal", "high"] },
      { name: "heading", type: "text", max: 300 },
      { name: "subheading", type: "text", max: 300 },
      { name: "body_richtext", type: "editor" },
      { name: "caption", type: "text", max: 5000 },
      { name: "reference_url", type: "url" },
      { name: "reference_file", type: "file", maxSelect: 1, maxSize: 20971520 }, // briefs/refs only, never finished deliverables
      { name: "remarks", type: "text", max: 5000 },
      { name: "is_extra", type: "bool" }, // beyond cycle quota → over-quota flag
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_content_items_cycle ON content_items (cycle)",
      "CREATE INDEX idx_content_items_publish ON content_items (publish_date)",
      "CREATE INDEX idx_content_items_assignee_due ON content_items (assignee, due_date)",
    ],
    listRule: contentVisible,
    viewRule: contentVisible,
    createRule: `${adminOrManager} || @request.auth.roles ~ "smm" || @request.auth.roles ~ "copywriter"`,
    // record-level only; copy-field locks for designer/editor are enforced in the UI
    updateRule: contentVisible,
    deleteRule: adminOrManager,
  }));

  const contentItemsId = app.findCollectionByNameOrId("content_items").id;

  // ---- projects (one-time / web work) --------------------------------------
  app.save(new Collection({
    name: "projects",
    type: "base",
    fields: [
      { name: "client", type: "relation", collectionId: clientsId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "name", type: "text", required: true, max: 120 },
      { name: "description", type: "text", max: 5000 },
      { name: "status", type: "select", maxSelect: 1, required: true, values: ["planning", "active", "on_hold", "done"] },
      { name: "start_date", type: "date" },
      { name: "target_end_date", type: "date" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    listRule: viaClient,
    viewRule: viaClient,
    createRule: adminOrManager,
    updateRule: adminOrManager,
    deleteRule: adminOrManager,
  }));

  const projectsId = app.findCollectionByNameOrId("projects").id;

  // ---- project_tasks --------------------------------------------------------
  const taskVisible = `@request.auth.id != "" && (${adminOrManager} || assignee = @request.auth.id || project.client.assigned_team ~ @request.auth.id)`;

  app.save(new Collection({
    name: "project_tasks",
    type: "base",
    fields: [
      { name: "project", type: "relation", collectionId: projectsId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "milestone", type: "text", max: 120 },
      { name: "title", type: "text", required: true, max: 300 },
      { name: "description", type: "editor" },
      { name: "assignee", type: "relation", collectionId: usersId, maxSelect: 1 },
      { name: "status", type: "select", maxSelect: 1, required: true, values: ["todo", "in_progress", "review", "done"] },
      { name: "due_date", type: "date" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_project_tasks_project ON project_tasks (project)"],
    listRule: taskVisible,
    viewRule: taskVisible,
    createRule: adminOrManager,
    updateRule: `${adminOrManager} || assignee = @request.auth.id`,
    deleteRule: adminOrManager,
  }));

  const projectTasksId = app.findCollectionByNameOrId("project_tasks").id;

  // ---- comments -------------------------------------------------------------
  app.save(new Collection({
    name: "comments",
    type: "base",
    fields: [
      { name: "author", type: "relation", collectionId: usersId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "body", type: "text", required: true, max: 5000 },
      { name: "content_item", type: "relation", collectionId: contentItemsId, maxSelect: 1, cascadeDelete: true },
      { name: "project_task", type: "relation", collectionId: projectTasksId, maxSelect: 1, cascadeDelete: true },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_comments_content_item ON comments (content_item)",
      "CREATE INDEX idx_comments_project_task ON comments (project_task)",
    ],
    listRule: '@request.auth.id != ""',
    viewRule: '@request.auth.id != ""',
    createRule: '@request.auth.id != "" && author = @request.auth.id',
    updateRule: `author = @request.auth.id || ${adminOrManager}`,
    deleteRule: `author = @request.auth.id || ${adminOrManager}`,
  }));

  // ---- notifications (written by hooks only) --------------------------------
  app.save(new Collection({
    name: "notifications",
    type: "base",
    fields: [
      { name: "user", type: "relation", collectionId: usersId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "message", type: "text", required: true, max: 500 },
      { name: "link", type: "text", max: 500 },
      { name: "read", type: "bool" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_notifications_user ON notifications (user)"],
    listRule: 'user = @request.auth.id',
    viewRule: 'user = @request.auth.id',
    // createRule intentionally omitted → superuser/hooks only
    updateRule: 'user = @request.auth.id',
    deleteRule: 'user = @request.auth.id',
  }));
}, (app) => {
  const names = [
    "notifications", "comments", "project_tasks", "projects", "content_items",
    "cycles", "client_deliverables", "clients", "post_types", "time_off",
  ];
  for (const name of names) {
    app.delete(app.findCollectionByNameOrId(name));
  }
});
