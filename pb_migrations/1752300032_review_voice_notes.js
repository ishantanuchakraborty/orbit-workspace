/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const reviews = app.findCollectionByNameOrId("client_post_reviews");
  reviews.fields.add(new FileField({ name: "voice_note", maxSelect: 1, maxSize: 2097152, protected: true,
    mimeTypes: ["audio/mp4", "video/mp4", "audio/x-m4a", "audio/webm", "video/webm", "audio/ogg", "application/ogg"] }));
  app.save(reviews);
}, (app) => {
  const reviews = app.findCollectionByNameOrId("client_post_reviews");
  reviews.fields.removeByName("voice_note");
  app.save(reviews);
});
