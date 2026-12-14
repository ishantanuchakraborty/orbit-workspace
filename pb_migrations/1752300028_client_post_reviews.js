/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const posts = app.findCollectionByNameOrId("content_items");
  const reviews = new Collection({
    name: "client_post_reviews",
    type: "base",
    // No generic collection API access, even for workspace members.
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
  });
  [
      new RelationField({ name: "content_item", collectionId: posts.id, maxSelect: 1, required: true, cascadeDelete: true }),
      new NumberField({ name: "version", required: true, min: 1, onlyInt: true }),
      new TextField({ name: "token_hash", required: true, max: 64 }),
      new TextField({ name: "snapshot", required: true, max: 48000 }),
      new TextField({ name: "created_at", required: true, max: 40 }),
      new TextField({ name: "created_by", required: true, max: 64 }),
      new TextField({ name: "expires_at", required: true, max: 40 }),
      new TextField({ name: "revoked_at", max: 40 }),
      new TextField({ name: "decision", max: 24000 }),
  ].forEach((field) => reviews.fields.add(field));
  reviews.addIndex("idx_client_post_reviews_token", true, "token_hash", "");
  reviews.addIndex("idx_client_post_reviews_version", true, "content_item, version", "");
  app.save(reviews);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("client_post_reviews"));
});
