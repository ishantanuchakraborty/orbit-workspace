/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const reviews = app.findCollectionByNameOrId("client_post_reviews");
  const users = app.findCollectionByNameOrId("users");
  const tickets = new Collection({
    name: "client_post_review_tickets", type: "base",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
  });
  [
    new RelationField({ name: "review", collectionId: reviews.id, maxSelect: 1, required: true, cascadeDelete: true }),
    new RelationField({ name: "issued_to", collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true }),
    new TextField({ name: "token_hash", required: true, max: 64 }),
    new TextField({ name: "expires_at", required: true, max: 40 }),
  ].forEach((field) => tickets.fields.add(field));
  tickets.addIndex("idx_client_review_tickets_hash", true, "token_hash", "");
  tickets.addIndex("idx_client_review_tickets_expiry", false, "expires_at", "");
  app.save(tickets);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("client_post_review_tickets"));
});
