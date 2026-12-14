/// <reference path="../pb_data/types.d.ts" />
//
// Finished assets living in Aquilyn Drive, linked to the Orbit work they came
// from. The bytes are in R2 — this is only the pointer, so Orbit can list a
// post's deliverables, open them, share them with the client, and stamp them
// published without holding a single file itself.
//
// Every row hangs off exactly one parent: a content item or a project task.
// Visibility follows that parent, so a designer sees the assets on their own
// work and nothing else.

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const isManager = '@request.auth.roles ~ "manager"';
  const privileged = `(${isAdmin} || ${isManager})`;

  const contentId = app.findCollectionByNameOrId("content_items").id;
  const tasksId = app.findCollectionByNameOrId("project_tasks").id;
  const usersId = app.findCollectionByNameOrId("users").id;

  // mirrors the parents' own read rules — assignee, or on the client's team
  const canSee =
    `@request.auth.id != "" && (${privileged} || ` +
    `content_item.assignee = @request.auth.id || ` +
    `content_item.client.assigned_team ?~ @request.auth.id || ` +
    `project_task.assignee = @request.auth.id || ` +
    `project_task.project.client.assigned_team ?~ @request.auth.id)`;

  app.save(new Collection({
    name: "drive_assets",
    type: "base",
    fields: [
      { name: "drive_file_id", type: "text", required: true, max: 60 },
      { name: "name", type: "text", required: true, max: 300 },
      { name: "size", type: "number" },
      { name: "mime_type", type: "text", max: 150 },
      { name: "folder_id", type: "text", max: 60 }, // drive folder it landed in
      { name: "content_item", type: "relation", collectionId: contentId, maxSelect: 1, cascadeDelete: true },
      { name: "project_task", type: "relation", collectionId: tasksId, maxSelect: 1, cascadeDelete: true },
      { name: "uploaded_by", type: "relation", collectionId: usersId, maxSelect: 1, cascadeDelete: false },
      { name: "share_url", type: "url", max: 300 }, // last client review link made for it
      { name: "published_at", type: "text", max: 40 }, // ISO, mirrors the drive
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_drive_assets_item ON drive_assets (content_item)",
      "CREATE INDEX idx_drive_assets_task ON drive_assets (project_task)",
    ],
    listRule: canSee,
    viewRule: canSee,
    // rows are written by the /api/orbit/drive/* routes, which hold the drive
    // key and re-check access themselves — nothing hand-rolls one
    createRule: null,
    updateRule: null,
    deleteRule: null,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("drive_assets"));
});
