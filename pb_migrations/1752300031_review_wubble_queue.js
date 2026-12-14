/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const review = app.findCollectionByNameOrId("client_post_reviews");
  const users = app.findCollectionByNameOrId("users");
  const queue = new Collection({ name: "review_wubble_queue", type: "base",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null });
  [
    new RelationField({ name: "review", collectionId: review.id, maxSelect: 1, required: true, cascadeDelete: true }),
    new RelationField({ name: "recipient", collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true }),
    new TextField({ name: "number_hash", required: true, max: 64, hidden: true }),
    new TextField({ name: "decision", required: true, max: 32 }),
    new NumberField({ name: "version", required: true, min: 1, onlyInt: true }),
    new TextField({ name: "state", required: true, max: 24 }),
    new TextField({ name: "created_at", required: true, max: 40 }),
    new TextField({ name: "attempted_at", max: 40 }),
    new TextField({ name: "finished_at", max: 40 }),
    new TextField({ name: "result_code", max: 40 }),
  ].forEach((field) => queue.fields.add(field));
  queue.addIndex("idx_review_wubble_recipient", true, "review, recipient", "");
  queue.addIndex("idx_review_wubble_number", true, "review, number_hash", "");
  queue.addIndex("idx_review_wubble_state", false, "state, created_at", "");
  app.save(queue);
}, (app) => app.delete(app.findCollectionByNameOrId("review_wubble_queue")));
