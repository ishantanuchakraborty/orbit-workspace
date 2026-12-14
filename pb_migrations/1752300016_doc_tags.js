/// <reference path="../pb_data/types.d.ts" />
//
// Folders for docs, stored as tags.
//
// A rigid tree would force every doc into exactly one place, and half of them
// belong in two (a client's brand guide is both "Clients/Northwind Solar" and
// "Brand"). Tags give the same "where does this live" answer without that
// choice, and a tag containing "/" is rendered as a nested folder — so
// "Clients/Northwind Solar" files itself under "Clients" while staying a plain label.

migrate((app) => {
  const docs = app.findCollectionByNameOrId("docs");

  docs.fields.add(new Field({
    name: "tags",
    type: "json",
    maxSize: 4000,
  }));

  app.save(docs);
}, (app) => {
  const docs = app.findCollectionByNameOrId("docs");
  docs.fields.removeByName("tags");
  app.save(docs);
});
