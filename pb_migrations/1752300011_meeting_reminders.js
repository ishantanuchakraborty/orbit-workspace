/// <reference path="../pb_data/types.d.ts" />
//
// Calendar Phase 3 — reminder bookkeeping.
//
// Three timed reminders per meeting (morning-of at 10:00 IST, 30 minutes
// before, and at start time). Each stamps its own field so the 5-minute cron
// can never send the same one twice. Rescheduling a meeting clears all three
// (see the update hook) so the ladder runs again against the new time.

migrate((app) => {
  const meetings = app.findCollectionByNameOrId("meetings");
  meetings.fields.add(new DateField({ name: "notified_morning" }));
  meetings.fields.add(new DateField({ name: "notified_soon" })); // 30 min before
  meetings.fields.add(new DateField({ name: "notified_start" }));
  app.save(meetings);
}, (app) => {
  const meetings = app.findCollectionByNameOrId("meetings");
  meetings.fields.removeByName("notified_morning");
  meetings.fields.removeByName("notified_soon");
  meetings.fields.removeByName("notified_start");
  app.save(meetings);
});
