/// <reference path="../pb_data/types.d.ts" />
//
// Orbit — seed the post type library.
//
// Each brief_template is the HTML skeleton pre-loaded into the TipTap body
// editor when a content item of that type is created (§6 of the brief).
// Templates are freeform by design — no structured per-slide repeater in v1.
migrate((app) => {
  const seed = [
    {
      name: "Reel",
      template: "<h3>Hook</h3><p></p>" +
        "<h3>Script</h3><p></p>" +
        "<h3>On-screen text</h3><p></p>" +
        "<h3>CTA</h3><p></p>",
    },
    {
      name: "Static",
      template: "<h3>Copy</h3><p></p>",
    },
    {
      name: "Carousel",
      template: "<h3>Slide 1 (Cover)</h3><p><strong>Heading:</strong> </p><p><strong>Body:</strong> </p>" +
        "<h3>Slide 2</h3><p><strong>Heading:</strong> </p><p><strong>Body:</strong> </p>" +
        "<h3>Slide 3</h3><p><strong>Heading:</strong> </p><p><strong>Body:</strong> </p>" +
        "<h3>Slide 4</h3><p><strong>Heading:</strong> </p><p><strong>Body:</strong> </p>" +
        "<h3>Slide 5</h3><p><strong>Heading:</strong> </p><p><strong>Body:</strong> </p>" +
        "<h3>Final CTA Slide</h3><p><strong>Heading:</strong> </p><p><strong>CTA:</strong> </p>",
    },
    {
      name: "Motion Graphic",
      template: "<h3>Concept</h3><p></p>" +
        "<h3>Scene breakdown</h3><p></p>" +
        "<h3>Text overlays</h3><p></p>" +
        "<h3>CTA</h3><p></p>",
    },
    {
      name: "Story",
      template: "<h3>Concept / Copy</h3><p></p>" +
        "<h3>CTA / Link</h3><p></p>",
    },
    {
      name: "Blog",
      template: "<h3>Title</h3><p></p>" +
        "<h3>Intro</h3><p></p>" +
        "<h3>Sections</h3><p></p>" +
        "<h3>Conclusion</h3><p></p>",
    },
  ];

  const collection = app.findCollectionByNameOrId("post_types");
  for (const item of seed) {
    const record = new Record(collection);
    record.set("name", item.name);
    record.set("brief_template", item.template);
    record.set("active", true);
    app.save(record);
  }
}, (app) => {
  const names = ["Reel", "Static", "Carousel", "Motion Graphic", "Story", "Blog"];
  for (const name of names) {
    try {
      const record = app.findFirstRecordByData("post_types", "name", name);
      app.delete(record);
    } catch {
      // still referenced by content_items (or already gone) — the collections
      // down-migration drops the whole table right after, so skipping is safe
    }
  }
});
