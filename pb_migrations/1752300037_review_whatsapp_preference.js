/// <reference path="../pb_data/types.d.ts" />
// Existing staff stay unset; the legacy operator allowlist remains a fallback
// only until a staff member or manager records an explicit on/off preference.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new SelectField({ name: "review_whatsapp_alerts", maxSelect: 1, values: ["on", "off"], hidden: true }));
  users.fields.add(new TextField({ name: "review_whatsapp_phone_hash", max: 64, hidden: true }));
  app.save(users);
  const queue = app.findCollectionByNameOrId("review_wubble_queue");
  queue.addIndex("idx_review_wubble_recipient_state", false, "recipient, state", "");
  app.save(queue);
}, (app) => {
  const queue = app.findCollectionByNameOrId("review_wubble_queue");
  queue.removeIndex("idx_review_wubble_recipient_state");
  app.save(queue);
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("review_whatsapp_alerts");
  users.fields.removeByName("review_whatsapp_phone_hash");
  app.save(users);
});
