/// <reference path="../pb_data/types.d.ts" />
//
// Split the brief away from the copy.
//
// `body_richtext` was doing two jobs. The post type's skeleton (Hook / Script /
// On-screen text / CTA) pre-filled it as *direction*, and then the copywriter
// wrote the actual words in the same box. So nobody could tell whether they
// were reading what we wanted or what we'd written, and the one-line
// `post_concept` competed with `heading` for the job of naming the thing —
// which is why half the app reads `heading || post_concept` to find a title.
//
// After this:
//   post_concept   the topic, one line, what the card says
//   brief_richtext the direction, as long as it needs to be — template goes here
//   body_richtext  the copy, free-form, starts empty
//   caption        unchanged; it publishes verbatim
//
// Existing posts keep whatever is in body_richtext as their copy. Their brief
// starts empty: today's bodies are template and copy mixed together and
// there's no honest way to split them apart automatically.

migrate((app) => {
  const items = app.findCollectionByNameOrId("content_items");
  items.fields.add(new Field({
    name: "brief_richtext",
    type: "editor",
    maxSize: 500000,
  }));
  app.save(items);
}, (app) => {
  const items = app.findCollectionByNameOrId("content_items");
  items.fields.removeByName("brief_richtext");
  app.save(items);
});
