/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  app.save(new Collection({
    name: "kitecrm_exports",
    type: "base",
    fields: [
      { name: "lead", type: "relation", collectionId: app.findCollectionByNameOrId("leads").id, required: true, maxSelect: 1, cascadeDelete: true },
      { name: "state", type: "select", values: ["sending", "sent", "uncertain"], maxSelect: 1, required: true },
      { name: "person_id", type: "text", max: 100 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_kitecrm_exports_lead ON kitecrm_exports (lead)"],
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
  }));
}, (app) => app.delete(app.findCollectionByNameOrId("kitecrm_exports")));
