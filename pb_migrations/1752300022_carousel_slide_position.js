/// <reference path="../pb_data/types.d.ts" />
// Zero means an existing or newly uploaded slide with no manual position yet.
migrate((app) => {
  const assets = app.findCollectionByNameOrId("drive_assets");
  assets.fields.add(new NumberField({
    name: "carousel_position",
    onlyInt: true,
    min: 0,
  }));
  app.save(assets);
}, (app) => {
  const assets = app.findCollectionByNameOrId("drive_assets");
  assets.fields.removeByName("carousel_position");
  app.save(assets);
});
