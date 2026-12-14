/// <reference path="../pb_data/types.d.ts" />
// Raw inputs are deliberately not final drive_assets. A pending row binds the
// provider-issued upload key to this user, post, and purpose before it can be used.
migrate((app) => {
  const post = app.findCollectionByNameOrId("content_items").id;
  const users = app.findCollectionByNameOrId("users").id;
  const internal = ["admin", "manager", "smm", "designer", "editor", "copywriter"]
    .map((role) => '@request.auth.roles ~ "' + role + '"').join(" || ");
  const rule = '@request.auth.id != "" && kind != "pending" && (' + internal + ') && (' +
    '@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager" || ' +
    'content_item.assignee = @request.auth.id || content_item.client.assigned_team ?~ @request.auth.id)';
  app.save(new Collection({
    name: "post_materials",
    type: "base",
    listRule: rule,
    viewRule: rule,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "content_item", type: "relation", required: true, collectionId: post, maxSelect: 1, cascadeDelete: true },
      { name: "uploaded_by", type: "relation", collectionId: users, maxSelect: 1 },
      { name: "kind", type: "select", required: true, maxSelect: 1, values: ["pending", "file", "link"] },
      { name: "name", type: "text", required: true, max: 300 },
      { name: "link_url", type: "url", max: 2048 },
      { name: "upload_key", type: "text", max: 2048, hidden: true },
      { name: "storage_id", type: "text", max: 100, hidden: true },
      { name: "mime_type", type: "text", max: 150, hidden: true },
      { name: "size", type: "number" },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: [
      "CREATE INDEX idx_post_materials_post ON post_materials (content_item, kind, created)",
      "CREATE UNIQUE INDEX idx_post_materials_upload ON post_materials (upload_key) WHERE upload_key != ''",
    ],
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("post_materials"));
});

