/// <reference path="../pb_data/types.d.ts" />
//
// Images inside knowledge-base docs. The editor uploads into this field and
// then references the served file URL from the HTML, so pictures live as real
// files rather than megabytes of base64 inside the `content` column.
//
// File access follows the collection's viewRule, so an image in a published
// doc loads for anonymous readers and an image in a private one does not.

migrate((app) => {
  const docs = app.findCollectionByNameOrId("docs");

  docs.fields.add(new Field({
    name: "images",
    type: "file",
    maxSelect: 40,
    maxSize: 5242880, // 5 MB each — plenty for a screenshot or a brand mark
    mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml"],
  }));

  app.save(docs);
}, (app) => {
  const docs = app.findCollectionByNameOrId("docs");
  docs.fields.removeByName("images");
  app.save(docs);
});
