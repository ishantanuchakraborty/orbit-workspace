/// <reference path="../pb_data/types.d.ts" />
// Real filing metadata, not a new sharing scope. Existing Docs and tags survive.
migrate((app) => {
  const clients = app.findCollectionByNameOrId("clients");
  const admins = '(@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager")';
  const internal = '(@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager" || @request.auth.roles ~ "smm" || @request.auth.roles ~ "copywriter" || @request.auth.roles ~ "designer" || @request.auth.roles ~ "editor")';
  const canRead = '@request.auth.id != "" && ' + internal +
    ' && (client = "" || ' + admins + ' || client.assigned_team ?~ @request.auth.id || client.account_owner = @request.auth.id)';
  const folders = new Collection({
    name: "doc_folders",
    type: "base",
    listRule: canRead,
    viewRule: canRead,
    createRule: '@request.auth.id != "" && ' + admins,
    updateRule: '@request.auth.id != "" && ' + admins,
    deleteRule: null,
    fields: [
      { name: "name", type: "text", required: true, max: 80 },
      { name: "client", type: "relation", maxSelect: 1, collectionId: clients.id, cascadeDelete: false },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_doc_folders_scope_name ON doc_folders (client, name COLLATE NOCASE)"],
  });
  app.save(folders);

  const docs = app.findCollectionByNameOrId("docs");
  docs.fields.add(new RelationField({ name: "folder", maxSelect: 1, collectionId: folders.id, cascadeDelete: false }));
  docs.addIndex("idx_docs_folder", false, "folder", "");
  app.save(docs);
}, (app) => {
  const docs = app.findCollectionByNameOrId("docs");
  docs.removeIndex("idx_docs_folder");
  docs.fields.removeByName("folder");
  app.save(docs);
  app.delete(app.findCollectionByNameOrId("doc_folders"));
});
