/// <reference path="../pb_data/types.d.ts" />
//
// Calendar Phase 2 — link a meeting to a real client or CRM lead.
//
// Phase 1 kept "who it's with" as free text (with_name) so the calendar was
// usable immediately. This adds proper relations; with_name stays as the
// fallback label for cold/manual meetings that have no record behind them.
//
// Deliberately NOT cascade-delete: deleting a client or lead must not silently
// erase meeting history. The link just goes empty and with_name still reads.

migrate((app) => {
  const meetings = app.findCollectionByNameOrId("meetings");
  const clientsId = app.findCollectionByNameOrId("clients").id;
  const leadsId = app.findCollectionByNameOrId("leads").id;

  meetings.fields.add(new RelationField({
    name: "client",
    collectionId: clientsId,
    maxSelect: 1,
    cascadeDelete: false,
  }));
  meetings.fields.add(new RelationField({
    name: "lead",
    collectionId: leadsId,
    maxSelect: 1,
    cascadeDelete: false,
  }));

  app.save(meetings);
}, (app) => {
  const meetings = app.findCollectionByNameOrId("meetings");
  meetings.fields.removeByName("client");
  meetings.fields.removeByName("lead");
  app.save(meetings);
});
